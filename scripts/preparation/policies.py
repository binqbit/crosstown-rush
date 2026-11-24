"""First-run route heuristics. These agents see the public board and no solver values.

nearest loads locally, then heads to the nearest legal delivery. value_rate considers
the payoff per tick from one delivery, optionally preceded by one pickup. lookahead
keeps eight plans for five cargo operations, with shortest feasible travel between
operations. hesitant follows value_rate but spends one or two explicit WAIT ticks at
the first stop with at least two legal travel/cargo actions. It models an unnecessary
in-game action, not time spent reading, and is paired with value_rate on the same map.
"""
from heapq import heappop, heappush
import random
from typing import NamedTuple

POLICIES = ('nearest', 'value_rate', 'lookahead', 'hesitant')
WAIT = ('wait',)
FINISH = ('finish',)
BEAM_WIDTH = 8
SERVICE_DEPTH = 5


class Leg(NamedTuple):
    node: str
    end: int
    status: tuple
    gain: int
    actions: tuple


class RoutePlanner:
    def __init__(self, engine):
        board = engine.board
        self.horizon = board['H']
        self.capacity = getattr(engine, 'capacity', 2)
        self.parcels = board['parcels']
        self.roads = {node: [] for node in board['nodes']}
        for e in board['edges']:
            self.roads[e['src']].append((e['dst'], e['cost'], sorted(e['windows'])))
        for exits in self.roads.values():
            exits.sort()
        self.route_cache = {}

    def routes(self, start, t):
        """Earliest serviceable arrival at every node, including legal signal waits.

        At a given junction an earlier arrival can wait for any departure available
        to a later arrival. Thus one earliest arrival per node suffices for a travel
        leg, whose cargo is fixed. Reaching the horizon leaves no time for service.
        """
        key = (start, t)
        if key in self.route_cache:
            return self.route_cache[key]
        arrivals = {start: (t, ())}
        pending = [(t, start)]
        while pending:
            when, node = heappop(pending)
            if arrivals[node][0] != when:
                continue
            prefix = arrivals[node][1]
            for dest, cost, windows in self.roads[node]:
                departure = when
                if windows:
                    departure = next((max(lo, when) for lo, hi in windows if hi > when), None)
                    if departure is None:
                        continue
                arrival = departure + cost
                if arrival >= self.horizon or (dest in arrivals and arrival >= arrivals[dest][0]):
                    continue
                actions = prefix + (WAIT,) * (departure - when) + (('move', dest),)
                arrivals[dest] = arrival, actions
                heappush(pending, (arrival, dest))
        self.route_cache[key] = arrivals
        return arrivals

    def services(self, node, t, status):
        """Enumerate pickups and grouped deliveries reachable by a single travel leg."""
        if t >= self.horizon:
            return
        routes = self.routes(node, t)
        room = status.count(1) < self.capacity
        accepted = {}
        for i, (phase, p) in enumerate(zip(status, self.parcels)):
            if phase == 0 and room and p['origin'] in routes:
                when, moves = routes[p['origin']]
                updated = status[:i] + (1,) + status[i + 1:]
                yield Leg(p['origin'], when + 1, updated, 0, moves + (('pick', p['id']),))
            if phase == 1:
                for target, result, reward in ((p['drop'], 2, p['value']),
                                               (p['recovery'], 3, p['partial'])):
                    if target in routes:
                        accepted.setdefault(target, []).append((i, result, reward))
        for target, options in accepted.items():
            # One grouped drop. Also consider keeping recovery cargo when another
            # parcel reaches its primary address here.
            primary = [item for item in options if item[1] == 2]
            groups = [options, primary] if primary and len(primary) < len(options) else [options]
            when, moves = routes[target]
            for group in groups:
                updated = list(status)
                ids = []
                gain = 0
                for i, result, reward in group:
                    updated[i] = result
                    ids.append(self.parcels[i]['id'])
                    gain += reward
                yield Leg(target, when + 1, tuple(updated), gain, moves + (('drop', *sorted(ids)),))

    def nearest(self, state):
        options = list(self.services(state.node, state.t, state.status))
        local_drops = [leg for leg in options if leg.gain and leg.node == state.node]
        local_pickups = [leg for leg in options if not leg.gain and leg.node == state.node]
        carried_drops = [leg for leg in options if leg.gain]
        for group in (local_drops, local_pickups, carried_drops, options):
            if group:
                leg = min(group, key=lambda x: (x.end, -x.gain, x.actions))
                # Reconsider pickups at intermediate stops along the way.
                return leg.actions[:1]
        return (FINISH,)

    def value_rate(self, state):
        offers = []
        for leg in self.services(state.node, state.t, state.status):
            if leg.gain:
                offers.append((leg.gain, leg.end, leg.actions))
                continue
            picked_id = leg.actions[-1][1]
            for drop in self.services(leg.node, leg.end, leg.status):
                if drop.gain and picked_id in drop.actions[-1][1:]:
                    offers.append((drop.gain, drop.end, leg.actions))
        if not offers:
            return (FINISH,)
        best = min(offers, key=lambda x: (-x[0] / (x[1] - state.t), -x[0], x[1], x[2]))
        return best[2]

    def lookahead(self, state):
        # Each frontier entry contains actual score gained and the first executable
        # leg. Cargo credit only orders the truncated frontier; only realized points
        # can win. This is deliberately incomplete even on a small board.
        frontier = [(state.node, state.t, state.status, 0, ())]
        best = None
        for _ in range(SERVICE_DEPTH):
            children = {}
            for node, t, status, score, first in frontier:
                for leg in self.services(node, t, status):
                    first_actions = first or leg.actions
                    earned = score + leg.gain
                    if leg.gain:
                        rank = (-earned, leg.end, first_actions)
                        if best is None or rank < best:
                            best = rank
                    key = leg.node, leg.end, leg.status
                    child = (leg.node, leg.end, leg.status, earned, first_actions)
                    if key not in children or first_actions < children[key][-1]:
                        children[key] = child
            if not children:
                break

            def priority(child):
                _, t, status, earned, first = child
                cargo = sum(p['value'] for p, phase in zip(self.parcels, status) if phase == 1)
                return (-(2 * earned + cargo), -earned, t, first)

            frontier = sorted(children.values(), key=priority)[:BEAM_WIDTH]
        return best[2] if best is not None else (FINISH,)


def run_policy(engine, name, seed=0):
    """Return a legal terminal replay. Only hesitant uses the supplied random seed."""
    if name not in POLICIES:
        raise ValueError(f'unknown policy {name!r}')
    planner = RoutePlanner(engine)
    choose = getattr(planner, 'value_rate' if name == 'hesitant' else name)
    delay = random.Random(seed).randint(1, 2) if name == 'hesitant' else 0
    state = engine.initial
    replay = []
    while not state.terminal:
        for action in choose(state):
            if delay and action != FINISH:
                choices = sum(a[0] in ('move', 'pick', 'drop') for a in engine.actions(state))
                if choices >= 2:
                    for _ in range(min(delay, planner.horizon - state.t)):
                        state = engine.step(state, WAIT)
                        replay.append(WAIT)
                    delay = 0
                    break  # Reselect the service and path at the new signal time.
            state = engine.step(state, action)
            replay.append(action)
    return replay
