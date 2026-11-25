import test from 'node:test';
import assert from 'node:assert/strict';
import {initialState, legalActions, applyAction, replay, score, validateBoard} from '../src/game/rules.js';
import {tutorial} from '../src/game/tutorial.js';
import {resolveTurn, settleTurn, replayTurns, nextClosedCrossing} from '../src/game/player-turn.js';
import {streetNavigator} from '../src/game/streets.js';

const prefix = [['move','Market'], ['move','Exchange'], ['drop','A'], ['pick','C'],
  ['pick','D'], ['move','Bridge']];
const cross = [['move','Harbor'], ['drop','C','D']];
const recover = [['move','Shelter'], ['drop','C','D']];
const short = [['move','Market'], ['pick','B'], ['move','Exchange'], ['drop','A'],
  ['move','Library'], ['drop','B']];

test('a parcel route accounts for waiting on red and leaves time to unload', () => {
  const board = structuredClone(tutorial);
  board.edges.find(e => e.src === 'Bridge' && e.dst === 'Harbor').windows = [[4,9]];
  const state = {node:'Bridge',t:2,status:[2,0,1,0],terminal:false};
  board.H = 18;
  const navigator = streetNavigator(board);
  const trip = navigator.travel(state.node,state.t).get('Harbor');
  assert.deepEqual(trip,{end:17,actions:[['wait'],['wait'],['move','Harbor']]});
  const arrival = trip.actions.reduce((s,a) => applyAction(board,s,a),state);
  assert.equal(applyAction(board,arrival,['drop','C']).t,board.H);
  assert.equal(navigator.travel('Bridge',9).has('Harbor'),false);
  assert.equal(streetNavigator({...board,H:17}).travel('Bridge',2).has('Harbor'),false);
  assert.equal(navigator.travel('Harbor',17).has('Bridge'),false);
});

test('tutorial routes derive points from full and partial deliveries', () => {
  validateBoard(tutorial);
  for (const [actions, expectedTick, expectedScore] of [
    [short, 30, 200], [[...prefix, ...cross], 39, 300], [[['wait'], ['wait'], ...prefix, ...recover],39,180],
  ]) {
    const state = replay(tutorial, [...actions,['finish']]);
    assert.equal(state.t, expectedTick);
    assert.equal(state.terminal, true);
    assert.equal(score(tutorial, state), expectedScore);
  }
});

test('departure windows, horizon and delivery subsets respect the last usable tick', () => {
  const at = n => replay(tutorial, [...Array(n).fill(['wait']), ...prefix]);
  assert.equal(applyAction(tutorial, at(1), ['move','Harbor']).t, 39);
  assert.throws(() => applyAction(tutorial, at(2), ['move','Harbor']));
  const shelter = applyAction(tutorial, at(5), ['move','Shelter']);
  assert.equal(shelter.t, 41);
  const single = applyAction(tutorial, shelter, ['drop','D']);
  assert.deepEqual(single.status, [2,0,1,3]);
  assert.equal(score(tutorial,single), 140);
  const both = applyAction(tutorial, shelter, ['drop','D','C']);
  assert.equal(score(tutorial,both), 180);
  assert.equal(both.terminal, true);
  const tooLate = applyAction(tutorial, at(6), ['move','Shelter']);
  assert.equal(tooLate.t, 42);
  assert.deepEqual(legalActions(tutorial,tooLate), []);
  assert.equal(score(tutorial,tooLate), 100);
});

test('illegal and duplicate actions cannot alter the initial state or pay twice', () => {
  const start = initialState(tutorial);
  for (const invalid of [[], null, {}, ['move','Library'], ['pick','C'], ['wait',1], ['finish','x']]) {
    assert.throws(() => applyAction(tutorial, start, invalid));
  }
  assert.deepEqual(start, {node:'Depot',t:0,status:[1,0,0,0],terminal:false});
  const full = replay(tutorial,[['move','Market'],['pick','B'],['move','Exchange']]);
  assert.throws(() => applyAction(tutorial,full,['pick','C']));
  const accepted = applyAction(tutorial,full,['drop','A']);
  assert.throws(() => applyAction(tutorial,accepted,['drop','A']));
  assert.throws(() => applyAction(tutorial,accepted,['drop','B','B']));
  assert.throws(() => replay(tutorial,[['finish'],['wait']]));
  assert.throws(() => replay(tutorial,Array(44).fill(['wait'])));
});

test('arrival hands over full cargo, ends an empty branch, and preserves every primitive for replay', () => {
  const start = initialState(tutorial);
  const market = resolveTurn(tutorial,start,['move','Market']);
  const pickup = resolveTurn(tutorial,market.state,['pick','B']);
  const exchange = resolveTurn(tutorial,pickup.state,['move','Exchange']);
  assert.deepEqual(exchange.actions,[['move','Exchange'],['drop','A']]);
  assert.equal(exchange.state.t,16);
  const delivery = resolveTurn(tutorial,exchange.state,['move','Library']);
  assert.deepEqual(delivery.actions,[['move','Library'],['drop','B'],['finish']]);
  const actions = [market,pickup,exchange,delivery].flatMap(turn => turn.actions);
  assert.equal(score(tutorial,delivery.state),200);
  assert.deepEqual(replayTurns(tutorial,actions),replay(tutorial,actions));
  assert.throws(() => replayTurns(tutorial,actions.slice(0,-1)));
  assert.throws(() => replayTurns(tutorial,[...actions.slice(0,3),['move','Library']]));
  const noCargo = {...exchange.state,status:[2,0,0,0]};
  assert.deepEqual(resolveTurn(tutorial,noCargo,['move','Library']).actions,[['move','Library'],['finish']]);
});

test('a later green and a reachable pickup keep the shift open only if unloading fits', () => {
  const board = structuredClone(tutorial);
  board.edges.find(e => e.src === 'Bridge' && e.dst === 'Harbor').windows = [[30,32]];
  const state = {node:'Bridge',t:25,status:[2,0,1,0],terminal:false};
  board.edges = board.edges.filter(e => e.dst !== 'Shelter');
  board.H = 44;
  assert.deepEqual(settleTurn(board,state).actions,[]);
  const wait = resolveTurn(board,state,['wait']);
  assert.equal(wait.state.terminal,false);
  assert.deepEqual(settleTurn({...board,H:43},state).actions,[['finish']]);
  const empty = {...initialState(board), status:[2,0,0,0]};
  assert.deepEqual(settleTurn(board,empty).actions,[]);
  assert.deepEqual(settleTurn({...board,H:7},empty).actions,[['finish']]);
});

test('an alternate drop stays optional en route and pays automatically at a final stop', () => {
  const board = structuredClone(tutorial);
  board.edges.push({src:'Shelter',dst:'Harbor',cost:1,windows:[]});
  const before = {node:'Bridge',t:24,status:[2,0,1,1],terminal:false};
  const offered = resolveTurn(board,before,['move','Shelter']);
  assert.deepEqual(offered.actions,[['move','Shelter']]);
  const paid = resolveTurn(board,offered.state,['drop','C']);
  assert.equal(score(board,paid.state),140);
  const rest = resolveTurn(board,paid.state,['move','Harbor']);
  assert.deepEqual(rest.actions,[['move','Harbor'],['drop','D'],['finish']]);
  assert.equal(score(board,rest.state),240);
  assert.deepEqual(resolveTurn(tutorial,before,['move','Shelter']).actions,
    [['move','Shelter'],['drop','C','D'],['finish']]);
  const lastTick = resolveTurn({...tutorial,H:35},before,['move','Shelter']);
  assert.deepEqual(lastTick.actions,[['move','Shelter']]);
  assert.equal(lastTick.state.terminal,true);
  assert.equal(score(tutorial,lastTick.state),100);
});

test('one choice waits until the next usable departure and the primitive trace remains replayable', () => {
  const board = structuredClone(tutorial);
  board.edges[0].windows = [[3,6]];
  const start = initialState(board);
  const first = resolveTurn(board,start,['wait-green']);
  assert.deepEqual(first.actions,[['wait'],['wait'],['wait']]);
  assert.deepEqual(replayTurns(board,first.actions),first.state);
  assert.throws(() => replayTurns(board,[['wait']]));
  assert.throws(() => replayTurns(board,[['wait'],['finish']]));
  assert.equal(replay(board,[['wait'],['finish']]).terminal,true);
  assert.equal(resolveTurn(board,start,['wait']).state.t,1);
  assert.equal(resolveTurn(board,first.state,['move','Market']).state.t,8);
  assert.throws(() => resolveTurn(board,first.state,['wait']));
  assert.throws(() => resolveTurn(tutorial,initialState(tutorial),['wait-green']));
  const noJob = structuredClone(tutorial);
  noJob.edges.push({src:'Depot',dst:'Shelter',cost:2,windows:[[2,8]]});
  assert.equal(nextClosedCrossing(noJob,initialState(noJob)),null);
});

test('a shared address pays full cargo automatically and preserves a worthwhile alternate choice', () => {
  const board = structuredClone(tutorial);
  board.parcels[2].recovery = 'Exchange';
  const state = {node:'Market',t:5,status:[1,0,1,0],terminal:false};
  const stop = resolveTurn(board,state,['move','Exchange']);
  assert.deepEqual(stop.actions,[['move','Exchange'],['drop','A']]);
  assert.equal(stop.state.status[2],1);
  assert.equal(score(board,resolveTurn(board,stop.state,['drop','C']).state),140);
  // At the end of the shift there is no choice left. Both use the last
  // unloading tick together, even with different payment amounts.
  const last = resolveTurn({...board,H:15},state,['move','Exchange']);
  assert.deepEqual(last.actions,[['move','Exchange'],['drop','A','C']]);
  assert.equal(score(board,last.state),140);
  assert.equal(last.state.terminal,true);
});
