"""Exact counterfactual for traffic lights along specified, legally reached routes."""
from copy import deepcopy

from engine import Engine, Solver


def signal_witness(game, solver, routes, max_delay=2):
    """Find the first prefix where opening every road increases the attainable score.

    Inspect the optimal route first, then other supplied routes by name. At each
    prefix consider 0..max_delay legal waits. Both scores are best final totals
    from the identical state, so their difference is entirely future earnings.
    None means no witness in this finite sample. A search budget failure propagates.
    """
    if type(max_delay) is not int or max_delay < 0:
        raise ValueError('max_delay must be a nonnegative integer')
    if not any(edge['windows'] for edge in game.board['edges']):
        return None
    unrestricted = deepcopy(game.board)
    for edge in unrestricted['edges']:
        edge['windows'] = []
    open_solver = Solver(Engine(unrestricted, capacity=game.capacity), budget=solver.budget)

    ordered = dict(routes)
    if ordered.get('optimal') is None:
        ordered['optimal'] = solver.route(game.initial)
    names = ['optimal', *sorted(k for k in ordered if k != 'optimal' and ordered[k] is not None)]
    seen = set()
    for name in names:
        state = game.initial
        for index, action in enumerate((*ordered[name], None)):
            if state.terminal:
                break
            delayed = state
            for d in range(max_delay + 1):
                if delayed.terminal:
                    break
                if delayed not in seen:
                    seen.add(delayed)
                    from_score = solver.value(delayed)
                    open_score = open_solver.value(delayed)
                    if open_score > from_score:
                        return dict(route=name, after_actions=index, delay=d,
                                    from_score=from_score, open_score=open_score)
                if d < max_delay:
                    delayed = game.step(delayed, ('wait',))
            if action is not None:
                state = game.step(state, action)
    return None
