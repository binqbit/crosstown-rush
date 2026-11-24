"""Route witnesses and map measurements. Every reported score is replayed."""
from collections import Counter, defaultdict
from heapq import heappop, heappush

from engine import Engine, Solver, BudgetExceeded
from generation import CanonicalizationUnknown, mechanical_key
from policies import POLICIES, run_policy
from signals import signal_witness


def replay(game, route, state=None):
    state = game.initial if state is None else state
    for action in route:
        state = game.step(state, action)
    return state


def road_index(board):
    roads = defaultdict(list)
    for edge in board['edges']:
        roads[edge['src']].append(edge)
    return roads


def earliest_path(roads, origin, t, destination, horizon):
    """Time-dependent shortest arrival; waiting is always legal at a node."""
    heap = [(t, origin)]
    times = {origin: t}
    predecessor = {}
    while heap:
        arrival, node = heappop(heap)
        if arrival != times[node]:
            continue
        if node == destination:
            legs = []
            while node != origin:
                prev, waits = predecessor[node]
                legs.append([('wait',)] * waits + [('move', node)])
                node = prev
            return [action for leg in reversed(legs) for action in leg]
        for edge in roads[node]:
            green = edge['windows']
            depart = next((max(arrival, a) for a, b in green if arrival < b), None) if green else arrival
            if depart is None:
                continue
            end = depart + edge['cost']
            if end > horizon or end >= times.get(edge['dst'], horizon + 1):
                continue
            times[edge['dst']] = end
            predecessor[edge['dst']] = (node, depart - arrival)
            heappush(heap, (end, edge['dst']))
    return None


def find_rescue(game, roads, state):
    """Witness a reachable positive partial drop of cargo already on board."""
    if state.terminal:
        return None
    for i, parcel in enumerate(game.board['parcels']):
        destination = parcel['recovery']
        if state.status[i] != 1 or destination is None:
            continue
        path = earliest_path(roads, state.node, state.t, destination, game.board['H'] - 1)
        if path is None:
            continue
        actions = path + [('drop', parcel['id'])]
        after = replay(game, actions, state)
        if after.status[i] == 3:
            return actions
    return None


def serviceable(game):
    """Count parcels with an isolated, individually achievable full delivery from the real start."""
    roads = road_index(game.board)
    total = 0
    for i, p in enumerate(game.board['parcels']):
        state = game.initial
        if i:
            prefix = earliest_path(roads,state.node,0,p['origin'],game.H-1)
            if prefix is None:
                continue
            state = replay(game,prefix+[('pick',p['id'])])
        if state.terminal:
            continue
        leg = earliest_path(roads,state.node,state.t,p['drop'],game.H-1)
        if leg is not None:
            end = replay(game,leg+[('drop',p['id'])],state)
            total += end.status[i] == 2
    return total


def characterize_route(game, solver, optimum, route):
    roads = road_index(game.board)
    edges = {(e['src'], e['dst']): e for e in game.board['edges']}
    state = game.initial
    counts = Counter()
    cargo_plan = []
    roles = {p['id']: ('starter','market','cross','cross','station','district')[min(i,5)]
             for i,p in enumerate(game.board['parcels'])}
    max_choices = 0
    rescue = None
    for index, chosen in enumerate(route):
        if rescue is None:
            path = find_rescue(game, roads, state)
            if path is not None:
                rescue = route[:index] + path
        choices = [a for a in game.actions(state) if a[0] in ('pick', 'move')]
        max_choices = max(max_choices, len(choices))
        if chosen in choices and len(choices) > 1:
            banked = game.score(state)
            alternatives = [solver.value(game.step(state, a)) for a in choices if a != chosen]
            if any(banked < value and .55 * optimum <= value <= .95 * optimum for value in alternatives):
                counts['viable_forks'] += 1
            counts['alternatives'] += len(alternatives)
            counts['dead_ends'] += sum(v == banked for v in alternatives)
            counts['zero_ends'] += sum(v == 0 for v in alternatives)
        if chosen[0] == 'move' and edges[state.node, chosen[1]]['windows']:
            counts['green_moves'] += 1
        elif chosen[0] == 'wait':
            counts['wait'] += 1
        state = game.step(state, chosen)
        if chosen[0] in ('pick', 'drop'):
            parts = [roles[pid] + ('~' if state.status[game.by_id[pid]] == 3 else '') for pid in chosen[1:]]
            cargo_plan.append(chosen[0] + ':' + '+'.join(sorted(parts)))
    assert state.terminal and game.score(state) == optimum
    return {
        'viable_forks': counts['viable_forks'], 'max_choices': max_choices,
        'opt_wait': counts['wait'], 'opt_greens': counts['green_moves'],
        'alt_zero': counts['zero_ends'],
        'alt_dead_share': counts['dead_ends'] / max(1, counts['alternatives']),
        'positive_rescue': rescue is not None, 'cargo_plan': '/'.join(cargo_plan),
    }, {'optimal': route, 'rescue_prefix': rescue}


def measure(board, seed, budget):
    game = Engine(board)
    solver = Solver(game, budget=budget)
    row = {'seed':seed, 'motif':board.get('motif', 'fixture'), 'H':board['H'],
           'nodes':len(board['nodes']), 'roads':len(board['edges']), 'parcels':len(board['parcels']),
           'signals':sum(bool(e['windows']) for e in board['edges'])}
    try:
        row['key'] = mechanical_key(board)
        row['optimum'] = optimum = solver.value(game.initial)
        route = list(solver.route(game.initial))
        features, examples = characterize_route(game, solver, optimum, route)
        row.update(features)
        delayed = replay(game, [('wait',)] * 2)
        row['delay2'] = solver.value(delayed)
    except (BudgetExceeded,CanonicalizationUnknown):
        return dict(row, status='UNKNOWN', states=solver.states)
    row.update(status='SOLVED', states=solver.states)
    row['serviceable'] = serviceable(game)
    for name in POLICIES:
        moves = list(run_policy(game, name, seed=seed))
        end = replay(game, moves)
        assert end.terminal and game.score(end) <= optimum, (name, seed)
        row[name] = game.score(end)
        examples[name] = moves
    try:
        row['signal_witness'] = signal_witness(game,solver,{p:examples[p] for p in ('optimal',*POLICIES)})
    except BudgetExceeded:
        return dict(row,status='UNKNOWN',states=solver.states)
    row['witnesses'] = examples
    return row
