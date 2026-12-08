import test from 'node:test';
import assert from 'node:assert/strict';
import {cargoBays} from '../src/client/cargo-bays.js';
import {initialState, replay} from '../src/game/rules.js';
import {resolveTurn} from '../src/game/player-turn.js';
import {tutorial} from '../src/game/tutorial.js';

test('a legacy route keeps the second parcel in place through an individual handover', () => {
  const [a,b,c] = tutorial.parcels;
  const route = [['wait'],['move','Market'],['pick','B'],['move','Exchange']];
  assert.deepEqual(cargoBays(tutorial,[]),[a,null]);
  assert.deepEqual(cargoBays(tutorial,route),[a,b]);
  route.push(['drop','A']);
  assert.equal(cargoBays(tutorial,route)[1],b);
  assert.deepEqual(cargoBays(tutorial,route),[null,b]);
  route.push(['pick','C'],['finish']);
  assert.ok(replay(tutorial,route).terminal);
  assert.deepEqual(cargoBays(tutorial,JSON.parse(JSON.stringify(route))),[c,b]);
});

test('a return trip fills the released bay and a grouped alternate handover empties both', () => {
  const board = structuredClone(tutorial);
  board.H = 100;
  board.edges.push({src:'Library',dst:'Exchange',cost:2,windows:[]});
  for (const parcel of board.parcels) parcel.id = 'job-' + parcel.id.toLowerCase();
  const [,b,c,d] = board.parcels;
  const log = [];
  let state = initialState(board);
  function take(...action) {
    const turn = resolveTurn(board,state,action);
    log.push(...turn.actions);
    state = turn.state;
  }
  take('move','Market');
  take('pick',b.id);
  take('move','Exchange');
  take('pick',d.id);
  assert.deepEqual(cargoBays(board,log),[d,b]);
  take('move','Library');
  assert.deepEqual(cargoBays(board,log),[d,null]);
  take('move','Exchange');
  take('pick',c.id);
  assert.deepEqual(cargoBays(board,log),[d,c]);
  take('move','Bridge');
  take('move','Shelter');
  assert.ok(state.terminal);
  assert.deepEqual(log.at(-2),['drop',c.id,d.id]);
  assert.deepEqual(cargoBays(board,log),[null,null]);
});
