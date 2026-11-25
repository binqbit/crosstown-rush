import test from 'node:test';
import assert from 'node:assert/strict';
import {initialState, legalActions, applyAction, replay, score, validateBoard} from '../src/game/rules.js';
import {tutorial} from '../src/game/tutorial.js';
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
