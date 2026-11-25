// The log records primitive moves, pickups, grouped handovers and finishes.
// One player turn can commit several of them together. The primitive replay
// consequently verifies old routes and today's automatic handovers alike.
import {CARRIED, WAITING, applyAction, initialState} from './rules.js';
import {firstGreen, streetNavigator} from './streets.js';

export function nextClosedCrossing(board, state) {
  if (state.terminal) return null;
  let next = null;
  let navigator;
  for (const edge of board.edges) {
    if (edge.src !== state.node || !edge.windows.length) continue;
    const opens = firstGreen(edge,state.t);
    const arrival = opens + edge.cost;
    if (opens <= state.t || arrival >= board.H || (next && opens >= next.opens)) continue;
    navigator ??= streetNavigator(board);
    if (canEarn(board,{...state,node:edge.dst,t:arrival},navigator)) next = {edge,opens};
  }
  return next;
}

function canEarn(board, state, navigator, skipAcceptedHere = false) {
  if (state.terminal) return false;
  const fromHere = navigator.travel(state.node, state.t);
  const space = state.status.filter(s => s === CARRIED).length < 2;
  return board.parcels.some((parcel, i) => {
    if (state.status[i] === CARRIED) {
      return [parcel.drop, parcel.recovery].some(address =>
        address != null && (!skipAcceptedHere || address !== state.node) && fromHere.has(address));
    }
    if (state.status[i] !== WAITING || !space) return false;
    const pickup = fromHere.get(parcel.origin);
    if (!pickup || pickup.end + 1 >= board.H) return false;
    const afterPickup = navigator.travel(parcel.origin, pickup.end + 1);
    return afterPickup.has(parcel.drop) || afterPickup.has(parcel.recovery);
  });
}

export function settleTurn(board, state) {
  const actions = [];
  if (state.terminal) return {state, actions};
  const navigator = streetNavigator(board);
  const full = [], partial = [];
  for (const [i,p] of board.parcels.entries()) {
    if (state.status[i] !== CARRIED) continue;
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

export function resolveTurn(board, before, action) {
  if (Array.isArray(action) && (action[0] === 'wait' || action[0] === 'wait-green')) {
    const crossing = nextClosedCrossing(board,before);
    if (!crossing || action.length !== 1) throw new Error('No red crossing to wait for');
    const until = action[0] === 'wait' ? before.t + 1 : crossing.opens;
    let state = before;
    const actions = [];
    while (state.t < until && !state.terminal) {
      const turn = settleTurn(board,applyAction(board,state,['wait']));
      actions.push(['wait'],...turn.actions);
      state = turn.state;
    }
    return {state,actions};
  }
  const after = applyAction(board,before,action);
  const settled = settleTurn(board,after);
  return {state:settled.state, actions:[action,...settled.actions]};
}

export function replayTurns(board, actions) {
  if (!Array.isArray(actions) || actions.length > board.H + 1) throw new Error('Invalid route length');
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
