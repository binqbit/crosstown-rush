import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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
  const api = await listen(t,createServer(createRedditHandler({context, settings, redis:{}, reddit:{}, service})));
  const ok = await fetch(api+'/api/today',{headers:{'x-user-id':'pretend'}});
  assert.equal(ok.status,200);
  assert.deepEqual(seen[0][3],{userId:'t2_real',username:'Rider'});
  context.subredditName='Elsewhere';
  assert.equal((await fetch(api+'/api/today')).status,403);
  assert.equal(seen.length,1);
  const skipped = await fetch(api+'/internal/warm',post({}));
  assert.equal(skipped.status,200);
  assert.equal(seen.length,1);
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
    getModerators(){return {all:async()=>allowed?[{name:'Courier'}]:[]};},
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
  assert.equal((await (await call('/internal/menu/remove-remix')).json()).showForm.name,'removeRemix');
  assert.equal((await call('/internal/form/remove-remix',{day:'2026-11-23',id:'child'})).status,200);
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
