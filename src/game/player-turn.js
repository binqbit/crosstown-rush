// The log records primitive moves, pickups, grouped handovers and finishes.
// One player turn can commit several of them together. The primitive replay
// consequently verifies old routes and today's automatic handovers alike.
import {CARRIED, WAITING, affordableFuel, applyAction, fuelLeft, initialState, maxRouteLength} from './rules.js';
import {firstGreen, streetNavigator} from './streets.js';

export function nextClosedCrossing(board, state, navigator) {
  if (state.terminal) return null;
  let next = null;
  for (const edge of board.edges) {
    if (edge.src !== state.node || !edge.windows.length) continue;
    const opens = firstGreen(edge,state.t);
    const arrival = opens + edge.cost;
    if (opens <= state.t || arrival >= board.H || arrival > state.t + fuelLeft(board,state) || (next && opens >= next.opens)) continue;
    navigator ??= streetNavigator(board);
    if (canEarn(board,{...state,node:edge.dst,t:arrival},navigator)) next = {edge,opens};
  }
  return next;
}

function canEarn(board, state, navigator, skipAcceptedHere = false) {
  if (state.terminal) return false;
  const currentLimit = state.t + fuelLeft(board,state);
  const fundedLimit = currentLimit + affordableFuel(board,state);
  // Until the next delivery the available cash is fixed. For reachability,
  // buying the entire affordable reserve at the first reachable pump covers
  // every route that splits that purchase across multiple stops.
  function travelPlans(node, time, limit) {
    const plans = [{paths:navigator.travel(node,time,limit - 1),limit}];
    if (limit < fundedLimit) {
      // A pump still works when the road used the last gallon.
      const arrivals = navigator.travel(node,time,limit);
      for (const pump of board.fuel.stations) {
        const arrival = arrivals.get(pump);
        if (arrival) plans.push({paths:navigator.travel(pump,arrival.end,fundedLimit - 1),limit:fundedLimit});
      }
    }
    return plans;
  }
  const plans = travelPlans(state.node,state.t,currentLimit);
  const space = state.status.filter(s => s === CARRIED).length < 2;
  return board.parcels.some((parcel, i) => {
    if (state.status[i] === CARRIED) {
      return [parcel.drop, parcel.recovery].some(address =>
        address != null && (!skipAcceptedHere || address !== state.node) && plans.some(({paths}) => paths.has(address)));
    }
    if (state.status[i] !== WAITING || !space) return false;
    return plans.some(({paths,limit}) => {
      const pickup = paths.get(parcel.origin);
      return pickup && travelPlans(parcel.origin,pickup.end + 1,limit).some(({paths}) =>
        paths.has(parcel.drop) || paths.has(parcel.recovery));
    });
  });
}

export function settleTurn(board, state, navigator) {
  const actions = [];
  if (state.terminal) return {state, actions};
  navigator ??= streetNavigator(board);
  const full = [], partial = [];
  for (const [i,p] of board.parcels.entries()) {
    if (state.status[i] !== CARRIED || fuelLeft(board,state) < 1) continue;
    if (state.node === p.drop) full.push(p.id);
    else if (state.node === p.recovery) partial.push(p.id);
  }

  let accepted = full;
  if (partial.length) {
    // An ordinary full handover can also free a slot for another paying job.
    const afterFull = full.length ? applyAction(board,state,['drop',...full]) : state;
    if (!canEarn(board,afterFull,navigator,true)) accepted = full.concat(partial);
  }
  if (accepted.length) {
    const drop = ['drop',...accepted.sort()];
    state = applyAction(board,state,drop);
    actions.push(drop);
  }
  // Until the first future payment the only required service is, at most,
  // one pickup. Earliest arrivals include waits for every later green window.
  if (!state.terminal && !canEarn(board,state,navigator)) {
    state = applyAction(board,state,['finish']);
    actions.push(['finish']);
  }
  return {state, actions};
}

export function resolveTurn(board, before, action, navigator) {
  if (Array.isArray(action) && (action[0] === 'wait' || action[0] === 'wait-green')) {
    navigator ??= streetNavigator(board);
    const crossing = nextClosedCrossing(board,before,navigator);
    if (!crossing || action.length !== 1) throw new Error('No red crossing to wait for');
    const until = action[0] === 'wait' ? before.t + 1 : crossing.opens;
    let state = before;
    const actions = [];
    while (state.t < until && !state.terminal) {
      const turn = settleTurn(board,applyAction(board,state,['wait']),navigator);
      actions.push(['wait'],...turn.actions);
      state = turn.state;
    }
    return {state,actions};
  }
  const after = applyAction(board,before,action);
  const settled = settleTurn(board,after,navigator);
  return {state:settled.state, actions:[action,...settled.actions]};
}

export function replayTurns(board, actions) {
  if (!Array.isArray(actions) || actions.length > maxRouteLength(board)) throw new Error('Invalid route length');
  let position = 0;
  let turn = settleTurn(board,initialState(board));
  for (;;) {
    for (const expected of turn.actions) {
      const actual = actions[position++];
      if (!Array.isArray(actual) || actual.length !== expected.length ||
          expected.some((part,i) => part !== actual[i])) throw new Error('Missing or altered automatic action');
    }
    if (position === actions.length) return turn.state;
    const next = actions[position];
    const intent = Array.isArray(next) && next[0] === 'wait' ? ['wait-green'] : next;
    turn = resolveTurn(board,turn.state,intent);
  }
}
