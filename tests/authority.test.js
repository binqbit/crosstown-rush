import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createLocalStore } from '../src/authority/local.js';
import { createService } from '../src/authority/service.js';
import { createRedisStore } from '../src/authority/redis.js';
import { tutorial as board } from '../src/game/tutorial.js';
import { replay, score } from '../src/game/rules.js';

const day = '2026-11-24';
const tomorrow = '2026-11-25';
const alice = { userId: 't2_alice', username: 'Alice' };
const direct = [['move','Market'], ['move','Exchange'], ['drop','A']];
const local = [['move','Market'], ['pick','B'], ['move','Exchange'], ['drop','A'], ['move','Library'], ['drop','B'], ['finish']];
const full = [...direct, ['pick','C'], ['pick','D'], ['move','Bridge'], ['move','Harbor'], ['drop','D','C'], ['finish']];
const child = structuredClone(board);
child.edges.find(edge => edge.dst === 'Harbor').windows = [[0, 25]];
const main = { id: 'parent', board, difficulty: 'regular', edits: [{ id:'earlier', label:'Earlier crossing', board:child }] };
const reserve = { ...main, id:'reserve', difficulty:'entry' };
const schedule = () => ({ primary:main, reserve });
const url = (resource, date=day) => '/api/days/' + date + '/' + resource;
const error = status => (reason) => reason.status === status;

function setup(t, getPrepared = schedule) {
  const dir = mkdtempSync(join(tmpdir(), 'courier-authority-'));
  const filename = join(dir, 'game.sqlite');
  const store = createLocalStore(filename);
  t.after(() => { store.close(); rmSync(dir, { recursive:true, force:true }); });
  let clock = Date.parse(day + 'T18:00Z');
  const now = () => clock;
  const service = createService(store, { getPrepared, now });
  const call = (method, path, body, identity=alice) => service.handle(method, path, body, identity);
  async function complete(user, route, date=day) {
    await call('POST', url('start',date), {}, user);
    let result;
    for (let sequence=0;sequence<route.length;) {
      result = await call('POST', url('action',date), {sequence,action:route[sequence]}, user);
      sequence = result.sequence;
    }
    return result;
  }
  return { service, store, call, now, complete, filename, setTime: stamp => { clock = Date.parse(stamp); } };
}

test('only explicit authenticated start exposes today, retry or parallel starts resume the same durable shift', async t => {
  const { call, filename, now, complete } = setup(t);
  const teaser = await call('GET','/api/today',null,null);
  assert.deepEqual(teaser,{ day, open:true, authenticated:false, username:null, difficulty:'regular', attempt:null });
  await assert.rejects(call('POST',url('start'),{},null), error(401));
  await assert.rejects(call('GET',url('practice')), error(403));
  await assert.rejects(call('POST',url('start'),{ userId:'forged' }), error(400));
  await assert.rejects(call('GET',url('remixes')), error(403));
  const [first, resumed] = await Promise.all([call('POST',url('start'),{}), call('POST',url('start'),{})]);
  assert.deepEqual(first, resumed);
  assert.deepEqual(first.board,board);
  assert.equal(first.sequence,0);
  assert.deepEqual(first.actions,[]);
  assert.ok(!Object.hasOwn(first, 'edits'));
  const body = { sequence:0,action:local[0] };
  const before = await call('POST',url('action'),body);
  assert.deepEqual(before.actions,local.slice(0,1));
  const durable = createLocalStore(filename);
  try {
    const separate = createService(durable,{ getPrepared:schedule,now });
    assert.deepEqual(await separate.handle('POST',url('start'),{},alice),before);
    assert.deepEqual(await separate.handle('POST',url('action'),body,alice),before);
  } finally { durable.close(); }
  await assert.rejects(call('POST',url('action'),{ sequence:0,action:['wait'] }),error(409));
  await assert.rejects(call('POST',url('action'),{ sequence:2,action:['wait'] }),error(409));
  await assert.rejects(call('POST',url('action'),{ sequence:1,action:['move','Harbor'] }),error(422));
  await assert.rejects(call('POST',url('action'),{ sequence:1,action:['wait'],points:999 }),error(400));
  const result = await complete(alice,local);
  assert.equal(result.points,200);
  assert.deepEqual(result.actions,local);
  assert.deepEqual((await call('POST',url('start'),{})).actions,local);
  const practice = await call('GET',url('practice'));
  assert.equal(score(practice.board,replay(practice.board,full)),300);
  assert.equal((await call('GET',url('standings'))).mine.points,200);
  assert.deepEqual(await call('POST',url('action'),body),before);
  assert.deepEqual((await call('GET','/api/today')).attempt, {sequence:7, terminal:true, points:200});
});

test('accepted terminal retries cross midnight, incomplete attempts expire, and the archive preserves the published reserve', async t => {
  let prepared = { primary:null,reserve };
  const { call, setTime,complete } = setup(t, () => prepared);
  const other = { userId:'t2_partial',username:'Partial' };
  const previous = (await call('POST',url('start'),{},other)).board;
  setTime(day+'T23:59:59.999Z');
  const finished = await complete(alice,local);
  assert.equal(finished.difficulty,'entry');
  setTime(tomorrow+'T00:00:00.000Z');
  prepared = null;
  await assert.rejects(call('POST',url('action'),{ sequence:0,action:['finish'] },other),error(410));
  assert.deepEqual(await call('POST',url('action'),{sequence:4,action:['move','Library']}), finished);
  await assert.rejects(call('POST',url('action'),{sequence:6,action:['finish']}),error(409));
  assert.equal((await call('GET','/api/today')).open,false);
  assert.deepEqual((await call('GET',url('practice'),null,null)).board,previous);
  assert.deepEqual((await call('GET','/api/archive')).days,[{day,difficulty:'entry'}]);
  assert.equal((await call('GET',url('standings'))).total,1);
  await assert.rejects(call('GET',url('practice','2026-11-22')),error(404));
  await assert.rejects(call('GET',url('practice','2026-02-31')),error(400));
});

test('two workers opening an uncatalogued date publish one city that survives restart and midnight', async t => {
  const {store,filename,now,setTime} = setup(t);
  const newDay = '2034-05-04';
  setTime(newDay+'T00:00:01Z');
  const first = createService(store,{now});
  const secondStore = createLocalStore(filename);
  let published;
  try {
    const second = createService(secondStore,{now});
    const [a,b] = await Promise.all([
      first.handle('POST',url('start',newDay),{},alice),
      second.handle('POST',url('start',newDay),{},{userId:'t2_bob',username:'Bob'}),
    ]);
    assert.deepEqual(a.board,b.board);
    assert.equal(a.difficulty,'challenge');
    assert.deepEqual(a.actions,[]);
    published = a.board;
  } finally {secondStore.close();}
  const restarted = createLocalStore(filename);
  try {
    const reopened = createService(restarted,{now,getPrepared(){throw Error('Attempted to regenerate a published date');}});
    assert.deepEqual((await reopened.handle('POST',url('start',newDay),{},alice)).board,published);
    setTime('2034-05-05T00:01:00Z');
    assert.deepEqual((await reopened.handle('GET',url('practice',newDay),null,alice)).board,published);
    assert.deepEqual((await reopened.handle('GET','/api/archive',null,alice)).days,[{day:newDay,difficulty:'challenge'}]);
  } finally {restarted.close();}
});

test('the bundled authority freezes a newly qualified fuel map and leaves an existing single-tank day intact', async t => {
  const {store,now,setTime,call} = setup(t);
  const legacy = await call('POST',url('start'),{},alice);
  const defaultService = createService(store,{now});
  assert.deepEqual((await defaultService.handle('POST',url('start'),{},alice)).board,legacy.board);
  assert.equal(legacy.board.fuel,undefined);
  setTime(tomorrow+'T12:00:00Z');
  const fresh = await defaultService.handle('POST',url('start',tomorrow),{},alice);
  assert.ok(fresh.board.fuel.initial > 0 && fresh.board.fuel.initial < fresh.board.H);
  assert.equal(fresh.state.bought,0);
  assert.equal(fresh.points,0);
  setTime('2026-11-26T12:00:00Z');
  const restored = createService(store,{now,getPrepared(){throw Error('Archive attempted to requalify the previous map');}});
  assert.deepEqual((await restored.handle('GET',url('practice',tomorrow),null,alice)).board,fresh.board);
});

test('when both generated candidates miss the fuel difficulty the bounded retry still opens the correct daily', async t => {
  const {generate} = await import('../src/content/calendar.js');
  const {qualifyFuelDay} = await import('../src/content/fuel-pack.js');
  const {store,now,setTime} = setup(t);
  const date = '2034-05-08', seed = 'a1'.repeat(32);
  const first = generate(date,seed,[]);
  assert.equal(qualifyFuelDay(first),null);
  const key = 'courier:v1:generation-seed:v1';
  await store.atomic([key],() => ({set:[[key,seed]],result:true}));
  setTime(date+'T12:00:00Z');
  const result = await createService(store,{now}).handle('POST',url('start',date),{},alice);
  assert.ok(result.board.fuel);
  assert.equal(result.difficulty,first.reserve.difficulty);
  assert.equal(result.state.bought,0);
  assert.deepEqual(result.actions,[]);
});

test('all four tied at third qualify, each publishes once with a valid replay and a removed bonus stays claimed', async t => {
  const { call,complete,setTime,service } = setup(t);
  const players = ['A','B','C','D','E','F','G'].map(userId => ({userId, username:userId}));
  for (let i=0;i<players.length;i++) {
    await complete(players[i], i<2 ? full : i<6 ? local : [...direct,['finish']]);
  }
  setTime(tomorrow+'T00:00Z');
  const standings = await call('GET',url('standings'));
  assert.deepEqual(standings.rows.map(row=>row.rank),[1,1,3,3,3,3,7]);
  const valid = {editId:'earlier',actions:local};
  for (const player of players.slice(2,6)) {
    const menu = await call('GET',url('remixes'),null,player);
    assert.equal(menu.eligible,true);
    assert.deepEqual(menu.edits,main.edits);
    await assert.rejects(call('POST',url('remixes'),{...valid,actions:[['finish']]},player),error(422));
    const [published,duplicate] = await Promise.all([
      call('POST',url('remixes'),valid,player), call('POST',url('remixes'),valid,player)
    ]);
    assert.deepEqual(duplicate,published);
    assert.deepEqual((await call('GET',url('remixes/'+published.id),null,null)).board,child);
    assert.equal((await call('GET',url('remixes'),null,player)).eligible,false);
    await assert.rejects(call('POST',url('remixes'),{...valid,actions:[...direct,['finish']]},player),error(409));
  }
  const guest = await call('GET',url('remixes'),null,null);
  assert.equal(guest.items.length,4); assert.deepEqual(guest.edits,[]);
  await assert.rejects(call('POST',url('remixes'),valid,players[6]),error(403));
  const chosen = guest.items[0];
  assert.deepEqual(await service.removeRemix(day,chosen.id),{removed:true});
  const author = players.find(player=>player.userId===chosen.author);
  await assert.rejects(call('POST',url('remixes'),valid,author),error(409));
  await assert.rejects(call('GET',url('remixes/'+chosen.id)),error(404));
  assert.equal((await call('GET',url('remixes'))).items.length,3);
  assert.deepEqual((await call('GET',url('practice'))).board,board);
});

test('public pages preserve tied places across page boundaries and privacy erasure preserves original awards', async t => {
  const { call,complete,setTime,service } = setup(t);
  const players = Array.from({length:32},(_,i)=>({ userId:'u'+String(i).padStart(2,'0'), username:'Courier '+i }));
  for (const [i,person] of players.entries()) await complete(person,i<3 ? local : [['finish']]);
  setTime(tomorrow+'T09:00Z');
  await complete(players[0],local,tomorrow);
  const page = await call('GET',url('standings?offset=25'),null,players[31]);
  assert.equal(page.rows.length,7);
  assert.ok(page.rows.every(row=>row.rank===4 && row.points===0));
  assert.equal(page.mine.rank,4);
  const first = await service.listAccounts(null,3);
  assert.deepEqual(first,{userIds:['u00','u01','u02'],nextCursor:'u02'});
  assert.deepEqual(await service.removeAccount('u00',1),{done:false,removed:1});
  await assert.rejects(call('POST',url('start',tomorrow),{},players[0]),error(403));
  assert.deepEqual(await service.removeAccount('u00',1),{done:true,removed:1});
  assert.deepEqual((await service.listAccounts(first.nextCursor,2)).userIds,['u03','u04']);
  assert.equal((await call('GET',url('standings'),null,players[31])).mine.rank,3);
  assert.equal((await call('GET',url('remixes'),null,players[31])).eligible,false);
  assert.equal((await call('GET',url('standings'),null,players[0])).mine,null);
  await assert.rejects(call('GET',url('standings?offset=-1')),error(400));
});

test('local transaction rollback leaves every record and index unchanged', () => {
  const store=createLocalStore(':memory:');
  try {
    assert.throws(()=>store.atomic(['p'],()=>({set:[['p',{points:3}]],add:[['scores','p',null]]})));
    assert.equal(store.get('p'),null);
    assert.equal(store.count('scores'),0);
  } finally { store.close(); }
});

test('Devvit optimistic writes retry aborts by reading winning values, and never acknowledge uncertain failures', async () => {
  let value=null, attempts=0, released=0;
  const redis = {
    mGet: async () => [value],
    watch: async () => {
      let pending;
      return {
        multi: async()=>{}, set:async (_,v)=>{pending=v;},
        exec:async()=>{
          if (!attempts++) { value='4'; return []; }
          value=pending; return ['OK'];
        },
        unwatch:async()=>{released++;},
      };
    },
  };
  const store=createRedisStore(redis);
  assert.equal(await store.atomic(['p'],([p])=>({set:[['p',(p??0)+1]],result:(p??0)+1})),5);
  assert.equal(value,'5'); assert.equal(attempts,2);
  assert.equal(await store.atomic(['p'],([p])=>({result:p})),5);
  assert.equal(released,1);
  await assert.rejects(store.atomic(['p'],()=>{throw new Error('bad input');}),/bad input/);
  assert.equal(released,2);
  redis.watch=async()=>({multi:async()=>{},set:async()=>{},exec:async()=>{throw new Error('transport lost');}});
  await assert.rejects(store.atomic(['p'],()=>({set:[['p',99]],result:99})),/transport lost/);
});

test('a durable finish can wait past midnight: archive on a second process settles before granting editing rights', async t => {
  const { store, call, filename, now, setTime, complete } = setup(t);
  await complete(alice,direct);
  // Pause the original handler's map read after its ingress transaction commits.
  // A separate SQLite connection and service simulate recovery by another worker.
  const reader = createLocalStore(filename);
  t.after(()=>reader.close());
  const reached = Promise.withResolvers();
  const release = Promise.withResolvers();
  const slow = Object.create(store);
  slow.get = async key => {
    if (key === 'courier:v1:day:' + day) {
      reached.resolve();
      await release.promise;
    }
    return store.get(key);
  };
  const sender = createService(slow,{getPrepared:schedule,now});
  const recovered = createService(reader,{getPrepared:schedule,now});
  setTime(day+'T23:59:59.999Z');
  const finish = {sequence:direct.length,action:['finish']};
  const original = sender.handle('POST',url('action'),finish,alice);
  await reached.promise;
  setTime(tomorrow+'T00:00:00.000Z');
  const ranking = await recovered.handle('GET',url('standings'),null,alice);
  assert.equal(ranking.final,true);
  assert.deepEqual(ranking.mine,{points:100,name:'Alice',rank:1});
  assert.equal((await recovered.handle('GET',url('remixes'),null,alice)).eligible,true);
  const retry = await recovered.handle('POST',url('action'),finish,alice);
  release.resolve();
  assert.deepEqual(await original,retry);
  assert.equal((await call('GET',url('standings'))).total,1);
  assert.equal(store.get('courier:v1:log:'+day+':'+alice.userId).received,Date.parse(day+'T23:59:59.999Z'));
});

test('unfinished illegal receipts release their sequence on reconnect and a maintenance batch recovers missing responses', async t => {
  const { store, call, now, setTime, complete, service } = setup(t);
  await complete(alice,direct);
  const writer = Object.create(store);
  writer.get = async () => { throw new Error('lost worker after ingress'); };
  const interrupted = createService(writer,{getPrepared:schedule,now});
  await assert.rejects(interrupted.handle('POST',url('action'),{sequence:3,action:['move','Harbor']},alice),/lost worker/);
  assert.equal((await call('POST',url('start'),{})).sequence,3);
  const other = {userId:'late',username:'Late'};
  await call('POST',url('start'),{},other);
  setTime(day+'T23:59:59.999Z');
  await assert.rejects(interrupted.handle('POST',url('action'),{sequence:3,action:['finish']},alice),/lost worker/);
  setTime(tomorrow+'T00:00Z');
  await assert.rejects(call('POST',url('action'),{sequence:0,action:['finish']},other),error(410));
  await service.settleClosedDays();
  assert.equal((await call('GET',url('standings'))).mine.points,100);
  assert.equal((await call('GET',url('remixes'),null,other)).eligible,false);
});

test('closed standings stay provisional until every on-time receipt in a backlog is settled', async t => {
  const { store, call, service, now, setTime } = setup(t);
  const stranded = Object.create(store);
  stranded.get = async () => { throw Error('worker stopped'); };
  const submit = createService(stranded,{ getPrepared:schedule,now });
  const players = Array.from({length:26},(_,i)=>({ userId:'courier'+i,username:'Courier '+i }));
  for (const player of players) {
    await call('POST',url('start'),{},player);
    await assert.rejects(submit.handle('POST',url('action'),{sequence:0,action:['finish']},player),/worker stopped/);
  }
  setTime(tomorrow+'T00:01Z');
  const partial = await call('GET',url('remixes'),null,players[0]);
  assert.equal(partial.final,false);
  assert.equal(partial.eligible,false);
  assert.deepEqual(partial.edits,[]);
  await service.settleClosedDays();
  const final = await call('GET',url('standings'),null,players[0]);
  assert.equal(final.total,26);
  assert.equal(final.final,true);
  assert.equal(final.mine.rank,1);
  assert.equal((await call('GET',url('remixes'),null,players[0])).eligible,true);
});

test('an automatic final delivery commits and retries as one request across midnight', async t => {
  const {call,store,setTime,complete} = setup(t);
  await complete(alice,local.slice(0,4));
  const leg = {sequence:4,action:['move','Library']};
  setTime(day+'T23:59:59.999Z');
  const [one,two] = await Promise.all([call('POST',url('action'),leg),call('POST',url('action'),leg)]);
  assert.deepEqual(one,two);
  assert.deepEqual(one.actions,local);
  assert.equal(one.sequence,7);
  setTime(tomorrow+'T00:00Z');
  assert.deepEqual(await call('POST',url('action'),leg),one);
  await assert.rejects(call('POST',url('action'),{sequence:5,action:['drop','B']}),error(409));
  assert.deepEqual((await call('GET',url('standings'))).mine,{name:'Alice',points:200,rank:1});
  assert.equal(store.get('courier:v1:log:'+day+':'+alice.userId).received,Date.parse(day+'T23:59:59.999Z'));
});

test('resuming an older route settles an accepted legacy request before applying automatic handovers', async t => {
  const {call,store} = setup(t);
  await call('POST',url('start'),{});
  const logKey = 'courier:v1:log:'+day+':'+alice.userId;
  const receiptKey = 'courier:v1:receipt:'+day+':'+alice.userId;
  const history = local.slice(0,4);
  store.atomic([logKey,receiptKey],()=>({
    set:[[logKey,{mapId:main.id,actions:history,state:replay(board,history)}],
      [receiptKey,{sequence:4,action:['move','Library'],name:'Alice',received:Date.parse(day+'T17:00Z')}]],
    add:[['courier:v1:receipts:'+day,alice.userId,0]]
  }));
  const [resumed,other] = await Promise.all([call('POST',url('start'),{}),call('POST',url('start'),{})]);
  assert.deepEqual(resumed,other);
  assert.deepEqual(resumed.actions,local);
  const oldResponse = await call('POST',url('action'),{sequence:4,action:['move','Library']});
  assert.equal(oldResponse.state.terminal,false);
  assert.equal(oldResponse.sequence,5);
  await assert.rejects(call('POST',url('action'),{sequence:5,action:['drop','B']}),error(409));
  assert.equal((await call('GET',url('standings'))).total,1);
});

test('a new remix demonstration must include its automatic handovers', async t => {
  const {call,setTime,complete} = setup(t);
  await complete(alice,full);
  setTime(tomorrow+'T00:00Z');
  // Valid in primitive replay: retain starter A at Exchange and deliver B
  // at Library. Playing the same journey always hands over A on arrival.
  const forged = [local[0],local[1],local[2],local[4],local[5],local[6]];
  assert.equal(score(child,replay(child,forged)),100);
  await assert.rejects(call('POST',url('remixes'),{editId:'earlier',actions:forged}),error(422));
  assert.equal((await call('POST',url('remixes'),{editId:'earlier',actions:local})).author,'Alice');
});

test('waiting for green records its real ticks under one retriable command', async t => {
  const gated = structuredClone(board);
  gated.edges[0].windows = [[3,7]];
  const {call,setTime} = setup(t,() => ({primary:{...main,board:gated}}));
  await call('POST',url('start'),{});
  const request = {sequence:0,action:['wait-green']};
  setTime(day+'T23:59:59.999Z');
  const [first,duplicate] = await Promise.all([call('POST',url('action'),request),call('POST',url('action'),request)]);
  assert.deepEqual(first,duplicate);
  assert.deepEqual(first.actions,[['wait'],['wait'],['wait']]);
  assert.equal(first.state.t,3);
  assert.equal(first.sequence,3);
  const olderClient = {userId:'older-client',username:'B'};
  await call('POST',url('start'),{},olderClient);
  const alias = await call('POST',url('action'),{sequence:0,action:['wait']},olderClient);
  assert.deepEqual(alias.actions,first.actions);
  assert.equal(alias.sequence,3);
  await assert.rejects(call('POST',url('action'),{sequence:3,action:['wait-green']}),error(422));
  await assert.rejects(call('POST',url('action'),{sequence:3,action:['wait']}),error(422));
  setTime(tomorrow+'T00:00Z');
  assert.deepEqual(await call('POST',url('action'),request),first);
  await assert.rejects(call('POST',url('action'),{sequence:0,action:['wait']}),error(409));
  await assert.rejects(call('POST',url('action'),{sequence:1,action:['wait']}),error(409));
});
