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
  const context=await browser.newContext({viewport:{width:1230,height:850},hasTouch:true,reducedMotion:'reduce'});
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
  async function center(locator){
    await locator.scrollIntoViewIfNeeded();
    const {x,y,width,height}=await locator.boundingBox();
    return [x+width/2,y+height/2];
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
  await page.locator('.dispatch-job').getByRole('link',{name:'Play tutorial'}).click();
  await page.getByRole('heading',{name:'Your first delivery',exact:true}).waitFor();
  const short=[['move','Market'],['pick','B'],['move','Exchange'],['drop','A'],['move','Library'],['drop','B'],['finish']];
  const city=page.locator('.world-board:visible');
  async function checkDriven(expected){
    const actual=await city.locator('[data-road-from].is-traveled').evaluateAll(roads=>
      roads.map(road=>[road.dataset.roadFrom,road.dataset.roadTo]));
    assert.deepEqual(actual.sort(),expected.slice().sort(),'Only the confirmed directions are marked as driven');
  }
  async function cityPlan(boardView=city){
    return boardView.evaluate(svg=>({
      scenery:svg.querySelector('.world-scenery').innerHTML,
      roads:[...svg.querySelectorAll('[data-road-from]')].map(road=>[road.dataset.roadFrom,road.dataset.roadTo,road.querySelector('.world-asphalt').getAttribute('d')])
    }));
  }
  const places=page.getByRole('group',{name:'Where next?'});
  const marketCard=places.getByRole('button',{name:/Market/});
  const stayCard=places.getByRole('button',{name:/Stay here/i});
  for(const width of [280,320,390,768,1230]){
    await page.setViewportSize({width,height:844});
    await noOverflow();
    assert.equal(await city.count(),1);
    for(const choice of [marketCard,stayCard]){
      const bounds=await choice.boundingBox();
      assert.ok(bounds && bounds.y>=0 && bounds.y+bounds.height<=844,'Named destination and Stay here are on screen at '+width+'px');
      assert.ok(bounds.height>=44 && bounds.width>=44,'Turn choices fit a fingertip');
      if(width<=390)assert.ok(bounds.y+bounds.height<=(await city.boundingBox()).y,'Mobile turn choices appear before the map');
    }
  }
  assert.match(await marketCard.innerText(),/5 ticks/i);
  assert.match(await marketCard.innerText(),/Optional pickup · B for Library/i);
  assert.match(await stayCard.innerText(),/1 tick/i);
  const cargo=await page.locator('.trip-slots').innerText();
  const ticksLeft=page.locator('[data-ticks-left]');
  const guide=page.getByRole('region',{name:'Route preview'});
  const parcelA=page.locator('button[data-parcel="A"][data-kind="drop"]');
  await parcelA.focus();
  await parcelA.press('Enter');
  assert.match(await guide.innerText(),/Depot.*Market.*Exchange/s);
  assert.match(await guide.innerText(),/14 ticks to arrive.*1 tick to deliver/s);
  assert.match(await marketCard.innerText(),/On your route to Exchange/);
  assert.equal(await city.locator('[data-road-from].is-guided').count(),2);
  assert.equal(await city.locator('.world-stop.is-guide-target .world-sign text').first().textContent(),'Exchange');
  await checkDriven([]);
  assert.equal(await ticksLeft.getAttribute('data-ticks-left'),String(tutorial.H));
  await guide.getByRole('button',{name:'Close'}).press('Enter');
  assert.ok(await parcelA.evaluate(el=>el===document.activeElement),'Closing the preview restores keyboard focus to the parcel');
  assert.equal(await city.locator('.world-guideline').count(),0);
  const toll=await center(city.locator('.world-road.is-open .world-tag > rect').first());
  assert.ok(await page.evaluate(([x,y])=>Boolean(document.elementFromPoint(x,y)?.closest('.world-tag')),toll));
  await page.mouse.click(...toll);
  assert.equal(await ticksLeft.getAttribute('data-ticks-left'),String(tutorial.H),'Touching a road cost spends no ticks');
  assert.equal(await city.locator('.world-road[data-map-action], .world-road [data-map-action]').count(),0);
  assert.equal(await city.getByRole('button',{name:/Library/}).count(),0,'A distant stop cannot spend a turn');

  await city.getByRole('button',{name:/Stay.*Depot/i}).waitFor();
  await page.touchscreen.tap(...await center(city.locator('.world-courier')));
  assert.equal(await ticksLeft.getAttribute('data-ticks-left'),String(tutorial.H-1),'Tapping the parked van spends one tick');
  await stayCard.press('Space');
  assert.equal(await ticksLeft.getAttribute('data-ticks-left'),String(tutorial.H-2),'Stay spends exactly one further tick');
  assert.equal(await page.locator('.trip-stop h2').innerText(),tutorial.start);
  assert.equal(await page.locator('[data-score]').getAttribute('data-score'),'0');
  assert.equal(await page.locator('.trip-slots').innerText(),cargo);
  await checkDriven([]);
  const waited=applyAction(tutorial,applyAction(tutorial,initialState(tutorial),['wait']),['wait']);
  await page.emulateMedia({reducedMotion:'no-preference'});
  const market=city.getByRole('button',{name:/Market.*5 ticks/i});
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
  const firstMove=applyAction(tutorial,waited,short[0]);
  await checkDriven([['Depot','Market']]);
  assert.equal(await city.getByRole('button',{name:/Depot/}).count(),0,'A one-way trip does not unlock the reverse trip');
  await page.setViewportSize(portrait);
  const loadBounds=await page.locator('.trip-action.is-pick').boundingBox();
  const mapBounds=await page.locator('.world-board:visible').boundingBox();
  assert.ok(loadBounds.y+loadBounds.height<=mapBounds.y,'Cargo at the current stop is available above the mobile map');
  await shot('mobile-pickup');
  await page.emulateMedia({reducedMotion:'reduce'});
  const firstPickup=await drive(tutorial,firstMove,[short[1]]);
  await checkDriven([['Depot','Market']]);
  assert.equal(await page.locator('.world-effect').count(),0);
  // At this width the junction keeps its screen position between the two taps.
  await page.setViewportSize({width:1230,height:850});
  const exchange=city.getByRole('button',{name:/Exchange.*9 ticks/i});
  const junction=await center(exchange.locator('.world-junction'));
  await page.touchscreen.tap(...junction);
  await page.touchscreen.tap(...junction);
  assert.equal(await page.locator('.world-courier animateMotion').count(),0);
  assert.equal(await page.locator('.trip-stop h2').innerText(),'Exchange');
  const atExchange=applyAction(tutorial,firstPickup,short[2]);
  assert.equal(await ticksLeft.getAttribute('data-ticks-left'),String(tutorial.H-atExchange.t),'Second tap on arrival does not spend a stay');
  assert.equal(await places.locator('button.is-move').count(),2);
  const libraryCard=places.getByRole('button',{name:/Library/});
  assert.match(await libraryCard.innerText(),/13 ticks/i);
  assert.match(await libraryCard.innerText(),/Deliver B.*100 pts/i);
  assert.match(await places.getByRole('button',{name:/Bridge/}).innerText(),/8 ticks/i);
  await parcelA.click();
  assert.match(await guide.innerText(),/Deliver A here for 100 points/);
  const unloaded=await drive(tutorial,atExchange,[short[3]]);
  assert.equal(await guide.count(),0);
  await page.getByRole('link',{name:'Open daily dispatch'}).waitFor();
  await libraryCard.click();
  assert.equal(await page.locator('.trip-stop h2').innerText(),'Library');
  await drive(tutorial,applyAction(tutorial,unloaded,short[4]),short.slice(5));
  await page.locator('#route-review > summary').click();
  assert.equal(await city.getByRole('button').count(),0,'Completed map is view-only');
  await checkDriven([['Depot','Market'],['Market','Exchange'],['Exchange','Library']]);
  assert.equal((await (await context.request.get(origin+'/api/today')).json()).attempt,null);

  await page.locator('.receipt a[href="#daily"]').click();
  await page.locator('.dispatch-job [data-do="start"]').waitFor();
  await page.getByRole('link',{name:'Play tutorial'}).click();
  assert.equal(await page.locator('.trip-stop h2').innerText(),tutorial.start,'Starting a completed tutorial from dispatch opens a fresh lesson');
  const building=await center(city.locator('.world-scenery [data-landmark="Market"]'));
  await page.touchscreen.tap(...building);
  await page.touchscreen.tap(...building);
  assert.equal(await page.locator('.trip-stop h2').innerText(),'Market');
  assert.equal(await ticksLeft.getAttribute('data-ticks-left'),String(tutorial.H-5));
  const detour=[['pick','B'],['move','Exchange'],['drop','A'],['pick','C'],['move','Bridge']];
  const fromMarket=applyAction(tutorial,initialState(tutorial),short[0]);
  const atBridge=await drive(tutorial,fromMarket,detour);
  const bAddress=page.locator('button[data-parcel="B"][data-kind="drop"]');
  await bAddress.click();
  assert.match(await guide.innerText(),/one-way streets from Bridge do not lead to Library/);
  assert.equal(await city.locator('[data-road-from].is-guided').count(),0);
  await page.locator('button[data-parcel="C"][data-kind="recovery"]').click();
  assert.match(await guide.innerText(),/Bridge.*Shelter/s);
  assert.equal(await city.locator('[data-road-from="Bridge"][data-road-to="Shelter"].is-guided').count(),1);
  await drive(tutorial,atBridge,[['wait'],['wait']]);
  await page.locator('button[data-parcel="C"][data-kind="drop"]').click();
  assert.match(await guide.innerText(),/No route reaches this address in time to unload/);
  await page.getByRole('link',{name:'Open daily dispatch'}).click();
  assert.equal((await (await context.request.get(origin+'/api/today')).json()).attempt,null);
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
    await checkDriven([]);
  } finally {release();}
  let state=applyAction(board,initialState(board),witness.route[0]);
  await page.waitForFunction(left=>document.querySelector('[data-ticks-left]')?.dataset.ticksLeft===String(left),board.H-state.t);
  await shot('ranked-mobile'); await noOverflow();
  await page.reload();
  await page.getByRole('heading',{name:'Ranked shift',exact:true}).waitFor();
  assert.equal(await page.locator('[data-ticks-left]').getAttribute('data-ticks-left'),String(board.H-state.t));
  const firstLeg=witness.route[0][0]==='move'?[[board.start,state.node]]:[];
  await checkDriven(firstLeg);
  await page.route(filter,route=>route.fulfill({status:503,json:{error:'Dispatch temporarily unavailable.'}}),{times:1});
  await page.locator('button.is-wait').click();
  await page.getByRole('alert').getByText(/confirmed position is shown/).waitFor();
  assert.equal(await page.locator('[data-ticks-left]').getAttribute('data-ticks-left'),String(board.H-state.t));
  assert.equal(await page.locator('.trip-stop h2').innerText(),state.node);
  await checkDriven(firstLeg);
  const stop=witness.route.findIndex(a=>a[0]==='drop')+1;
  state=await drive(board,state,witness.route.slice(1,stop));
  await drive(board,state,[['finish']]);
  const official=score(board,state);
  await page.getByRole('link',{name:'Try another route'}).click();
  await page.getByRole('heading',{name:'Practice shift',exact:true}).waitFor();
  await checkDriven([]);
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

  // Exercise the normal ranked path after the last packaged date, across two players
  // and another midnight. Each published city must also survive a browser reload.
  const lastPrepared=Object.keys(season.days).sort().at(-1);
  clock=Date.parse(lastPrepared+'T12:00:00Z')+86400000;
  async function openNewDay(p){
    await p.goto(origin+'/#daily');
    await p.locator('[data-do="start"]').click();
    await p.getByRole('heading',{name:'Ranked shift',exact:true}).waitFor();
  }
  await openNewDay(page);
  assert.match(await page.locator('.trip-date').innerText(),/Easy|Regular|Challenge/);
  const generated=await cityPlan();
  assert.ok(generated.scenery.length>0 && generated.roads.length>0);
  await shot('procedural-day');
  const staleTab=await context.newPage();
  await staleTab.goto(page.url());
  await staleTab.getByRole('heading',{name:'Ranked shift',exact:true}).waitFor();
  const from=await page.locator('.trip-stop h2').innerText();
  await page.locator('.trip-destinations button.is-move').first().click();
  await page.waitForFunction(start=>{
    const stop=document.querySelector('.trip-stop h2');
    return stop && stop.textContent!==start;
  },from);
  const to=await page.locator('.trip-stop h2').innerText();
  await staleTab.locator('button.is-wait').click();
  await staleTab.getByRole('alert').getByText(/latest confirmed position has been restored/).waitFor();
  assert.equal(await staleTab.locator('.trip-stop h2').innerText(),to);
  const syncedTrail=staleTab.locator('.world-board:visible [data-road-from].is-traveled');
  assert.equal(await syncedTrail.count(),1);
  assert.deepEqual(await syncedTrail.evaluate(el=>[el.dataset.roadFrom,el.dataset.roadTo]),[from,to]);
  await staleTab.close();
  await page.reload();
  await page.getByRole('heading',{name:'Ranked shift',exact:true}).waitFor();
  await checkDriven([[from,to]]);
  assert.deepEqual(await cityPlan(),generated);
  if(screenshotDir)await city.screenshot({path:join(screenshotDir,'generated-city-after-driving.png')});
  await openNewDay(guest);
  assert.deepEqual(await cityPlan(guest.locator('.world-board:visible')),generated);
  clock+=86400000;
  await openNewDay(page);
  const nextCity=await cityPlan();
  assert.notEqual(nextCity.scenery,generated.scenery);
  assert.notDeepEqual(nextCity.roads,generated.roads);
  await checkDriven([]);
  assert.deepEqual(errors,[]);
  console.log('Browser passed. Tutorial 200, ranked '+official+', practice '+witness.optimum+', touch and keyboard, 280–1230px layouts, confirmed road history on reload, archive, published remix and generated daily rollover for two couriers.');
} finally {
  await browser?.close();
  await new Promise(resolve=>server.close(resolve));
  await rm(directory,{recursive:true,force:true});
}
