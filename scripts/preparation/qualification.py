"""Content and difficulty gates for preparing the official daily and bonus maps."""
from copy import deepcopy
from itertools import combinations

from engine import Engine
from generation import generate, mechanical_bytes, CanonicalizationUnknown
from metrics import measure, replay
from policies import POLICIES


def daily_board(seed, band):
    board = generate(seed,band)
    for edge in board['edges']:
        if (edge['src'],edge['dst']) != ('Bridge','Harbor'):
            edge['windows'] = []
    return board


def retimed_score(game, original):
    """Best score for this precise non-wait action order, with earliest legal departures."""
    state = game.initial
    roads = {(e['src'],e['dst']):e for e in game.board['edges']}
    for action in original:
        if action[0] in ('wait','finish'):
            continue
        if state.terminal:
            return None
        if action[0] == 'move':
            edge = roads.get((state.node,action[1]))
            if edge is None:
                return None
            if edge['windows']:
                t = next((max(state.t, a) for a,b in edge['windows'] if state.t < b), None)
                if t is None or t + edge['cost'] > game.board['H']:
                    return None
                state = replay(game, [('wait',)] * (t-state.t), state)
        if action not in game.actions(state):
            return None
        state = game.step(state,action)
    return game.score(state)


def difficulty(row):
    if row['status'] != 'SOLVED' or not row['optimum']:
        return 'unknown'
    ratio = row[POLICIES[0]] / row['optimum']
    if ratio >= .85:
        return 'entry'
    if ratio >= .60:
        return 'regular'
    return 'challenge'


def content_reason(row):
    if row['status'] != 'SOLVED' or not row['optimum']:
        return 'unverified'
    if row['serviceable'] != row['parcels']:
        return 'impossible_parcel'
    if row['viable_forks'] < 1:
        return 'no_certified_fork'
    if not row['positive_rescue']:
        return 'no_rescue_witness'
    if row[POLICIES[0]] < .40 * row['optimum']:
        return 'weak_first_route'
    if row['alt_zero'] > 0:
        return 'irrecoverable_zero'
    if not row['signal_witness']:
        return 'no_confirmed_signal_effect'
    return None


def behavior(row):
    # Coarse role-based profile; cosmetics, raw scores and node names excluded.
    return (row['cargo_plan'], min(2,row['opt_greens']), min(2,row['viable_forks']),
            bool(row['opt_wait']), row['delay2'] < row['optimum'])


def exclusion(row, target):
    reason = content_reason(row)
    if reason:
        return reason
    if difficulty(row) != target:
        return 'other_difficulty'
    if target == 'entry' and (row['nodes'] > 8 or row['signals'] > 1 or row['parcels'] > 4):
        return 'entry_reading_load'
    if target == 'regular' and (row['nodes'] > 11 or row['signals'] > 2 or row['parcels'] > 5):
        return 'daily_reading_load'
    if row['max_choices'] > (5 if target == 'challenge' else 4):
        return 'crowded_decision'
    if row['alt_dead_share'] > (.40 if target == 'challenge' else .30):
        return 'too_many_dead_ends'
    return None


def edits(board):
    """Legal numeric edits, plus all distinct nonstarter pairs for explicit no-op accounting."""
    for i, edge in enumerate(board['edges']):
        for j, (lo, hi) in enumerate(edge['windows']):
            for delta in (-2, -1, 1, 2):
                if lo + delta < 0:
                    continue
                if any(k != j and max(lo + delta, a) < min(hi + delta, b)
                       for k, (a, b) in enumerate(edge['windows'])):
                    continue
                yield ('green', i, j, delta)
        for delta in (-1, 1):
            if edge['cost'] + delta > 0:
                yield ('road', i, delta)
    for i, j in combinations(range(1, len(board['parcels'])), 2):
        yield ('origins', i, j)


def apply_edit(board, edit):
    child = deepcopy(board)
    kind, i, *args = edit
    if kind == 'origins':
        first, second = child['parcels'][i], child['parcels'][args[0]]
        before = [first['origin'], second['origin']]
        first['origin'], second['origin'] = reversed(before)
        description = dict(kind=kind, parcels=[first['id'], second['id']], before=before,
                           after=[first['origin'], second['origin']])
    else:
        edge = child['edges'][i]
        if kind == 'green':
            j, delta = args
            before = list(edge['windows'][j])
            after = [t + delta for t in before]
            edge['windows'][j] = after
            edge['windows'].sort()
        elif kind == 'road':
            (delta,) = args
            before = edge['cost']
            edge['cost'] = after = before + delta
        else:
            raise ValueError(f'unknown edit kind: {kind}')
        description = dict(kind=kind, road=[edge['src'],edge['dst']], before=before, after=after)
    return child, description


def inspect_edit(parent, parent_code, parent_route, seed, budget, seen, edit):
    """Admit a child only when a different route earns a demonstrably better outcome."""
    child, description = apply_edit(parent, edit)
    try:
        code = mechanical_bytes(child)
    except CanonicalizationUnknown:
        return 'canonical_unknown', None
    if code == parent_code:
        return 'no_op', None
    if code in seen:
        return 'duplicate', None
    seen.add(code)
    checked = measure(child, seed, budget)
    if checked['status'] != 'SOLVED':
        return 'analysis_unknown', None
    reason = content_reason(checked)
    if reason:
        return reason, None
    child_engine = Engine(child)
    retained = retimed_score(child_engine, parent_route)
    if retained is not None and retained >= checked['optimum']:
        assert retained == checked['optimum']
        return 'old_route_still_optimal', None
    end = replay(child_engine, checked['witnesses']['optimal'])
    assert end.terminal and child_engine.score(end) == checked['optimum'] > 0
    recovery = replay(child_engine, checked['witnesses']['rescue_prefix'])
    assert 3 in recovery.status
    return 'accepted', (child, description, checked, retained)
