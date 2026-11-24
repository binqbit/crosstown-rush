// Drive the built game through its real HTTP service with a temporary SQLite database.
import { chromium } from 'playwright-core';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, mkdir, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { constants } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { localServer } from '../src/platform/local.js';
import { initialState, applyAction, legalActions, score } from '../src/game/rules.js';
import { tutorial } from '../src/game/tutorial.js';
import { getPrepared } from '../src/content/calendar.js';

const project = fileURLToPath(new URL('../',import.meta.url));
const season = JSON.parse(await readFile(join(project,'src/content/season.json'),'utf8'));
const [day,tomorrow] = Object.keys(season.days).sort();
let clock = Date.parse(day+'T12:00:00Z');
const directory = await mkdtemp(join(tmpdir(),'crosstown-browser-'));
const screenshotDir = process.env.CROSSTOWN_SCREENSHOTS;
const {server} = localServer({directory:join(project,'dist/client'),database:join(directory,'couriers.sqlite'),now:()=>clock});
let browser;
try {
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const origin='http://127.0.0.1:'+server.address().port;
  let executablePath=process.env.CHROME_BIN;
  if (!executablePath) {
    const candidates=['google-chrome-stable','google-chrome','chromium','chromium-browser'];
    for (const name of candidates) {
      for (const dir of (process.env.PATH??'').split(delimiter)) {
        const binary=join(dir,name);
        if (await access(binary,constants.X_OK).then(()=>true,()=>false)) {executablePath=binary;break;}
      }
      if (executablePath) break;
    }
  }
  browser=await chromium.launch({executablePath,headless:true});
  const context=await browser.newContext({viewport:{width:1230,height:850},reducedMotion:'reduce'});
  const page=await context.newPage();
  page.setDefaultTimeout(8000);
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  const portrait={width:390,height:844};
  async function shot(name){
    if(!screenshotDir)return;
    await page.waitForFunction(()=>[...document.querySelectorAll('.world-courier animateMotion')].every(m=>{
      if(!m.ownerSVGElement.getClientRects().length)return true;
      const moving=m.parentElement.getCTM(),stop=m.ownerSVGElement.querySelector('.world-stop.is-here').getCTM();
      return Math.hypot(moving.e-stop.e,moving.f-stop.f)<.5;
    }));
    await mkdir(screenshotDir,{recursive:true});
    await page.screenshot({path:join(screenshotDir,name+'.png')});
  }
  async function noOverflow(){
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'No horizontal page overflow');
  }
  async function drive(board,state,actions) {
    for(const action of actions){
      const next=applyAction(board,state,action);
      const index=legalActions(board,state).findIndex(a=>JSON.stringify(a)===JSON.stringify(action));
      await page.locator('button[data-action="'+index+'"]').click();
      if(action[0]==='finish') await page.locator('[data-do="confirm-finish"]').click();
      if(next.terminal) {
        await page.locator('.receipt').waitFor();
        assert.match(await page.locator('.receipt h2').innerText(),new RegExp('^'+score(board,next)+'\\s'));
      } else {
        await page.waitForFunction(left=>Number(document.querySelector('[data-ticks-left]')?.dataset.ticksLeft)===left,board.H-next.t);
        assert.equal(await page.locator('[data-score]').getAttribute('data-score'),String(score(board,next)));
      }
      state=next;
    }
    return state;
  }
  await page.goto(origin);
  await page.locator('[data-do="start"]').waitFor();
  await shot('dispatch'); await noOverflow();
  await page.getByRole('link',{name:'Learn to play'}).click();
  await page.getByRole('heading',{name:'Tutorial',exact:true}).waitFor();
  const short=[['move','Market'],['pick','B'],['move','Exchange'],['drop','A'],['move','Library'],['drop','B'],['finish']];
  for(const width of [280,320,390,768,1230]){
    await page.setViewportSize({width,height:844});
    await noOverflow();
    const city=page.locator('.world-board:visible');
    assert.equal(await city.count(),1);
    const market=city.getByRole('button',{name:/Drive to Market/});
    const bounds=await market.boundingBox();
    assert.ok(bounds && bounds.y>=0 && bounds.y+bounds.height<844,'First destination is on screen');
  }
  await page.emulateMedia({reducedMotion:'no-preference'});
  const market=page.locator('.world-board:visible').getByRole('button',{name:/Drive to Market/});
  await market.focus();
  assert.equal(await page.locator('.is-move.is-preview').count(),1);
  await market.press('Enter');
  const motion=page.locator('.world-board:visible .world-courier animateMotion');
  await motion.waitFor({state:'attached'});
  const traveled=await motion.evaluate(animation=>{
    const svg=animation.ownerSVGElement, van=animation.parentElement;
    svg.pauseAnimations();
    const sample=t=>{
      svg.setCurrentTime(t);
      const m=van.getCTM();
      return {x:m.e,y:m.f};
    };
    const a=sample(0), b=sample(.18), c=sample(.9);
    const stop=svg.querySelector('.world-stop.is-here').getCTM();
    svg.unpauseAnimations();
    return {start:Math.hypot(a.x-b.x,a.y-b.y),end:Math.hypot(b.x-c.x,b.y-c.y),parked:Math.hypot(c.x-stop.e,c.y-stop.f)};
  });
  assert.ok(traveled.start>1 && traveled.end>1 && traveled.parked<.5,'Van travels along the selected road and parks at the marked stop');
  assert.ok(await page.evaluate(()=>document.activeElement.matches('.world-stop[data-map-action]')),'Keyboard stays on available stops');
  const firstMove=applyAction(tutorial,initialState(tutorial),short[0]);
  await page.setViewportSize(portrait);
  const loadBounds=await page.locator('.trip-action.is-pick').boundingBox();
  const mapBounds=await page.locator('.world-board:visible').boundingBox();
  assert.ok(loadBounds.y+loadBounds.height<=mapBounds.y,'Cargo at the current stop is available above the mobile map');
  await shot('mobile-pickup');
  await page.emulateMedia({reducedMotion:'reduce'});
  const firstPickup=await drive(tutorial,firstMove,[short[1]]);
  assert.equal(await page.locator('.world-effect').count(),0);
  const exchange=page.locator('.world-board:visible').getByRole('button',{name:/Drive to Exchange/});
  await exchange.click();
  assert.equal(await page.locator('.world-courier animateMotion').count(),0);
  assert.equal(await page.locator('.trip-stop h2').innerText(),'Exchange');
  await drive(tutorial,applyAction(tutorial,firstPickup,short[2]),short.slice(3));
  assert.equal((await (await context.request.get(origin+'/api/today')).json()).attempt,null);

  await page.locator('.receipt a[href="#daily"]').click();
  await page.setViewportSize(portrait);
  await page.locator('[data-do="start"]').waitFor(); await shot('dispatch-mobile'); await noOverflow();
  await page.locator('[data-do="start"]').click();
  await page.getByRole('heading',{name:'Ranked shift',exact:true}).waitFor();
  const pack=getPrepared(day).primary, witness=season.days[day].primary;
  const board=pack.board;
  let release;
  const hold=new Promise(resolve=>{release=resolve});
  const isRankedAction=request=>request.url().endsWith('/action') && request.method()==='POST';
  const filter='**/api/days/*/action';
  await page.route(filter,async route=>{await hold;await route.continue()},{times:1});
  const pending=page.waitForRequest(isRankedAction);
  const firstIndex=legalActions(board,initialState(board)).findIndex(a=>JSON.stringify(a)===JSON.stringify(witness.route[0]));
  await page.locator('button[data-action="'+firstIndex+'"]').click();
  await pending;
  try {
    await page.locator('.shift-sync:visible').waitFor();
    assert.equal(await page.locator('[data-ticks-left]').getAttribute('data-ticks-left'),String(board.H));
    assert.equal(await page.locator('.world-courier animateMotion').count(),0);
    assert.equal(await page.locator('.trip-stop h2').innerText(),board.start);
  } finally {release();}
  let state=applyAction(board,initialState(board),witness.route[0]);
  await page.waitForFunction(left=>document.querySelector('[data-ticks-left]')?.dataset.ticksLeft===String(left),board.H-state.t);
  await shot('ranked-mobile'); await noOverflow();
  await page.reload();
  await page.getByRole('heading',{name:'Ranked shift',exact:true}).waitFor();
  assert.equal(await page.locator('[data-ticks-left]').getAttribute('data-ticks-left'),String(board.H-state.t));
  await page.route(filter,route=>route.fulfill({status:503,json:{error:'Dispatch temporarily unavailable.'}}),{times:1});
  await page.locator('button.is-wait').click();
  await page.getByRole('alert').getByText(/confirmed position is shown/).waitFor();
  assert.equal(await page.locator('[data-ticks-left]').getAttribute('data-ticks-left'),String(board.H-state.t));
  assert.equal(await page.locator('.trip-stop h2').innerText(),state.node);
  const stop=witness.route.findIndex(a=>a[0]==='drop')+1;
  state=await drive(board,state,witness.route.slice(1,stop));
  await drive(board,state,[['finish']]);
  const official=score(board,state);
  await page.getByRole('link',{name:'Try another route'}).click();
  await drive(board,initialState(board),witness.route);
  assert.ok(witness.optimum>official);
  const standings=await (await context.request.get(origin+'/api/days/'+day+'/standings')).json();
  assert.deepEqual([standings.total,standings.mine.rank,standings.mine.points],[1,1,official]);

  clock=Date.parse(tomorrow+'T00:00:01Z');
  await page.getByRole('navigation').getByRole('link',{name:'Archive'}).click();
  await page.locator('a[href="#archive/'+day+'"]').click();
  const choice=pack.edits[0];
  await page.locator('a[href="#author/'+day+'/'+choice.id+'"]').click();
  await page.getByRole('heading',{name:'Remix workshop',exact:true}).waitFor();
  const edit=witness.edits.find(e=>e.id===choice.id);
  await drive(choice.board,initialState(choice.board),edit.route);
  await page.locator('[data-do="publish"]').click();
  await page.getByRole('heading',{name:'Bonus remix',exact:true}).waitFor();
  const url=page.url();
  const other=await browser.newContext({viewport:portrait});
  const guest=await other.newPage();
  await guest.goto(url);
  await guest.getByRole('heading',{name:'Bonus remix',exact:true}).waitFor();
  assert.deepEqual((await (await other.request.get(origin+'/api/days/'+day+'/standings')).json()).mine,null);
  await page.goto(origin+'/#standings/'+day);
  await page.getByText('Place 1 · '+official+' points').waitFor();
  await shot('standings-mobile'); await noOverflow();
  assert.deepEqual(errors,[]);
  console.log('Browser passed. Tutorial 200, ranked '+official+', practice '+witness.optimum+', delayed confirmation, keyboard driving, van movement, reduced motion, 280–1230px layouts, reload, archive and published remix.');
} finally {
  await browser?.close();
  await new Promise(resolve=>server.close(resolve));
  await rm(directory,{recursive:true,force:true});
}
