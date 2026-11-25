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
import { initialState, score } from '../src/game/rules.js';
import { resolveTurn } from '../src/game/player-turn.js';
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
  const banner=page.locator('.trip-finish-banner');
  const results=page.getByRole('button',{name:'View results',exact:true});
  async function openResults(expectedPoints,keyboard=false) {
    await results.waitFor();
    assert.equal(await page.locator('.receipt').count(),0,'The receipt opens only when the player asks for results');
    assert.match(await banner.innerText(),new RegExp('\\b'+expectedPoints+'\\b'));
    if(keyboard){await results.focus();await results.press('Enter');}
    else await results.click();
    await page.locator('.receipt').waitFor();
    assert.match(await page.locator('.receipt h2').innerText(),new RegExp('^'+expectedPoints+'\\s'));
  }
  function choice(action) {
    const [kind,...items]=action;
    const options=page.locator('button.trip-action.is-'+(kind==='wait-green'?'wait':kind));
    if(kind==='move')return options.getByText('Drive to '+items[0],{exact:true});
    if(kind==='pick')return options.getByText('Pick up '+items[0],{exact:true});
    return items.length ? options.filter({hasText:items.join(' + ')}).first() : options;
  }
  async function drive(board,state,actions) {
    for(const action of actions){
      const {state:next}=resolveTurn(board,state,action);
      await choice(action).click();
      if(action[0]==='finish') await page.locator('[data-do="confirm-finish"]').click();
      if(next.terminal) {
        if(await page.evaluate(()=>matchMedia('(prefers-reduced-motion: reduce)').matches)){
          assert.equal(await banner.getAttribute('data-phase'),'arrived','Reduced motion goes straight to the parked arrival');
          assert.equal(await page.locator('.world-courier animateMotion').count(),0);
        }
        await openResults(score(board,next));
      } else {
        await page.waitForFunction(left=>Number(document.querySelector('[data-ticks-left]')?.dataset.ticksLeft)===left,board.H-next.t);
        assert.equal(await page.locator('[data-score]').getAttribute('data-score'),String(score(board,next)));
      }
      state=next;
    }
    return state;
  }
  // Witnesses are raw replays. Submit the player's decisions and verify the
  // browser and service supply the automatic steps in the same sequence.
  function decisions(board,replay) {
    let state=initialState(board), offset=0;
    const intents=[];
    while(offset<replay.length) {
      const action=replay[offset][0]==='wait' ? ['wait-green'] : replay[offset];
      const turn=resolveTurn(board,state,action);
      assert.deepEqual(turn.actions,replay.slice(offset,offset+turn.actions.length));
      offset+=turn.actions.length;
      intents.push(action);
      state=turn.state;
    }
    return intents;
  }
  await page.goto(origin);
  await page.locator('[data-do="start"]').waitFor();
  await shot('dispatch'); await noOverflow();
  await page.locator('.dispatch-job').getByRole('link',{name:'Play tutorial'}).click();
  await page.getByRole('heading',{name:'Your first delivery',exact:true}).waitFor();
  const short=[['move','Market'],['pick','B'],['move','Exchange'],['move','Library']];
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
  assert.equal(await page.locator('button.is-wait').count(),0,'There is no reason to wait at Depot');
  for(const width of [280,320,390,768,1230]){
    await page.setViewportSize({width,height:844});
    await noOverflow();
    assert.equal(await city.count(),1);
    {
      const bounds=await marketCard.boundingBox();
      assert.ok(bounds && bounds.y>=0 && bounds.y+bounds.height<=844,'Named destination is on screen at '+width+'px');
      assert.ok(bounds.height>=44 && bounds.width>=44,'Turn choices fit a fingertip');
      if(width<=390)assert.ok(bounds.y+bounds.height<=(await city.boundingBox()).y,'Mobile turn choices appear before the map');
    }
  }
  assert.match(await marketCard.innerText(),/5 ticks/i);
  assert.match(await marketCard.innerText(),/Optional pickup · B for Library/i);
  const cargo=await page.locator('.trip-slots').innerText();
  const ticksLeft=page.locator('[data-ticks-left]');
  const guide=page.getByRole('region',{name:'Route preview'});
  const parcelA=page.locator('button[data-parcel="A"][data-kind="drop"]');
  await parcelA.focus();
  await parcelA.press('Enter');
  assert.match(await guide.innerText(),/Depot.*Market.*Exchange/s);
  assert.match(await guide.innerText(),/14 ticks.*tick 15/s);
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

  await page.touchscreen.tap(...await center(city.locator('.world-courier')));
  assert.equal(await ticksLeft.getAttribute('data-ticks-left'),String(tutorial.H),'Tapping the parked van at Depot spends no ticks');
  assert.equal(await page.locator('.trip-slots').innerText(),cargo);
  await checkDriven([]);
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
  const firstMove=resolveTurn(tutorial,initialState(tutorial),short[0]).state;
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
  const exchange=city.getByRole('button',{name:/Exchange.*10 ticks.*100 points/i});
  const junction=await center(exchange.locator('.world-junction'));
  await page.touchscreen.tap(...junction);
  await page.touchscreen.tap(...junction);
  assert.equal(await page.locator('.world-courier animateMotion').count(),0);
  assert.equal(await page.locator('.trip-stop h2').innerText(),'Exchange');
  const atExchange=resolveTurn(tutorial,firstPickup,short[2]).state;
  assert.equal(await ticksLeft.getAttribute('data-ticks-left'),String(tutorial.H-atExchange.t),'Second tap on arrival does not spend a stay');
  assert.equal(await places.locator('button.is-move').count(),2);
  const libraryCard=places.getByRole('button',{name:/Library/});
  assert.match(await libraryCard.innerText(),/14 ticks.*13 drive.*1 unload/is);
  assert.match(await libraryCard.innerText(),/100/);
  assert.match(await libraryCard.innerText(),/last stop|shift ends|end of shift/i);
  assert.match(await places.getByRole('button',{name:/Bridge/}).innerText(),/8 ticks/i);
  assert.equal(await parcelA.count(),0,'A automatically leaves the van at Exchange');
  assert.equal(await page.locator('[data-score]').getAttribute('data-score'),'100');
  assert.equal(await page.locator('button.is-drop').count(),0);
  await page.getByRole('link',{name:'Open daily dispatch'}).waitFor();
  // Finish from the mobile controls, where the map can initially be below
  // the fold. Sample the actual moving van until the explicit results button
  // appears, without fast-forwarding the SVG or the browser's timers.
  await page.setViewportSize(portrait);
  await page.emulateMedia({reducedMotion:'no-preference'});
  await libraryCard.focus();
  await libraryCard.press('Enter');
  const flight=await motion.evaluate(async animation=>{
    const svg=animation.ownerSVGElement, van=animation.parentElement;
    const road=svg.querySelector('[data-road-from="Exchange"][data-road-to="Library"] .world-asphalt');
    const length=road.getTotalLength();
    const points=Array.from({length:101},(_,i)=>road.getPointAtLength(length*i/100));
    const trace={moving:false, visible:false, parked:false, premature:false, offRoute:false};
    const timeout=performance.now()+5000;
    while(performance.now()<timeout){
      if(!svg.isConnected)throw Error('The last drive map was replaced before arrival');
      const pose=svg.getScreenCTM().inverse().multiply(van.getScreenCTM());
      const distance=p=>Math.hypot(pose.e-p.x,pose.f-p.y);
      const moving=distance(points[0])>2 && distance(points.at(-1))>2;
      const shown=Boolean(document.querySelector('[data-do="view-results"]'));
      trace.premature ||= Boolean(document.querySelector('.receipt')) || (shown && distance(points.at(-1))>1);
      if(moving){
        trace.moving=true;
        trace.premature ||= document.querySelector('.trip-finish-banner')?.dataset.phase!=='driving' ||
          Boolean(document.querySelector('.trip-finish-total')) || /shift complete/i.test(document.querySelector('#announcement').textContent);
        const screen=van.getScreenCTM();
        trace.visible ||= !svg.closest('details:not([open])') && svg.checkVisibility() &&
          screen.e>=0 && screen.e<innerWidth && screen.f>=0 && screen.f<innerHeight;
        trace.offRoute ||= Math.min(...points.map(distance))>Math.max(2,length/100);
      }
      if(shown){trace.parked=distance(points.at(-1))<1;return trace;}
      await new Promise(requestAnimationFrame);
    }
    throw Error('No results button after the final drive');
  });
  assert.deepEqual(flight,{moving:true,visible:true,parked:true,premature:false,offRoute:false});
  assert.ok(await results.evaluate(el=>el===document.activeElement),'A keyboard arrival hands focus to View results');
  assert.match(await banner.innerText(),/Library/);
  assert.match(await banner.innerText(),/100/,'The final stop names its payout');
  await shot('final-arrival-mobile');
  await page.reload();
  await results.waitFor();
  assert.equal(await city.locator('animateMotion').count(),0,'A restored arrival starts parked');
  await openResults(200,true);
  assert.match(await page.locator('.receipt').innerText(),/Library/);
  await page.reload();
  await page.locator('.receipt').waitFor();
  await page.emulateMedia({reducedMotion:'reduce'});
  assert.equal(await page.locator('button.is-wait').count(),0);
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
  const detour=[['pick','B'],['move','Exchange'],['pick','C'],['move','Bridge']];
  const atBridge=await drive(tutorial,firstMove,detour);
  const bAddress=page.locator('button[data-parcel="B"][data-kind="drop"]');
  await bAddress.click();
  assert.match(await guide.innerText(),/one-way streets from Bridge do not lead to Library/);
  assert.equal(await city.locator('[data-road-from].is-guided').count(),0);
  await page.locator('button[data-parcel="C"][data-kind="recovery"]').click();
  assert.match(await guide.innerText(),/Bridge.*Shelter/s);
  assert.equal(await city.locator('[data-road-from="Bridge"][data-road-to="Shelter"].is-guided').count(),1);
  await drive(tutorial,atBridge,[['move','Shelter']]);
  assert.match(await page.locator('.receipt h2').innerText(),/^140\s/);
  await page.locator('.receipt a[href="#daily"]').click();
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
  const route=decisions(board,witness.route);
  await choice(route[0]).click();
  await pending;
  try {
    await page.locator('.shift-sync:visible').waitFor();
    assert.equal(await page.locator('[data-ticks-left]').getAttribute('data-ticks-left'),String(board.H));
    assert.equal(await page.locator('.world-courier animateMotion').count(),0);
    assert.equal(await page.locator('.trip-stop h2').innerText(),board.start);
    await checkDriven([]);
  } finally {release();}
  let state=resolveTurn(board,initialState(board),route[0]).state;
  await page.waitForFunction(left=>document.querySelector('[data-ticks-left]')?.dataset.ticksLeft===String(left),board.H-state.t);
  await shot('ranked-mobile'); await noOverflow();
  await page.reload();
  await page.getByRole('heading',{name:'Ranked shift',exact:true}).waitFor();
  assert.equal(await page.locator('[data-ticks-left]').getAttribute('data-ticks-left'),String(board.H-state.t));
  const firstLeg=witness.route[0][0]==='move'?[[board.start,state.node]]:[];
  await checkDriven(firstLeg);
  await page.route(filter,route=>route.fulfill({status:503,json:{error:'Dispatch temporarily unavailable.'}}),{times:1});
  await choice(route[1]).click();
  await page.getByRole('alert').getByText(/confirmed position is shown/).waitFor();
  assert.equal(await page.locator('[data-ticks-left]').getAttribute('data-ticks-left'),String(board.H-state.t));
  assert.equal(await page.locator('.trip-stop h2').innerText(),state.node);
  await checkDriven(firstLeg);
  for(const action of route.slice(1)){
    if(score(board,state)>0)break;
    state=await drive(board,state,[action]);
  }
  await drive(board,state,[['finish']]);
  const official=score(board,state);
  await page.getByRole('link',{name:'Try another route'}).click();
  await page.getByRole('heading',{name:'Practice shift',exact:true}).waitFor();
  await checkDriven([]);
  await drive(board,initialState(board),route);
  assert.ok(witness.optimum>official);
  const standings=await (await context.request.get(origin+'/api/days/'+day+'/standings')).json();
  assert.deepEqual([standings.total,standings.mine.rank,standings.mine.points],[1,1,official]);

  clock=Date.parse(tomorrow+'T00:00:01Z');
  await page.getByRole('navigation').getByRole('link',{name:'Archive'}).click();
  await page.locator('a[href="#archive/'+day+'"]').click();
  const remix=pack.edits[0];
  await page.locator('a[href="#author/'+day+'/'+remix.id+'"]').click();
  await page.getByRole('heading',{name:'Remix workshop',exact:true}).waitFor();
  const edit=witness.edits.find(e=>e.id===remix.id);
  await drive(remix.board,initialState(remix.board),decisions(remix.board,edit.route));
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
  await staleTab.locator('button.is-finish').click();
  await staleTab.locator('[data-do="confirm-finish"]').click();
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

  // A controlled archive map puts the same parcel at an optional offer, then
  // at a red light. Exercise accepting the offer and driving past it for more.
  const practiceDay='2000-01-01';
  const fixture={start:'Depot',H:16,nodes:['Depot','Shelter','Bridge','Harbor','Yard'],
    edges:[{src:'Depot',dst:'Shelter',cost:2,windows:[]},{src:'Shelter',dst:'Bridge',cost:2,windows:[]},
      {src:'Bridge',dst:'Harbor',cost:3,windows:[[9,14]]},{src:'Depot',dst:'Yard',cost:3,windows:[]}],
    parcels:[{id:'A',origin:'Depot',drop:'Harbor',value:100,recovery:'Shelter',partial:40}]};
  await page.route('**/api/days/'+practiceDay+'/practice',r=>r.fulfill({json:{board:fixture,difficulty:'entry',day:practiceDay}}));
  await page.goto(origin+'/#practice/'+practiceDay);
  const atOffer=await drive(fixture,initialState(fixture),[['move','Shelter']]);
  assert.equal(await page.locator('[data-score]').getAttribute('data-score'),'0');
  assert.match(await page.locator('button.is-drop').innerText(),/40/);
  await drive(fixture,atOffer,[['drop','A']]);
  await page.locator('[data-do="restart"]').click();
  const atSignal=await drive(fixture,initialState(fixture),[['move','Shelter'],['move','Bridge']]);
  const red=page.locator('button.is-wait');
  assert.match(await red.innerText(),/5 ticks/);
  await red.focus();
  await red.press('Space');
  await page.waitForFunction(()=>document.querySelector('[data-ticks-left]')?.dataset.ticksLeft==='7');
  assert.equal(await red.count(),0,'Waiting disappears once the crossing is green');
  await drive(fixture,resolveTurn(fixture,atSignal,['wait-green']).state,[['move','Harbor']]);
  assert.match(await page.locator('.receipt').innerText(),/100 points/);

  await page.locator('[data-do="restart"]').click();
  await choice(['finish']).click();
  await page.locator('[data-do="confirm-finish"]').click();
  await results.waitFor();
  assert.equal(await banner.locator('h2').innerText(),'Shift complete');
  assert.equal(await city.locator('animateMotion').count(),0,'Ending the shift while parked has no driving animation');
  await openResults(0);

  // Leaving mid-drive cancels its presentation. Even late completion from
  // the removed SVG must not replace the archive or announce the old shift.
  await page.locator('[data-do="restart"]').click();
  await page.emulateMedia({reducedMotion:'no-preference'});
  await choice(['move','Yard']).click();
  const abandoned=await motion.elementHandle();
  assert.ok(abandoned);
  const travelMs=await abandoned.evaluate(el=>el.getSimpleDuration()*1000);
  await page.getByRole('navigation').getByRole('link',{name:'Archive'}).click();
  await page.getByRole('navigation').locator('a[href="#archive"][aria-current="page"]').waitFor();
  await abandoned.evaluate(el=>el.dispatchEvent(new Event('endEvent')));
  await page.waitForTimeout(travelMs+80);
  assert.equal(await banner.count(),0);
  assert.equal(await page.locator('.receipt').count(),0);
  assert.doesNotMatch(await page.locator('#announcement').textContent(),/Yard|shift complete/i);
  await page.goto(origin+'/#practice/'+practiceDay);
  await results.waitFor();
  assert.equal(await city.locator('animateMotion').count(),0);
  assert.equal(await banner.locator('h2').innerText(),'Shift complete');
  assert.match(await banner.innerText(),/Yard/);
  await openResults(0);

  // An old tutorial save reached Library without pressing the former Deliver
  // or Finish buttons. Opening it from dispatch must offer the earned results.
  await page.evaluate(()=>{
    sessionStorage.clear();
    sessionStorage.setItem('crosstown/shift/v1/tutorial',JSON.stringify([
      ['move','Market'],['pick','B'],['move','Exchange'],['drop','A'],['move','Library']
    ]));
  });
  await page.goto(origin+'/#daily');
  await page.getByRole('link',{name:'Play tutorial'}).click();
  await openResults(200);
  await page.reload();
  assert.match(await page.locator('.receipt h2').innerText(),/^200\s/);
  assert.deepEqual(errors,[]);
  console.log('Browser passed. Tutorial 200, ranked '+official+', practice '+witness.optimum+', visible final drive and explicit results, touch and keyboard, 280–1230px layouts, confirmed road history on reload, archive, published remix and generated daily rollover for two couriers.');
} finally {
  await browser?.close();
  await new Promise(resolve=>server.close(resolve));
  await rm(directory,{recursive:true,force:true});
}
