"""Deterministic courier rules and a budgeted exact solver. Uses logical ticks only."""
from copy import deepcopy
from itertools import combinations
from typing import NamedTuple


class State(NamedTuple):
    node: str
    t: int
    status: tuple
    terminal: bool


class BudgetExceeded(RuntimeError):
    """The search is incomplete. Its unknown value must not be ranked as zero."""


def integer(value, minimum):
    return type(value) is int and value >= minimum


def ids(values, label):
    if any(not isinstance(value, str) or not value for value in values):
        raise ValueError(f"{label} IDs must be nonempty strings")
    if len(set(values)) != len(values):
        raise ValueError(f"duplicate {label} ID")


def require_fields(record, label, fields):
    if not isinstance(record, dict) or any(key not in record for key in fields):
        raise ValueError(f"incomplete {label} record")


class Engine:
    def __init__(self, board, capacity=2):
        require_fields(board, 'board', ('H', 'nodes', 'start', 'edges', 'parcels'))
        if any(not isinstance(board[k], (tuple, list)) for k in ('nodes', 'edges', 'parcels')):
            raise ValueError("nodes, edges and parcels must be arrays")
        self.board = deepcopy(board)
        self.capacity = capacity
        self.H = board['H']
        if not integer(self.H, 1) or not integer(capacity, 1):
            raise ValueError("capacity and horizon must be positive integers")
        nodes = board['nodes']
        ids(nodes, 'node')
        self.roads = {node: [] for node in nodes}
        if not isinstance(board['start'], str) or board['start'] not in self.roads:
            raise ValueError("unknown start")
        pairs = set()
        for edge in board['edges']:
            require_fields(edge, 'road', ('src', 'dst', 'cost', 'windows'))
            src, dst, cost = edge['src'], edge['dst'], edge['cost']
            if (not all(isinstance(n, str) and n in self.roads for n in (src, dst))
                    or not integer(cost, 1)):
                raise ValueError("invalid road endpoint or duration")
            if (src, dst) in pairs:
                raise ValueError("duplicate directed road")
            pairs.add((src, dst))
            windows = []
            if not isinstance(edge['windows'], (tuple, list)):
                raise ValueError("departure intervals must be an array")
            for bounds in edge['windows']:
                if not isinstance(bounds, (tuple, list)) or len(bounds) != 2:
                    raise ValueError("invalid departure interval")
                lo, hi = bounds
                if not integer(lo, 0) or not integer(hi, lo + 1):
                    raise ValueError("invalid departure interval")
                windows.append((lo, hi))
            windows.sort()
            if any(a[1] > b[0] for a, b in zip(windows, windows[1:])):
                raise ValueError("overlapping departure intervals")
            self.roads[src].append((dst, cost, tuple(windows)))
        for roads in self.roads.values():
            roads.sort()
        parcels = self.board['parcels']
        if not parcels:
            raise ValueError("the starter parcel is required")
        for p in parcels:
            require_fields(p, 'parcel', ('id', 'origin', 'drop', 'value', 'recovery', 'partial'))
        ids([p['id'] for p in parcels], 'parcel')
        self.by_id = {p['id']: i for i, p in enumerate(parcels)}
        self.parcel_order = sorted(range(len(parcels)), key=lambda i: parcels[i]['id'])
        for p in parcels:
            if not all(isinstance(n, str) and n in self.roads for n in (p['origin'], p['drop'])):
                raise ValueError("unknown parcel endpoint")
            if not integer(p['value'], 1) or not integer(p['partial'], 0):
                raise ValueError("invalid parcel value")
            if p['recovery'] is None:
                if p['partial']:
                    raise ValueError("a partial value requires a recovery point")
            elif (not isinstance(p['recovery'], str) or p['recovery'] not in self.roads
                  or p['recovery'] == p['drop']
                  or not 0 < p['partial'] < p['value']):
                raise ValueError("invalid recovery point or value")
        self.rewards = [(0, 0, p['value'], p['partial']) for p in parcels]
        self.initial = State(board['start'], 0, (1,) + (0,) * (len(parcels) - 1), False)
        self._cargo = {}
        self._travel = {}
        self._scores = {}

    def score(self, state):
        status = state.status
        if status not in self._scores:
            self._scores[status] = sum(rewards[s] for rewards, s in zip(self.rewards, status))
        return self._scores[status]

    def _cargo_options(self, node, status):
        key = (node, status)
        if key in self._cargo:
            return self._cargo[key]
        options = []
        pickups = []
        accepted = []
        room = status.count(1) < self.capacity
        parcels = self.board['parcels']
        for i in self.parcel_order:
            p = parcels[i]
            if status[i] == 0 and room and node == p['origin']:
                pickups.append((('pick', p['id']), status[:i] + (1,) + status[i+1:]))
            if status[i] == 1 and node in (p['drop'], p['recovery']):
                accepted.append((i, p['id'], 2 if node == p['drop'] else 3))
        for size in range(len(accepted), 0, -1):
            for group in combinations(accepted, size):
                updated = list(status)
                for i, _, end in group:
                    updated[i] = end
                action = ('drop', *(pid for _, pid, _ in group))
                options.append((action, tuple(updated)))
        options.extend(pickups)
        self._cargo[key] = options
        return options

    def _roads_at(self, node, t):
        key = (node, t)
        if key not in self._travel:
            self._travel[key] = [
                (('move', dst), dst, t + cost) for dst, cost, windows in self.roads[node]
                if t + cost <= self.H and (not windows or any(a <= t < b for a, b in windows))
            ]
        return self._travel[key]

    def _continuations(self, state):
        """Legal non-Finish moves in deterministic witness-preference order."""
        node, t, status, terminal = state
        if terminal:
            return
        later = t + 1
        at_horizon = later == self.H
        for action, updated in self._cargo_options(node, status):
            yield action, State(node, later, updated, at_horizon)
        for action, dst, end in self._roads_at(node, t):
            yield action, State(dst, end, status, end == self.H)
        yield ('wait',), State(node, later, status, at_horizon)

    def actions(self, state):
        if state.terminal:
            return ()
        return tuple(action for action, _ in self._continuations(state)) + (('finish',),)

    def step(self, state, action):
        action = tuple(action)
        if state.terminal:
            raise ValueError("attempt already ended")
        if action == ('finish',):
            return State(state.node, state.t, state.status, True)
        if action[:1] == ('drop',):
            action = ('drop', *sorted(action[1:]))
        for legal, target in self._continuations(state):
            if action == legal:
                return target
        raise ValueError(f"illegal action {action!r} at {state!r}")


class Solver:
    """Exact score; break witness ties by earliest finish, then fixed action order."""
    def __init__(self, engine, budget=200000):
        if not integer(budget, 0):
            raise ValueError("search budget must be a nonnegative integer")
        self.engine = engine
        self.budget = budget
        self.states = 0
        self._solved = {}

    def _search(self, root):
        # Depth-first postorder. Every continuation advances time, so no in-flight
        # state can depend on itself. An explicit stack also handles long horizons.
        stack = [(root, None)]
        cache = self._solved
        while stack:
            state, moves = stack.pop()
            if state in cache:
                continue
            if moves is None:
                if self.states >= self.budget:
                    raise BudgetExceeded(f"UNKNOWN after {self.states} state evaluations")
                self.states += 1
                if state.terminal:
                    cache[state] = (self.engine.score(state), state.t, None)
                    continue
                moves = list(self.engine._continuations(state))
                stack.append((state, moves))
                stack.extend((child, None) for _, child in reversed(moves) if child not in cache)
                continue
            best = self.engine.score(state)
            end = state.t
            action = ('finish',)
            for candidate, child in moves:
                score, finish, _ = cache[child]
                if score > best or (score == best and finish < end):
                    best, end, action = score, finish, candidate
            cache[state] = (best, end, action)

    def value(self, state):
        self._search(state)
        return self._solved[state][0]

    def route(self, state):
        self._search(state)
        route = []
        while not state.terminal:
            action = self._solved[state][2]
            route.append(action)
            state = self.engine.step(state, action)
        return route
