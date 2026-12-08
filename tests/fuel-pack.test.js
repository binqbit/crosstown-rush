import test from 'node:test';
import assert from 'node:assert/strict';
import {getPrepared} from '../src/content/calendar.js';
import {boardId} from '../src/content/board-certificate.js';
import {fuelSolution,qualifyFuelDay} from '../src/content/fuel-pack.js';
import {replayTurns} from '../src/game/player-turn.js';
import {score} from '../src/game/rules.js';

test('fuel qualification selects a playable reserve when the first map loses its strategic remix', () => {
  const original = getPrepared('2026-11-25');
  const converted = qualifyFuelDay(original);
  assert.ok(!converted.primary && converted.reserve);
  const map = converted.reserve;
  assert.notEqual(map.id,original.reserve.id);
  assert.equal(map.id,boardId(map.board));
  assert.deepEqual(map.board.fuel.stations,[map.board.parcels[0].drop]);
  assert.equal(map.board.fuel.price,2);
  assert.equal(original.reserve.board.fuel,undefined);
  assert.equal(map.difficulty,original.reserve.difficulty);
  assert.ok(map.edits.length >= 1);
  const best = fuelSolution(map.board);
  assert.ok(best.optimum > best.withoutFuel);
  assert.equal(best.fullDeliveries,map.board.parcels.length);
  assert.equal(score(map.board,replayTurns(map.board,best.route)),best.optimum);
  assert.equal(best.optimum,map.history.fuel.optimum);
  const plan = best.route.filter(([kind]) => kind === 'pick' || kind === 'move');
  for (const edit of map.edits) {
    assert.deepEqual(edit.board.fuel,map.board.fuel);
    assert.equal(boardId(edit.board),edit.id);
    const optimum = fuelSolution(edit.board);
    assert.equal(optimum.fullDeliveries,edit.board.parcels.length);
    assert.ok(fuelSolution(edit.board,plan).optimum < optimum.optimum);
    assert.equal(score(edit.board,replayTurns(edit.board,optimum.route)),optimum.optimum);
  }
  assert.equal(qualifyFuelDay({primary:original.primary,reserve:null}),null);
});
