import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { context as devvitContext, createServer as createDevvitServer } from '@devvit/web/server';
import { createLocalStore } from '../src/authority/local.js';
import { createService } from '../src/authority/service.js';
import { tutorial } from '../src/game/tutorial.js';
import { createRedditHandler } from '../src/platform/reddit.js';
import { localServer } from '../src/platform/local.js';

async function listen(t, server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  return 'http://127.0.0.1:' + server.address().port;
}
const post = (body) => ({method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});

test('the Reddit adapter takes identity from platform context and enforces the official installation', async t => {
  const context = {userId:'t2_real',username:'Rider',subredditName:'Home',appSlug:'crosstown-rush'};
  const seen = [];
  const service = {async handle(...args) {seen.push(args); return {open:true};}};
  const settings = {async get(){return 'Home';}};
  const reddit={getCurrentSubreddit:async()=>({name:'Home'})};
  const api = await listen(t,createServer(createRedditHandler({context, settings, redis:{}, reddit, service})));
  const ok = await fetch(api+'/api/today',{headers:{'x-user-id':'pretend'}});
  assert.equal(ok.status,200);
  assert.deepEqual(seen[0][3],{userId:'t2_real',username:'Rider'});
  context.subredditName='Elsewhere';
  assert.equal((await fetch(api+'/api/today')).status,403);
  assert.equal(seen.length,1);
  const skipped = await fetch(api+'/internal/warm',post({}));
  assert.equal(skipped.status,200);
  assert.equal(seen.length,1);
  context.subredditName=undefined;
  context.subredditId='t5_home';
  assert.equal((await fetch(api+'/internal/warm',post({}))).status,200);
  assert.equal(seen.length,2);
});

test('Devvit guest and signed-in requests share a daily without sharing a ranked attempt', async t => {
  const day='2026-11-27';
  const store=createLocalStore(':memory:');
  t.after(()=>store.close());
  const service=createService(store,{now:()=>Date.parse(day+'T12:00:00Z'),
    getPrepared:()=>({primary:{id:'sample',difficulty:'entry',board:tutorial,edits:[]}})});
  const api=await listen(t,createDevvitServer(createRedditHandler({context:devvitContext,
    settings:{get:()=> 'Home'},redis:{},reddit:{},service})));
  // These metadata headers model the Reddit gateway's trusted inputs to the SDK.
  const guest={'devvit-subreddit':'t5_home','devvit-subreddit-name':'Home',
    'devvit-app':'crosstown-rush','x-user-id':'t2_pretend'};
  const rider={...guest,'devvit-user':'t2_rider','devvit-user-name':'Rider'};
  const getToday=async headers=>(await fetch(api+'/api/today',{headers})).json();
  const start=headers=>fetch(api+'/api/days/'+day+'/start',{...post({}),headers:{...post({}).headers,...headers}});
  assert.equal((await getToday(guest)).authenticated,false);
  assert.equal((await start(guest)).status,401);
  assert.deepEqual(await service.listAccounts(),{userIds:[],nextCursor:null});
  assert.equal((await getToday(rider)).attempt,null);
  assert.equal((await start(rider)).status,200);
  const resumed=await getToday(rider);
  assert.equal(resumed.username,'Rider');
  assert.equal(resumed.attempt.sequence,0);
  assert.equal((await getToday(guest)).attempt,null);
  assert.equal((await fetch(api+'/api/days/'+day+'/practice',{headers:guest})).status,403);
});

test('only moderators can create posts or remove published remixes', async t => {
  const context={userId:'t2_123',username:'Courier',subredditName:'Home',appSlug:'crosstown-rush'};
  let allowed=false, created=0;
  const values=new Map();
  const redis={
    get:k=>values.get(k),
    set(k,v,opts){ if(opts?.nx && values.has(k)) return null; values.set(k,v); return 'OK';}
  };
  const reddit={
    getUserById:async id=>({id,username:'Courier'}),
    getModerators({subredditName, username}){
      assert.equal(subredditName,'Home');
      assert.equal(username,'Courier');
      return {all:async()=>[{id:allowed?'t2_123':'t2_other',username:'Courier'}]};
    },
    getPostsByUser(){return {all:async()=>[]};},
    submitCustomPost:async()=>{created++;return {id:'t3_xxx'};}
  };
  const service={removeRemix:async(day,id)=>{assert.equal(day,'2026-11-23');assert.equal(id,'child');return {removed:true};}};
  const api=await listen(t,createServer(createRedditHandler({context,settings:{get:()=> 'Home'},redis,reddit,service})));
  const call=(p,b={})=>fetch(api+p,post(b));
  assert.equal((await call('/internal/form/remove-remix',{day:'2026-11-23',id:'child'})).status,403);
  allowed=true;
  for(let i=0;i<2;i++) {
    assert.equal((await (await call('/internal/menu/create-post')).json()).navigateTo,'https://www.reddit.com/comments/xxx');
  }
  assert.equal(created,1);
  delete context.username;
  assert.equal((await (await call('/internal/menu/remove-remix')).json()).showForm.name,'removeRemix');
  assert.equal((await call('/internal/form/remove-remix',{day:'2026-11-23',id:'child'})).status,200);
});

test('scheduled cleanup resumes in a former official installation and leaves accounts alone on lookup failure', async t=>{
  const values=new Map([['courier:entry-post','t3_launch']]);
  const redis={get:key=>values.get(key),set:(key,value)=>values.set(key,value),del:key=>values.delete(key)};
  const accounts=['a','b','c','d','e','f'];
  const checked=[],deleted=[];
  let failLookup=true;
  const reddit={async getUserById(id) {
    if (id==='e' && failLookup) throw Object.assign(new Error('Lookup busy'),{status:429});
    return id==='f' ? undefined : {id};
  }};
  const service={async settleClosedDays(){}, async listAccounts(cursor) {
    checked.push(cursor);
    return {userIds:accounts.filter(id=>!cursor || id>cursor),nextCursor:null};
  }, async removeAccount(id) {deleted.push(id);return {done:true};}};
  const api=await listen(t,createServer(createRedditHandler({context:{subredditName:'OldHome'},
    settings:{get:()=> 'NewHome'},redis,reddit,service})));
  const run=()=>fetch(api+'/internal/check-accounts',post({}));
  assert.equal((await run()).status,429);
  assert.deepEqual(deleted,[]);
  failLookup=false;
  assert.equal((await run()).status,200);
  assert.deepEqual(checked,[null,'d']);
  assert.deepEqual(deleted,['f']);
  assert.equal(values.has('courier:privacy-cursor'),false);
  for(const postId of ['t3_unrelated','t3_launch']){
    assert.equal((await fetch(api+'/internal/post-delete',post({postId}))).status,200);
    assert.equal(values.has('courier:entry-post'),postId!=='t3_launch');
  }
});

test('local transport binds a persistent browser identity and serves only game assets', async t=>{
  const dir=await mkdtemp(join(tmpdir(),'crosstown-http-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  await writeFile(join(dir,'index.html'),'game');
  const {server}=localServer({directory:dir,database:join(dir,'game.sqlite'),now:()=>Date.UTC(2026,10,24,12)});
  const api=await listen(t,server);
  const today=await fetch(api+'/api/today');
  const cookie=today.headers.get('set-cookie').split(';')[0];
  const todayBody=await today.json();
  assert.equal(todayBody.open,true);
  assert.equal(todayBody.attempt,null);
  assert.equal(todayBody.board,undefined);
  const ranked=post({});
  ranked.headers.Cookie=cookie;
  const start=await fetch(api+'/api/days/2026-11-24/start',ranked);
  assert.equal(start.status,200);
  assert.ok((await start.json()).board.parcels.length>0);
  assert.equal((await (await fetch(api+'/api/today',{headers:{Cookie:cookie}})).json()).attempt.sequence,0);
  assert.equal((await (await fetch(api+'/api/today')).json()).attempt,null);
  assert.equal((await fetch(api+'/api/days/2026-11-24/start',{...ranked,headers:{...ranked.headers,Origin:'https://elsewhere.invalid'}})).status,403);
  assert.equal((await fetch(api+'/game.sqlite')).status,404);
  assert.equal((await fetch(api+'/src/content/season.json')).status,404);
  assert.equal((await fetch(api+'/internal/warm',post({}))).status,405);
  assert.equal(await (await fetch(api+'/')).text(),'game');
});
