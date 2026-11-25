import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {editedBoard, followsPlayerTurns} from '../src/content/board-certificate.js';
import {replayTurns} from '../src/game/player-turn.js';
import {loadCalendar} from '../src/content/calendar.js';
import {mechanicalKey} from '../src/content/mechanical-key.js';
import {generateDay} from '../src/content/daily-generator.js';
import {analyzeBoard, editedRouteValue} from '../src/content/route-analysis.js';
import sample from '../src/content/season.json' with {type: 'json'};
import {applyAction, initialState, legalActions, replay, score} from '../src/game/rules.js';

const path = process.env.CROSSTOWN_VERIFY_CATALOG;
const season = path ? JSON.parse(readFileSync(path, 'utf8')) : sample;
const {getPrepared, getPreparedDays} = loadCalendar(season);
const publicKeys = new Set(Object.values(sample.days).flatMap(pair=>Object.values(pair).filter(Boolean)
  .flatMap(entry=>[entry.key,...entry.edits.map(edit=>mechanicalKey(editedBoard(entry.board,edit.edit)))])));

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
      const parent = replayTurns(map.board, source.route);
      assert.equal(mechanicalKey(map.board),source.key);
      assert.equal(parent.terminal,true);
      assert.equal(score(map.board, parent),source.optimum);
      assert.deepEqual(map.edits.map(e=>e.id),source.edits.filter(e=>followsPlayerTurns(editedBoard(map.board,e.edit),e.route)).map(e=>e.id));
      for (const edit of map.edits) {
        assert.notEqual(edit.id,map.id);
        const witness = source.edits.find(e=>e.id===edit.id);
        const state = replayTurns(edit.board,witness.route);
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
      for (const edit of map.edits) {
        assert.equal(maximum(edit.board),source.edits.find(e=>e.id===edit.id).optimum,day+' '+edit.label);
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

test('generated dailies match the independent full rules search and provide qualified remixes', () => {
  const catalog=loadCalendar({version:1,days:{}});
  const seed='61'.repeat(32);
  const history=[];
  const fingerprints=new Set(publicKeys);
  const tiers=['entry','regular','entry','challenge','regular','entry','regular'];
  const start=Date.parse('2034-01-02'); // Monday
  for(let d=0;d<tiers.length;d++) {
    const day=new Date(start+d*86400000).toISOString().slice(0,10);
    const pair=catalog.generate(day,seed,history), packs=Object.values(pair).filter(Boolean);
    assert.ok(packs.length);
    for(const pack of packs) {
      assert.equal(pack.difficulty,tiers[d]);
      const main=analyzeBoard(pack.board,pack.difficulty);
      assert.ok(main);
      assert.equal(main.optimum,maximum(pack.board));
      assert.equal(main.optimum,score(pack.board,replayTurns(pack.board,main.route)));
      assert.equal(fingerprints.has(pack.history.key),false);
      assert.ok(pack.edits.length);
      assert.equal(new Set(pack.edits.map(edit=>mechanicalKey(edit.board))).size,pack.edits.length);
      for(const edit of pack.edits) {
        const child=analyzeBoard(edit.board);
        assert.ok(child);
        assert.equal(child.optimum,maximum(edit.board));
        assert.equal(child.optimum,score(edit.board,replayTurns(edit.board,child.route)));
        const retained=editedRouteValue(edit.board,main.route);
        assert.ok(retained===null || retained<child.optimum);
      }
      fingerprints.add(pack.history.key);
      assert.ok(history.every(h=>h.selection.every(p=>JSON.stringify(p.profile)!==JSON.stringify(pack.history.profile))));
    }
    if(d===0) {
      assert.deepEqual(catalog.generate(day,seed,history),pair);
      assert.notEqual(catalog.generate(day,'5f'.repeat(32),history).reserve.id,pair.reserve.id);
    }
    history.unshift({selection:packs.map(p=>p.history)});
  }
  assert.equal(catalog.generate('2034-02-30',seed,[]),null);
  const utcToday=new Date().toISOString().slice(0,10);
  assert.ok(catalog.generate(utcToday,seed,[]).reserve);
  assert.equal(loadCalendar(season).afterPreparedDates('1900-01-01'),false);
});

test('a generated fork can link districts beyond the catalog’s existing shortcuts', () => {
  const {primary}=generateDay(sample,'2037-01-11','03'.repeat(32));
  const existing=new Set();
  for(const pair of Object.values(sample.days)) for(const entry of Object.values(pair)) {
    if(entry?.difficulty!==primary.difficulty) continue;
    for(const a of entry.board.edges) {
      existing.add(JSON.stringify([a.src,a.dst]));
      for(const b of entry.board.edges) {
        if(a.dst===b.src) existing.add(JSON.stringify([a.src,b.dst]));
      }
    }
  }
  assert.ok(primary.board.edges.some(e=>!existing.has(JSON.stringify([e.src,e.dst]))));
  const certificate=analyzeBoard(primary.board,primary.difficulty);
  assert.equal(score(primary.board,replayTurns(primary.board,certificate.route)),certificate.optimum);
});

test('the daily reserve stays playable and fresh when the entire candidate budget is exhausted', () => {
  const testedTiers=new Set();
  const seed='ac'.repeat(32), history=[];
  const start=Date.parse(Object.keys(season.days).sort().at(-1))+86400000;
  for(let d=0;d<32;d++) {
    const day=new Date(start+d*86400000).toISOString().slice(0,10);
    const {primary,reserve}=generateDay(season,day,seed,history,0);
    assert.equal(primary,null);
    assert.ok(reserve.edits.length);
    assert.equal(publicKeys.has(mechanicalKey(reserve.board)),false);
    if (!testedTiers.has(reserve.difficulty)) {
      const main=analyzeBoard(reserve.board,reserve.difficulty);
      assert.equal(main.optimum,maximum(reserve.board));
      assert.deepEqual(main.profile,reserve.history.profile);
      for (const edit of reserve.edits) {
        const optimum=maximum(edit.board);
        const retained=editedRouteValue(edit.board,main.route);
        assert.ok(retained===null || retained<optimum);
        assert.equal(analyzeBoard(edit.board).optimum,optimum);
      }
      testedTiers.add(reserve.difficulty);
    }
    assert.ok(history.slice(0,30).every(h=>h.selection.every(p=>p.key!==reserve.history.key)));
    assert.ok(history.slice(0,7).every(h=>h.selection.every(p=>JSON.stringify(p.profile)!==JSON.stringify(reserve.history.profile))));
    history.unshift({selection:[reserve.history]});
  }
  assert.equal(testedTiers.size,3);
});

test('a damaged private street motif cannot break future generated days', () => {
  const broken=structuredClone(Object.values(sample.days)[0].primary);
  broken.board.edges=null;
  const slots=loadCalendar({version:1,days:{'2030-01-01':{primary:broken,reserve:null}}});
  const next=slots.generate('2030-01-02','40'.repeat(32),[]);
  assert.ok(next.primary || next.reserve);
});

test('a reserve still qualifies when a catalog update changes the planned profile for an opened day', () => {
  const seed='57'.repeat(32), catalog={version:1,days:{}};
  const day='2040-08-02';
  const planned=generateDay(catalog,day,seed,[],0).reserve;
  const current=generateDay(catalog,day,seed,[{selection:[planned.history]}],0).reserve;
  assert.notDeepEqual(current.history.profile,planned.history.profile);
  assert.notEqual(current.history.key,planned.history.key);
  assert.equal(analyzeBoard(current.board,current.difficulty).optimum,maximum(current.board));
  assert.ok(current.edits.length);
});
