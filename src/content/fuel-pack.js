// Server-only. Requalify the driving puzzle after adding a paid pump.
import {boardId} from './board-certificate.js';
import {nearestRoute} from './route-analysis.js';
import {fuelRoute} from '../game/fuel-route.js';
import {DELIVERED, initialState, legalActions, score, validateBoard} from '../game/rules.js';
import {nextClosedCrossing, replayTurns, resolveTurn, settleTurn} from '../game/player-turn.js';
import {streetNavigator} from '../game/streets.js';

const searchLimit = 24000;
const routeDecisions = route => route.filter(([kind]) => kind === 'pick' || kind === 'move');

// Compare the same roads and pickups while still allowing the best possible
// fuel purchases, waits, optional handovers and early finish on the new map.
export function fuelSolution(board, plan) {
  const navigator = streetNavigator(board);
  const start = settleTurn(board,initialState(board),navigator);
  const frontier = [], seen = new Set();
  function add(turn, parent, progress) {
    const {state,actions} = turn;
    const key = JSON.stringify([state.node,state.t,state.status,state.bought,state.terminal,progress]);
    if (seen.has(key)) return;
    if (frontier.length >= searchLimit) throw new Error('Fuel qualification exceeded its search bound');
    seen.add(key);
    frontier.push({state,actions,parent,progress});
  }
  add(start,-1,0);
  let best = 0, optimum = -1, withoutFuel = 0;
  const fullDeliveries = new Set();
  for (let i = 0; i < frontier.length; i++) {
    const {state,actions,parent,progress} = frontier[i];
    const value = score(board,state);
    if (!plan) state.status.forEach((status,index) => {
      if (status === DELIVERED) fullDeliveries.add(index);
    });
    if (value > optimum || (value === optimum && state.bought < frontier[best].state.bought)) {
      best = i;
      optimum = value;
    }
    if (!state.bought) withoutFuel = Math.max(withoutFuel,value);
    if (state.terminal) continue;
    // On the previous visit we already tried buying every affordable amount.
    // A purchase with no automatic handover cannot unlock another quantity.
    const justBought = parent >= 0 && actions.length === 1 && actions[0][0] === 'refuel';
    for (let action of legalActions(board,state)) {
      const [kind] = action;
      if (kind === 'finish' || (kind === 'refuel' && justBought)) continue;
      if (kind === 'wait') {
        if (!nextClosedCrossing(board,state,navigator)) continue;
        action = ['wait-green'];
      }
      let next = progress;
      if (plan && (kind === 'move' || kind === 'pick')) {
        if (plan[next]?.[0] !== kind || plan[next][1] !== action[1]) continue;
        next++;
      }
      add(resolveTurn(board,state,action,navigator),i,next);
    }
  }
  const parts = [];
  for (let i = best; i >= 0; i = frontier[i].parent) parts.push(frontier[i].actions);
  const route = parts.reverse().flat();
  if (!frontier[best].state.terminal) route.push(['finish']);
  const verified = replayTurns(board,route);
  if (!verified.terminal || score(board,verified) !== optimum) throw new Error('Fuel solution failed replay');
  return {optimum,withoutFuel,route,fullDeliveries:fullDeliveries.size};
}

function firstPaymentFits(board) {
  const starter = board.parcels[0];
  const arrival = streetNavigator(board).travel(board.start,0,board.fuel.initial - 1).get(starter.drop);
  if (!arrival) return false;
  let turn = settleTurn(board,initialState(board));
  for (const action of arrival.actions) turn = resolveTurn(board,turn.state,action);
  return turn.state.status[0] === DELIVERED && !turn.state.terminal && score(board,turn.state) >= board.fuel.price;
}

function qualifyEdit(fuel,choice,plan) {
  // Only the advertised road, light or pickup changes. All variants keep
  // the parent's pump locations, initial allocation and posted price.
  const child = validateBoard({...choice.board,fuel});
  if (!firstPaymentFits(child)) return null;
  const result = fuelSolution(child);
  if (result.fullDeliveries !== child.parcels.length || result.optimum <= result.withoutFuel ||
      fuelSolution(child,plan).optimum >= result.optimum) return null;
  return {id:boardId(child),label:choice.label,board:child};
}

function qualify(source) {
  if (!source) return null;
  const board = validateBoard(fuelRoute(source.board));
  if (!firstPaymentFits(board)) return null;
  const solution = fuelSolution(board);
  if (solution.fullDeliveries !== board.parcels.length || solution.optimum <= solution.withoutFuel) return null;
  const nearest = fuelSolution(board,routeDecisions(nearestRoute(source.board))).optimum;
  const ratio = nearest / solution.optimum;
  const difficulty = ratio >= .85 ? 'entry' : ratio >= .60 ? 'regular' : 'challenge';
  if (ratio < .4 || difficulty !== source.difficulty) return null;
  const plan = routeDecisions(solution.route);
  const edits = [];
  for (const choice of source.edits) {
    try {
      const edit = qualifyEdit(board.fuel,choice,plan);
      if (edit) edits.push(edit);
    } catch (error) {
      console.warn('Fuel qualification skipped remix '+choice.id+': '+error.message);
    }
  }
  if (!edits.length) return null;
  return {board,id:boardId(board),edits,difficulty,history:{...source.history,
    fuel:{optimum:solution.optimum,nearest,withoutFuel:solution.withoutFuel}}};
}

export function qualifyFuelDay(prepared) {
  if (!prepared) return null;
  const pair = {primary:null,reserve:null};
  for (const role of ['primary','reserve']) {
    const source = prepared[role];
    if (!source) continue;
    try {
      pair[role] = qualify(source);
    } catch (error) {
      console.warn('Fuel qualification skipped '+source.id+': '+error.message);
    }
  }
  return pair.primary || pair.reserve ? pair : null;
}
