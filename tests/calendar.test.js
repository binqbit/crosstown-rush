import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {loadCalendar} from '../src/content/calendar.js';
import sample from '../src/content/season.json' with {type: 'json'};
import {applyAction, initialState, legalActions, replay, score} from '../src/game/rules.js';

const path = process.env.CROSSTOWN_VERIFY_CATALOG;
const season = path ? JSON.parse(readFileSync(path, 'utf8')) : sample;
const {getPrepared, getPreparedDays} = loadCalendar(season);

function maximum(board) {
  const values = new Map();
  function search(state) {
    const key = [state.node, state.t, state.status.join('')].join('/');
    if (state.terminal) return score(board, state);
    if (values.has(key)) return values.get(key);
    let best = score(board, state);
    for (const action of legalActions(board,state)) {
      if (action[0] !== 'finish') best = Math.max(best, search(applyAction(board,state,action)));
    }
    values.set(key,best);
    return best;
  }
  return search(initialState(board));
}

test('dated slots are consecutive and every supplied map qualifies', () => {
  const days = Object.keys(season.days).sort();
  if (!path) assert.ok(days.filter(day => season.days[day].primary && season.days[day].reserve).length >= 31);
  assert.equal(getPrepared('1900-01-01'), null);
  assert.equal(getPrepared('__proto__'), null);
  for (const [i,day] of days.entries()) {
    if (i > 0) assert.equal(Date.parse(day)-Date.parse(days[i-1]),86_400_000);
    const pair = getPrepared(day);
    const sourcePair = season.days[day];
    if (!sourcePair.primary && !sourcePair.reserve) {
      assert.equal(pair, null);
      continue;
    }
    if (sourcePair.primary && sourcePair.reserve) assert.notEqual(pair.primary.id,pair.reserve.id);
    for (const [role,map] of Object.entries(pair)) {
      if (sourcePair[role] === null) {
        assert.equal(map,null);
        continue;
      }
      assert.equal(map.board.edges.filter(e => e.windows.length > 0).length, 1);
      assert.ok(map.edits.length > 0);
      assert.equal(new Set(map.edits.map(edit=>edit.id)).size,map.edits.length);
      const source = season.days[day][role];
      const parent = replay(map.board, source.route);
      assert.equal(parent.terminal,true);
      assert.equal(score(map.board, parent),source.optimum);
      for (const [index,edit] of map.edits.entries()) {
        assert.notEqual(edit.id,map.id);
        const witness = source.edits[index];
        const state = replay(edit.board,witness.route);
        assert.ok(state.terminal);
        assert.equal(score(edit.board,state),witness.optimum);
        assert.equal(edit.board.H,map.board.H);
      }
      for (let offset=1;offset<=Math.min(i,30);offset++) {
        for (const previous of Object.values(season.days[days[i-offset]])) {
          if (!previous) continue;
          assert.notEqual(previous.key,source.key);
          if (offset<=7) assert.notDeepEqual(previous.profile,source.profile);
        }
      }
    }
  }
});

test('the independent JS rules attain the certified maximum on every prepared city and every edit', () => {
  for (const day of getPreparedDays()) {
    for (const [role,map] of Object.entries(getPrepared(day))) {
      if (!map) continue;
      const source = season.days[day][role];
      assert.equal(maximum(map.board),source.optimum,day+' '+role);
      for (const [i,edit] of map.edits.entries()) {
        assert.equal(maximum(edit.board),source.edits[i].optimum,day+' '+edit.label);
      }
    }
  }
});

test('damaged maps fail independently and missing dates never roll a random replacement', t => {
  t.mock.method(console, 'error', () => {});
  const first = Object.keys(sample.days).sort()[0];
  const pair = structuredClone(sample.days[first]);
  pair.primary.board.parcels[0].value += 1;
  const isolated = () => loadCalendar({version:1, days:{[first]:pair}});
  const prepared = isolated().getPrepared(first);
  assert.equal(prepared.primary, null);
  assert.equal(prepared.reserve.id, pair.reserve.id);
  pair.reserve.edits[0].route = [['finish']];
  assert.equal(isolated().getPrepared(first), null);
});

test('an exhausted date leaves its neighbors available and a reserve can stand alone', () => {
  const first = Object.keys(sample.days).sort()[0];
  const pair = sample.days[first];
  const catalog = loadCalendar({version:1, days:{
    '2000-01-01': {primary:null,reserve:pair.reserve},
    '2000-01-02': {primary:null,reserve:null},
    '2000-01-03': pair,
  }});
  assert.equal(catalog.getPrepared('2000-01-01').reserve.id,pair.reserve.id);
  assert.equal(catalog.getPrepared('2000-01-02'),null);
  assert.equal(catalog.getPrepared('2000-01-03').primary.id,pair.primary.id);
  assert.deepEqual(catalog.getPreparedDays(),['2000-01-01','2000-01-03']);
});
