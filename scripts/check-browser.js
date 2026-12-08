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
import { createLocalStore } from '../src/authority/local.js';
import { createService } from '../src/authority/service.js';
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
const database=join(directory,'couriers.sqlite');
async function publishSingleTankFixture(){
  // The running service should preserve the routes, scores and remix IDs of a
  // date published before paid pumps existed. Use the ordinary publishing path.
  const store=createLocalStore(database);
  try {
    const publisher=createService(store,{getPrepared,now:()=>clock});
    const info=await publisher.handle('GET','/api/today');
    assert.ok(info.open);
  } finally {store.close();}
}
await publishSingleTankFixture();
const {server} = localServer({directory:join(project,'dist/client'),database,now:()=>clock});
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
  const signedOut=await browser.newPage();
  await signedOut.route('**/api/today',route=>route.fulfill({json:{
    day,open:true,authenticated:false,username:null,difficulty:'entry',attempt:null
  }}));
  const rankRequests=[];
  signedOut.on('request',request=>{
    if(request.url().includes('/start'))rankRequests.push(request.url());
  });
  await signedOut.goto(origin);
  const signIn=signedOut.getByRole('button',{name:'Sign in with Reddit'});
  await signIn.click();
  await signedOut.getByText('Open this post in Reddit and sign in from the account menu to play ranked.',{exact:true}).first().waitFor();
  // Capture the real SDK effect at the browser boundary without signing in to Reddit.
  await signedOut.evaluate(()=>{
    globalThis.devvit={context:{postId:'t3_example'}};
    addEventListener('message',event=>{
      if(event.data?.type==='devvit-internal' && event.data.loginPrompt)globalThis.loginEffect=true;
    });
  });
  await signIn.press('Enter');
  await signedOut.waitForFunction(()=>globalThis.loginEffect===true,null,{timeout:5000});
  assert.deepEqual(rankRequests,[]);
  await signedOut.close();
  const context=await browser.newContext({viewport:{width:1230,height:850},hasTouch:true,reducedMotion:'reduce'});
  const page=await context.newPage();
  page.setDefaultTimeout(8000);
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  const config=JSON.parse(await readFile(join(project,'devvit.json'),'utf8'));
  const entries=config.post.entrypoints;
  const previewPage=await context.newPage();
  previewPage.on('pageerror',err=>errors.push(err.message));
  await previewPage.goto(origin+'/'+entries.default.entry);
  const openGame=previewPage.getByRole('button',{name:'Open game'});
  await openGame.waitFor();
  await previewPage.evaluate(()=>document.fonts.ready);
  for (const viewport of [{width:760,height:320},{width:320,height:320},{width:280,height:200}]) {
    await previewPage.setViewportSize(viewport);
    assert.ok(await openGame.evaluate(button=>{
      const {scrollWidth,scrollHeight}=document.documentElement;
      const bounds=button.getBoundingClientRect();
      return scrollWidth<=innerWidth && scrollHeight<=innerHeight && bounds.bottom<=innerHeight;
    }),'Inline post and launch button must fit without scrolling at '+JSON.stringify(viewport));
  }
  // Supply the entrypoints normally injected by Reddit. A real click must emit
  // the SDK's expanded-mode message for this app's full game.
  const gameUrl=origin+'/'+entries.game.entry;
  await previewPage.evaluate(url=>{
    window.devvit={entrypoints:{game:url}};
    window.addEventListener('message',event=>{
      if(event.data?.immersiveMode)document.body.dataset.opened=event.data.immersiveMode.entryUrl;
    });
  },gameUrl);
  await openGame.click();
  await previewPage.waitForFunction(url=>document.body.dataset.opened===url,gameUrl);
  await previewPage.close();
  const portrait={width:390,height:844};
  async function shot(name,view=page){
    if(!screenshotDir)return;
    await view.waitForFunction(()=>[...document.querySelectorAll('.world-courier animateMotion')].every(m=>{
      if(!m.ownerSVGElement.getClientRects().length)return true;
      const moving=m.parentElement.getCTM(),stop=m.ownerSVGElement.querySelector('.world-stop.is-here').getCTM();
      return Math.hypot(moving.e-stop.e,moving.f-stop.f)<.5;
    }));
    await mkdir(screenshotDir,{recursive:true});
    await view.screenshot({path:join(screenshotDir,name+'.png')});
  }
  async function noOverflow(view=page){
    assert.ok(await view.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'No horizontal page overflow');
  }
  async function checkTank(view,remaining,capacity){
    const tank=view.getByRole('meter',{name:'Fuel tank'});
    await tank.and(view.locator('[aria-valuenow="'+remaining+'"]')).waitFor();
    assert.equal(await tank.getAttribute('aria-valuemin'),'0');
    assert.equal(await tank.getAttribute('aria-valuemax'),String(capacity));
    assert.equal(await tank.getAttribute('aria-valuenow'),String(remaining));
    assert.match(await tank.getAttribute('aria-valuetext'),/gal/i);
    await view.waitForFunction(({remaining,capacity})=>{
      const track=document.querySelector('[role="meter"] .trip-fuel-track');
      const fill=track?.querySelector('i');
      return track?.clientWidth>0 && fill?.getBoundingClientRect().height>0 &&
        Math.abs(fill.getBoundingClientRect().width-track.clientWidth*remaining/capacity)<=2;
    },{remaining,capacity});
  }
  async function center(locator){
    await locator.scrollIntoViewIfNeeded();
    const {x,y,width,height}=await locator.boundingBox();
    return [x+width/2,y+height/2];
  }
  async function framing(view,origin){
    return view.locator('.world-board:visible').evaluate((svg,origin)=>{
      const start=svg.querySelector('.world-stop[data-map-stop="'+CSS.escape(origin)+'"]').getScreenCTM();
      const rack=document.querySelector('.trip-controls .trip-slots').getBoundingClientRect();
      return [start.e,start.f,rack.x,rack.y,window.scrollY];
    },origin);
  }
  function checkFraming(before,during){
    assert.ok(before.every((v,i)=>Math.abs(v-during[i])<=2),
      'Starting a drive keeps its junction, cargo bays and scroll position steady: '+before+' → '+during);
  }
  async function checkLinkedStop(view,name){
    const marked=view.locator('.world-board:visible .world-stop.is-stop-linked');
    assert.deepEqual(await marked.evaluateAll(signs=>signs.map(sign=>sign.dataset.mapStop)),[name]);
    assert.ok(await marked.locator('.world-locator-ring').isVisible(),'The junction has a visible location cue');
    assert.ok(await marked.locator('.world-locator-frame').isVisible(),'The matching address sign is visibly framed');
  }
  async function locateAndReturn(view,button,name,touch,capture){
    if(touch)await button.tap(); else await button.press('Enter');
    const back=view.locator('[data-do="return-from-locate"]');
    await back.waitFor();
    assert.equal(await view.locator('[data-location-name]').textContent(),name);
    await checkLinkedStop(view,name);
    const map=view.locator('.world-board:visible');
    const sign=map.locator('.world-stop.is-stop-linked .world-sign-back');
    assert.ok(await sign.evaluate(el=>{
      const r=el.getBoundingClientRect();
      const center=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
      return r.top>=0 && r.bottom<=innerHeight && r.left>=0 && r.right<=innerWidth && el.closest('.world-stop').contains(center);
    }),'Locating the parcel brings its address into view');
    assert.equal(await map.locator('[data-map-action]').count(),0,'Inspecting a parcel address cannot commit a drive');
    if(capture)await shot(capture,view);
    if(touch)await view.touchscreen.tap(...await center(sign));
    if(touch)await back.tap(); else await view.keyboard.press('Escape');
    await back.waitFor({state:'hidden'});
    assert.ok(await button.evaluate(el=>el===document.activeElement),'Returning from the map restores the same parcel address control');
  }
  const banner=page.locator('.trip-finish-banner');
  const results=page.getByRole('button',{name:'View results',exact:true});
  const chooseRoads=page.locator('[data-do="choose-roads"]');
  const rack=page.locator('.trip-slots');
  const bays=rack.locator(':scope > .trip-slot');
  const load=rack.locator('button[data-slot-load]');
  const openPickups=rack.locator('[data-do="open-pickups"]');
  async function checkBays(expected) {
    const actual=await bays.evaluateAll(slots=>slots.map(el=>{
      const box=el.querySelector(':scope > .trip-crate');
      return {slot:el.dataset.slot,parcel:el.dataset.loadedParcel??null,box:box?.checkVisibility()?box.textContent:null,visible:el.checkVisibility()};
    }));
    assert.deepEqual(actual,expected.map((parcel,i)=>({slot:String(i),parcel,box:parcel,visible:true})));
  }
  async function openResults(expectedPay,keyboard=false) {
    await results.waitFor();
    assert.equal(await page.locator('.receipt').count(),0,'The receipt opens only when the player asks for results');
    assert.match(await banner.innerText(),new RegExp('\\$'+expectedPay+'\\b'));
    if(keyboard){await results.focus();await results.press('Enter');}
    else await results.click();
    await page.locator('.receipt').waitFor();
    assert.match(await page.locator('.receipt h2').innerText(),new RegExp('^\\$'+expectedPay+'\\b'));
  }
  function choice(action) {
    const [kind,...items]=action;
    const options=page.locator('button.trip-action.is-'+(kind==='wait-green'?'wait':kind));
    if(kind==='move')return options.getByText('Drive to '+items[0],{exact:true});
    if(kind==='pick')return page.locator('button[data-pickup='+JSON.stringify(items[0])+']');
    return items.length ? options.filter({hasText:items.join(' + ')}).first() : options;
  }
  async function showDecision(action) {
    if(action[0]==='pick' && await openPickups.isVisible()) await openPickups.click();
  }
  async function drive(board,state,actions) {
    for(const action of actions){
      const {state:next}=resolveTurn(board,state,action);
      await showDecision(action);
      await choice(action).click();
      if(action[0]==='finish') await page.locator('[data-do="confirm-finish"]').click();
      if(next.terminal) {
        if(await page.evaluate(()=>matchMedia('(prefers-reduced-motion: reduce)').matches)){
          assert.equal(await banner.getAttribute('data-phase'),'arrived','Reduced motion goes straight to the parked arrival');
          assert.equal(await page.locator('.world-courier animateMotion').count(),0);
        }
        await results.waitFor();
        await checkTank(page,board.H-next.t,board.H);
        await openResults(score(board,next));
      } else {
        await page.waitForFunction(left=>Number(document.querySelector('[data-fuel-left]')?.dataset.fuelLeft)===left,board.H-next.t);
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
  assert.match(await page.locator('.dispatch-job-copy').innerText(),/choose Drive to Market/i);
  assert.match(await page.locator('#ranked-title').locator('..').innerText(),/starting uses your one ranked attempt/i);
  for (const name of ['Privacy policy','Terms of play']) {
    await page.getByRole('link',{name,exact:true}).click();
    await page.getByRole('heading',{name,exact:true}).waitFor();
    await page.reload();
    await page.getByText(/Message the mods/).waitFor();
    await page.getByRole('link',{name:'Back to daily shift'}).click();
    await page.getByRole('button',{name:'Start ranked shift'}).waitFor();
  }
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
  const seeRoadsOnMap='[data-do="see-roads-on-map"]', backToRoads='[data-do="back-to-roads"]';
  await checkTank(page,tutorial.H,tutorial.H);
  await checkBays(['A',null]);
  assert.equal(await load.count(),0,'A free bay cannot load a parcel when none is offered');
  assert.equal(await page.locator('button.is-wait').count(),0,'There is no reason to wait at Depot');
  for(const width of [280,320,390,650,651,768,1230]){
    await page.setViewportSize({width,height:844});
    await noOverflow();
    assert.equal(await city.count(),1);
    assert.equal(await page.locator(seeRoadsOnMap).isVisible(),width<=650,'Map shortcut at '+width+'px');
    assert.equal(await page.locator(backToRoads).isVisible(),width<=650,'Road-list shortcut at '+width+'px');
    {
      const bounds=await marketCard.boundingBox();
      const shelf=await rack.boundingBox(), controls=await page.locator('.trip-controls').boundingBox();
      assert.ok(shelf.x>=controls.x && shelf.x+shelf.width<=controls.x+controls.width+1 &&
        shelf.y>=controls.y && shelf.y+shelf.height<=bounds.y+1,
        'The van and the first driving decision share a stop panel at '+width+'px');
      assert.ok((await bays.nth(0).boundingBox()).x<(await bays.nth(1).boundingBox()).x,'Both bays retain their left-to-right positions');
      assert.ok(bounds && bounds.y>=0 && bounds.y+bounds.height<=844,'Named destination is on screen at '+width+'px');
      assert.ok(bounds.height>=44 && bounds.width>=44,'Turn choices fit a fingertip');
      if(width<=390)assert.ok(bounds.y+bounds.height<=(await city.boundingBox()).y,'Mobile turn choices appear before the map');
    }
    if(width===390 || width===1230)await shot(width===390?'depot-phone':'depot-desktop');
  }
  assert.match(await marketCard.innerText(),/5 gal/i);
  assert.match(await marketCard.innerText(),/Optional pickup · B for Library/i);
  const cargo=await page.locator('.trip-slots').innerText();
  const fuelLeft=page.locator('[data-fuel-left]');
  const guide=page.getByRole('region',{name:'Route preview'});
  const parcelA=page.locator('button[data-parcel="A"][data-kind="drop"]');
  assert.match(await parcelA.innerText(),/preview route/i,'The visible control names the free preview before it is pressed');
  assert.match(await bays.first().innerText(),/Exchange/);
  assert.match(await bays.first().innerText(),/\$100\b/);
  const heldAddress=bays.first().locator('[data-do="locate-stop"][data-linked-stop="Exchange"]');
  await heldAddress.hover();
  await checkLinkedStop(page,'Exchange');
  await locateAndReturn(page,heldAddress,'Exchange',false);
  assert.equal(await guide.count(),0,'Locating an address does not request a delivery route');
  assert.equal(await page.locator('[data-score]').getAttribute('data-score'),'0');
  await parcelA.focus();
  await parcelA.press('Enter');
  assert.match(await guide.innerText(),/Depot.*Market.*Exchange/s);
  assert.match(await guide.innerText(),/15 gal.*27 gal left/is);
  assert.match(await marketCard.innerText(),/On your route to Exchange/);
  assert.equal(await city.locator('[data-road-from].is-guided').count(),2);
  assert.equal(await city.locator('.world-stop.is-guide-target .world-sign text').first().textContent(),'Exchange');
  await checkDriven([]);
  assert.equal(await fuelLeft.getAttribute('data-fuel-left'),String(tutorial.H));
  await guide.getByRole('button',{name:'Close'}).press('Enter');
  assert.ok(await parcelA.evaluate(el=>el===document.activeElement),'Closing the preview restores keyboard focus to the parcel');
  assert.equal(await city.locator('.world-guideline').count(),0);
  const toll=await center(city.locator('.world-road.is-open .world-tag > rect').first());
  assert.ok(await page.evaluate(([x,y])=>Boolean(document.elementFromPoint(x,y)?.closest('.world-tag')),toll));
  await page.mouse.click(...toll);
  assert.equal(await fuelLeft.getAttribute('data-fuel-left'),String(tutorial.H),'Touching a road cost uses no fuel');
  assert.equal(await city.locator('.world-road[data-map-action], .world-road [data-map-action]').count(),0);
  assert.equal(await city.getByRole('button',{name:/^On map, drive to Library\b/i}).count(),0,'A distant stop cannot spend a turn');

  await page.touchscreen.tap(...await center(city.locator('.world-courier')));
  assert.equal(await fuelLeft.getAttribute('data-fuel-left'),String(tutorial.H),'Tapping the parked van at Depot uses no fuel');
  assert.equal(await page.locator('.trip-slots').innerText(),cargo);
  await checkDriven([]);
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.setViewportSize(portrait);
  const market=city.getByRole('button',{name:/Market.*5 gal/i});
  await market.scrollIntoViewIfNeeded();
  await market.focus();
  assert.equal(await page.locator('.is-move.is-preview').count(),1);
  await checkLinkedStop(page,'Market');
  assert.ok(await marketCard.evaluate(el=>el.classList.contains('is-stop-linked')),'The focused map sign points back to the matching drive');
  const depotFrame=await framing(page,'Depot');
  await market.press('Enter');
  const motion=page.locator('.world-board:visible .world-courier animateMotion');
  await motion.waitFor({state:'attached'});
  checkFraming(depotFrame,await framing(page,'Depot'));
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
  await page.locator('.trip-controls.is-driving').waitFor({state:'hidden'});
  assert.ok(await page.locator('[data-station-heading]').evaluate(el=>el===document.activeElement),
    'Keyboard arrival announces the new stop without preselecting an action that costs fuel');
  const firstMove=resolveTurn(tutorial,initialState(tutorial),short[0]).state;
  await page.setViewportSize({width:1230,height:850});
  await checkDriven([['Depot','Market']]);
  const marketExit=places.getByRole('button',{name:/^Drive to Exchange/});
  assert.ok(await marketExit.isVisible(),'The next trip is immediately available even with parcel B waiting');
  assert.ok(await city.getByRole('button',{name:/^On map, drive to Exchange\b/i}).isVisible(),'The map offers the same legal trip as the named button');
  const cargoStop=page.locator('.trip-controls.is-cargo-stop');
  await checkBays(['A',null]);
  assert.equal(await city.locator('.world-stop.is-here .world-badge.is-pickup').count(),1);
  assert.equal(await bays.nth(1).locator('button[data-slot-load][data-pickup="B"]').count(),1);
  assert.equal(await choice(short[1]).count(),1,'The plus in the bay is the single loading control for B');
  const offer=await bays.nth(1).innerText();
  assert.match(await load.innerText(),/\+/,'The available bay visibly shows a plus');
  assert.match(offer,/Library/);
  assert.match(offer,/load B/i);
  assert.match(offer,/\$100.*on delivery|on delivery.*\$100/is);
  assert.match(offer,/1 gal/i);
  assert.match(await cargoStop.innerText(),/B [^\n]*(?:stay|remain)|leave [^\n]*B/i,'The stop explains what happens to the waiting box upon departure');
  assert.match(await marketExit.innerText(),/A.*\$100|\$100.*A/is);
  await load.hover();
  await checkLinkedStop(page,'Library');
  assert.equal(await city.locator('.world-stop.is-stop-linked[data-map-action]').count(),0,'Knowing the address does not unlock a direct road to Library');
  await shot('load-b-highlights-library');
  const mapZoom=page.locator('.trip-board [data-do="zoom"]');
  await mapZoom.click();
  const librarySign=city.locator('.world-stop[data-map-stop="Library"] .world-sign-back');
  const fitsMap=()=>librarySign.evaluate(el=>{
    const r=el.getBoundingClientRect(), map=el.closest('.map-scroller').getBoundingClientRect();
    return r.left>=map.left && r.right<=map.right;
  });
  assert.equal(await fitsMap(),false,'The far address starts outside the zoomed desktop map');
  const pageTop=await page.evaluate(()=>window.scrollY);
  await load.hover();
  assert.ok(await fitsMap(),'Hover brings the destination into the zoomed map');
  assert.equal(await page.evaluate(()=>window.scrollY),pageTop,'Hover pans the map while keeping the controls in place');
  await mapZoom.click();
  await page.mouse.move(...await center(city.locator('.world-stop[data-map-stop="Exchange"] .world-sign-back')));
  assert.ok(await marketExit.evaluate(el=>el.classList.contains('is-stop-linked')),'Pointing at an address connects it to the next eligible drive');
  assert.ok(await bays.first().locator('.is-stop-linked[data-linked-stop="Exchange"]').count()>0,'The same map stop identifies the carried parcel delivered there');
  await page.locator('h1').hover();
  await shot('market-choice-desktop');
  const estimates=cargoStop.locator('.trip-single-estimate');
  await estimates.locator('summary').click();
  assert.match(await estimates.innerText(),/Library.*25 gal/is,'The full route estimate includes loading B and delivering both parcels');
  await checkTank(page,tutorial.H-firstMove.t,tutorial.H);
  assert.equal(await page.locator('[data-score]').getAttribute('data-score'),'0');
  await estimates.locator('summary').click();
  await page.touchscreen.tap(...await center(city.locator('.world-road.is-open .world-tag > rect').first()));
  assert.equal(await fuelLeft.getAttribute('data-fuel-left'),String(tutorial.H-firstMove.t));
  await checkBays(['A',null]);
  assert.ok(await marketExit.isVisible(),'Looking at a road cost neither loads cargo nor drives');
  await page.setViewportSize(portrait);
  const loadBounds=await load.boundingBox();
  const mapBounds=await page.locator('.world-board:visible').boundingBox();
  assert.ok(loadBounds.y+loadBounds.height<=mapBounds.y,'Cargo at the current stop is available above the mobile map');
  assert.ok(loadBounds.height>=44 && loadBounds.width>=44,'Picking up a parcel has a full-size touch target');
  await noOverflow();
  await page.evaluate(()=>scrollTo(0,0));
  for(const option of [load,marketExit]){
    const offered=await option.boundingBox();
    assert.ok(offered.y>=0 && offered.y+offered.height<=portrait.height,'The phone shows both loading and driving without a detour');
  }
  await shot('mobile-pickup');
  const phoneLocator=bays.nth(1).locator('button[data-do="locate-stop"][data-linked-stop="Library"]');
  await locateAndReturn(page,phoneLocator,'Library',true,'locate-library-phone');
  await checkBays(['A',null]);
  await page.emulateMedia({reducedMotion:'reduce'});
  assert.equal(await city.getByRole('button',{name:/^On map, drive to Depot\b/i}).count(),0,'A one-way trip does not unlock the reverse trip');
  assert.ok(await places.isVisible());
  assert.equal(await fuelLeft.getAttribute('data-fuel-left'),String(tutorial.H-firstMove.t));
  await checkBays(['A',null]);
  await page.reload();
  await marketExit.waitFor();
  assert.ok(await load.isVisible(),'Reload restores the free bay and onward route together');
  const firstPickup=resolveTurn(tutorial,firstMove,short[1]).state;
  await load.click();
  assert.equal(await fuelLeft.getAttribute('data-fuel-left'),String(tutorial.H-firstPickup.t),'A single plus loads the only offer for one gallon');
  assert.equal(await page.locator('[data-score]').getAttribute('data-score'),'0','Loading earns nothing until delivery');
  await checkBays(['A','B']);
  assert.equal(await city.locator('.world-stop.is-here .world-badge.is-pickup').count(),0,'The box marker disappears from Market once B is aboard');
  assert.equal(await load.count(),0,'A full van offers no loading control');
  assert.ok(!(await page.locator('[data-location-note]').isVisible()),'A committed move clears the previous parcel lookup');
  assert.equal(await page.locator('.trip-slots button[data-parcel="B"][data-kind="drop"]').count(),1,'Loading B puts its Library ticket in the van');
  assert.equal(await chooseRoads.isVisible(),false,'Loading the final available parcel returns directly to the roads');
  assert.ok(await marketExit.isVisible());
  await checkDriven([['Depot','Market']]);
  assert.equal(await page.locator('.world-effect').count(),0);
  // At this width the junction keeps its screen position between the two taps.
  await page.setViewportSize({width:1230,height:850});
  await page.emulateMedia({reducedMotion:'no-preference'});
  const exchange=city.getByRole('button',{name:/Exchange.*10 gal.*\$100/i});
  const junction=await center(exchange.locator('.world-junction'));
  const marketFrame=await framing(page,'Market');
  await page.touchscreen.tap(...junction);
  const intermediate=await motion.evaluate(animation=>{
    const moving=animation.parentElement.getCTM();
    const stop=animation.ownerSVGElement.querySelector('.world-stop.is-here').getCTM();
    const panel=document.querySelector('.trip-controls');
    return {
      travelling:Math.hypot(moving.e-stop.e,moving.f-stop.f)>0.5 && panel.classList.contains('is-driving'),
      cargo:[...panel.querySelectorAll('.trip-slot')].map(slot=>slot.dataset.loadedParcel),
      earnings:panel.querySelector('[data-score]')?.dataset.score,
      linkedStops:animation.ownerSVGElement.querySelectorAll('.world-stop.is-stop-linked').length,
      premature:/Delivered A|A delivered/i.test(panel.innerText) || /Delivered A|A delivered/i.test(document.querySelector('#announcement').textContent),
      committing:panel.querySelectorAll('button[data-action]:enabled').length +
        animation.ownerSVGElement.querySelectorAll('[data-map-action]:not([aria-disabled="true"])').length
    };
  });
  assert.deepEqual(intermediate,{travelling:true,cargo:['A','B'],earnings:'0',linkedStops:0,premature:false,committing:0},
    'Exchange keeps A and its unpaid balance in view and prevents new turns until the van parks');
  checkFraming(marketFrame,await framing(page,'Market'));
  await page.touchscreen.tap(...junction);
  await page.locator('.trip-controls.is-driving').waitFor({state:'hidden'});
  await page.emulateMedia({reducedMotion:'reduce'});
  assert.equal(await page.locator('.trip-stop h2').innerText(),'Exchange');
  const atExchange=resolveTurn(tutorial,firstPickup,short[2]).state;
  assert.equal(await fuelLeft.getAttribute('data-fuel-left'),String(tutorial.H-atExchange.t),'Second tap on arrival uses no extra fuel');
  await places.getByRole('button',{name:/^Drive to Library/}).waitFor();
  assert.ok(await city.getByRole('button',{name:/^On map, drive to Library\b/i}).isVisible(),'A loaded parcel’s onward road is selectable as soon as A is delivered');
  await checkBays([null,'B']);
  await checkTank(page,tutorial.H-atExchange.t,tutorial.H);
  assert.equal(await page.locator('[data-score]').getAttribute('data-score'),'100','Delivering A pays the courier and consumes unloading fuel');
  assert.equal(await openPickups.count(),0,'Matching cargo goes directly in a free bay without asking the player to compare letters');
  const exchangeLoad=bays.first().locator('button[data-slot-load][data-pickup="C"]');
  assert.ok(await exchangeLoad.isVisible());
  assert.equal(await page.locator('button[data-pickup]').count(),1,'Two identical parcels offer a single loading decision');
  assert.match(await exchangeLoad.innerText(),/Harbor/i);
  assert.match(await exchangeLoad.innerText(),/1 gal/i);
  assert.match(await bays.first().innerText(),/\b2\b/,'The player can see that two parcels are available');
  assert.match(await cargoStop.innerText(),/A.*100|100.*A/is,'The handover on arrival is visible alongside new cargo');
  await shot('exchange-cargo-desktop');
  await page.setViewportSize(portrait);
  await page.evaluate(()=>scrollTo(0,0));
  await shot('exchange-paid-phone');
  await page.setViewportSize({width:1230,height:850});
  await page.emulateMedia({reducedMotion:'no-preference'});
  const previousAnimations=await page.evaluateHandle(()=>new Set(document.getAnimations()));
  const deliveryDetails=estimates.locator(':scope > summary');
  await deliveryDetails.press('Enter');
  const feedbackReplayed=await page.evaluate(previous=>document.getAnimations().some(animation=>
    !previous.has(animation) && animation.effect?.target?.closest('.trip-notification, .trip-gain, .trip-box-departure, .world-effect.is-payout')
  ),previousAnimations);
  await previousAnimations.dispose();
  assert.equal(feedbackReplayed,false,'Inspecting the next offers does not replay the preceding delivery or payment');
  await page.emulateMedia({reducedMotion:'reduce'});
  assert.ok(await places.isVisible(),'Checking the terms of a single available job keeps road choices within reach');
  const alternate=estimates.locator('details.trip-offer-alternative');
  assert.ok(await alternate.isVisible());
  assert.equal(await alternate.getAttribute('open'),null);
  for(const [address,fuel,fee] of [['Harbor',23,100],['Shelter',21,40]]){
    if(address==='Shelter')await alternate.locator('summary').press('Enter');
    const preview=page.getByRole('button',{name:'Preview route to '+address,exact:true});
    const terms=await estimates.locator('.trip-offer-address').filter({has:preview}).innerText();
    assert.ok(terms.includes(fuel+' gal') && terms.includes('$'+fee),'The estimate shows the cost for this entire delivery and its payment');
    await preview.press('Enter');
    const sign=city.locator('.world-stop.is-guide-target');
    assert.match(await sign.locator('title').textContent(),new RegExp(address+'.*(?:delivery|recovery).*C, D','i'));
    assert.equal(await sign.locator('.world-parcel-ids').textContent(),'C·D','A shared route identifies both boxes on the map');
    assert.equal(await city.locator('[data-map-action]').count(),0,'Highlighted parcel routes are free to inspect');
    await checkTank(page,tutorial.H-atExchange.t,tutorial.H);
    await checkBays([null,'B']);
  }
  await shot('exchange-delivery-details');
  await deliveryDetails.press('Enter');
  await city.getByRole('button',{name:/^On map, drive to Library\b/i}).waitFor();
  assert.equal(await city.locator('.is-guide-target').count(),0,'Closing a job’s details clears its route and restores the playable map');
  await page.reload();
  await exchangeLoad.waitFor();
  await checkBays([null,'B']);
  assert.ok(await places.isVisible(),'The free bay and onward roads are restored together');
  assert.equal(await fuelLeft.getAttribute('data-fuel-left'),String(tutorial.H-atExchange.t));
  assert.equal(await places.locator('button.is-move').count(),2);
  const libraryCard=places.getByRole('button',{name:/^Drive to Library/});
  assert.match(await libraryCard.innerText(),/14 gal.*13(?: gal)? (?:to )?drive.*1(?: gal)? (?:to )?unload/is);
  assert.match(await libraryCard.innerText(),/100/);
  assert.match(await libraryCard.innerText(),/last stop|shift ends|end of shift/i);
  assert.match(await places.getByRole('button',{name:/^Drive to Bridge\b/}).innerText(),/8 gal/i);
  assert.equal(await parcelA.count(),0,'A automatically leaves the van at Exchange');
  assert.equal(await page.locator('[data-score]').getAttribute('data-score'),'100');
  assert.equal(await page.locator('button.is-drop').count(),0);
  assert.equal(await cargoStop.getByRole('link',{name:'Open daily dispatch'}).count(),0,'The first payout keeps attention on the next delivery');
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
        const slots=document.querySelectorAll('.trip-finish-stage .trip-slots > .trip-slot');
        if(slots.length!==2 || slots[1].dataset.loadedParcel!=='B' || !slots[1].checkVisibility() ||
          slots[0].dataset.loadedParcel || document.querySelector('[data-slot-load]')){
          throw Error('Final drive must keep B in its visible right bay until the van parks');
        }
        trace.premature ||= document.querySelector('.trip-finish-banner')?.dataset.phase!=='driving' ||
          Boolean(document.querySelector('.trip-finish-banner [role="meter"]')) || /shift complete/i.test(document.querySelector('#announcement').textContent);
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
  await checkBays([null,null]);
  assert.equal(await load.count(),0,'The completed rack has no pickup controls');
  await shot('final-arrival-mobile');
  await page.reload();
  await results.waitFor();
  await checkBays([null,null]);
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
  assert.equal(await fuelLeft.getAttribute('data-fuel-left'),String(tutorial.H-5));
  const arrivalButton=await load.boundingBox();
  assert.ok(arrivalButton.y>=0 && arrivalButton.y+arrivalButton.height<=portrait.height,
    'Touch arrival from a map below the fold brings its cargo decision onto the phone screen');
  const fork=await drive(tutorial,firstMove,[['pick','B'],['move','Exchange'],['pick','C']]);
  for(const [road,lost,address] of [['Bridge','B','Library'],['Library','C','Harbor']]){
    const card=places.getByRole('button',{name:new RegExp('^Drive to '+road)});
    const sign=city.locator('.world-stop[data-map-stop="'+road+'"]');
    const loss=new RegExp(lost+' for '+address+'.*\\$0');
    assert.match(await card.locator('.trip-cargo-risk').innerText(),loss);
    assert.match(await sign.getAttribute('aria-label'),loss);
    assert.match(await sign.locator('.world-place-cost').textContent(),new RegExp(lost+' \\$0'));
  }
  await shot('fork-with-two-parcels');
  const atBridge=await drive(tutorial,fork,[['move','Bridge']]);
  const bAddress=page.locator('button[data-parcel="B"][data-kind="drop"]');
  const missedBox=bays.filter({has:bAddress});
  assert.match(await missedBox.innerText(),/out of reach/i);
  assert.doesNotMatch(await missedBox.innerText(),/\$100 on delivery/i);
  await bAddress.click();
  assert.match(await guide.innerText(),/one-way streets from Bridge do not lead to Library/);
  assert.equal(await city.locator('[data-road-from].is-guided').count(),0);
  const unreachable=bays.filter({has:bAddress}).getByRole('button',{name:'Show Library on map'});
  await locateAndReturn(page,unreachable,'Library',true);
  assert.match(await guide.innerText(),/one-way streets from Bridge do not lead to Library/);
  assert.equal(await fuelLeft.getAttribute('data-fuel-left'),String(tutorial.H-atBridge.t));
  await page.locator('button[data-parcel="C"][data-kind="recovery"]').click();
  assert.match(await guide.innerText(),/Bridge.*Shelter/s);
  assert.equal(await city.locator('[data-road-from="Bridge"][data-road-to="Shelter"].is-guided').count(),1);
  await drive(tutorial,atBridge,[['move','Shelter']]);
  assert.match(await page.locator('.receipt h2').innerText(),/^\$140\b/);
  assert.equal(await page.locator('.trip-stub-total span').innerText(),'2 deliveries');
  assert.match(await page.locator('.trip-unpaid').innerText(),/B for Library.*\$0/);
  const recovered=page.locator('.trip-stub li').filter({hasText:'Shelter'});
  assert.match(await recovered.innerText(),/C.*Shelter.*alternate.*\+\$40/is);
  await page.locator('#parcel-manifest > summary').click();
  const manifest=page.locator('#parcel-manifest li');
  const paidRow=manifest.filter({has:page.getByText('C',{exact:true})});
  assert.equal(await paidRow.locator('strong').innerText(),'$40 earned');
  assert.equal(await paidRow.getAttribute('data-linked-stop'),'Shelter');
  assert.match(await paidRow.innerText(),/Exchange → Shelter/);
  assert.equal(await manifest.filter({has:page.getByText('B',{exact:true})}).locator('strong').innerText(),'$0');
  await page.locator('#parcel-manifest > summary').click();

  // Loading both parcels at Exchange is a different route from leaving early.
  await page.getByRole('button',{name:'Replay tutorial'}).click();
  const skipMarket=await drive(tutorial,initialState(tutorial),[['move','Market']]);
  const departWithoutB=city.getByRole('button',{name:/^On map, drive to Exchange\b/i});
  const leavingCargo=await departWithoutB.evaluate(sign=>
    (sign.getAttribute('aria-describedby')??'').split(/\s+/).map(id=>document.getElementById(id)?.textContent??'').join(' ')
  );
  assert.match(leavingCargo,/B.*(?:stay|remain)|leave.*B/i,
    'A drive from the map communicates which waiting parcel it leaves');
  await departWithoutB.press('Space');
  const emptyAtExchange=resolveTurn(tutorial,skipMarket,['move','Exchange']).state;
  await page.locator('[data-score="100"]').waitFor();
  await checkTank(page,tutorial.H-emptyAtExchange.t,tutorial.H);
  await checkBays([null,null]);
  assert.equal(await bays.nth(0).locator('[data-slot-load]').count(),1);
  assert.equal(await bays.nth(1).locator('[data-slot-load]').count(),0);
  const beforeLoad=tutorial.H-emptyAtExchange.t;
  await bays.nth(0).locator('button[data-slot-load][data-pickup="C"]').press('Enter');
  await checkTank(page,beforeLoad-1,tutorial.H);
  await checkBays(['C',null]);
  assert.ok(await places.getByRole('button',{name:/Drive to Bridge/}).isVisible(),'A driver can leave with one box or load the second identical parcel');
  assert.ok(await city.getByRole('button',{name:/^On map, drive to Bridge\b/i}).isVisible());
  await bays.nth(1).locator('button[data-slot-load][data-pickup="D"]').tap();
  await checkTank(page,beforeLoad-2,tutorial.H);
  await checkBays(['C','D']);
  assert.equal(await load.count(),0);
  await page.reload();
  await places.waitFor();
  await checkBays(['C','D']);
  assert.ok(await places.isVisible(),'With both parcels loaded the route is ready immediately');
  const withC=resolveTurn(tutorial,emptyAtExchange,['pick','C']).state;
  const withBoth=resolveTurn(tutorial,withC,['pick','D']).state;
  // Before equivalent offers shared a button, a courier could choose D first.
  // Resume that saved route, including the original box letter and free bay.
  const olderRun=await context.newPage();
  try {
    await olderRun.goto(origin+'/#tutorial');
    await olderRun.evaluate(()=>sessionStorage.setItem('crosstown/shift/v1/tutorial',
      JSON.stringify([['move','Market'],['move','Exchange'],['drop','A'],['pick','D']])));
    await olderRun.reload();
    await olderRun.locator('.trip-slot[data-slot="0"][data-loaded-parcel="D"]').waitFor();
    await checkTank(olderRun,beforeLoad-1,tutorial.H);
    await olderRun.locator('.trip-slot[data-slot="1"] [data-pickup="C"]').press('Enter');
    await olderRun.locator('.trip-slot[data-slot="1"][data-loaded-parcel="C"]').waitFor();
    await checkTank(olderRun,beforeLoad-2,tutorial.H);
  } finally {await olderRun.close();}
  await drive(tutorial,withBoth,[['move','Bridge'],['move','Harbor']]);
  assert.match(await page.locator('.receipt h2').innerText(),/^\$300\b/);
  assert.match(await page.locator('.trip-stub-meta').innerText(),/3 \/ 42 gal left\b/,'The shared handover spends one gallon for both boxes');

  // Bridge still has two open roads. Leaving Exchange empty, or with only a
  // Library parcel, ends the shift for a different reason in each case.
  for (const {pickups,reason,fuelLeftAtEnd,viewport} of [
    {pickups:[],reason:[/van is empty|empty van/i,/pick[ -]?up/i],fuelLeftAtEnd:19,viewport:{width:1052,height:494}},
    {pickups:[['pick','B']],reason:[/Library/,/one-way|reach/i],fuelLeftAtEnd:18,viewport:portrait},
  ]) {
    await page.setViewportSize(viewport);
    await page.getByRole('button',{name:'Replay tutorial'}).click();
    await drive(tutorial,initialState(tutorial),[['move','Market'],...pickups,['move','Exchange']]);
    const bridge=places.getByRole('button',{name:/Drive to Bridge/});
    const preview=await bridge.innerText();
    assert.match(preview,/shift ends|ends (?:your|the) shift/i);
    for (const clue of reason) assert.match(preview,clue);
    await bridge.click();
    await results.waitFor();
    await checkBays(pickups.length?[null,'B']:[null,null]);
    assert.match(await city.locator('.world-stop.is-here .world-place-cost').textContent(),/route ended/i);
    const arrived=await banner.innerText();
    for (const clue of reason) assert.match(arrived,clue);
    await noOverflow();
    await shot(pickups.length?'bridge-library-parcel':'bridge-empty-van');
    await page.reload();
    await openResults(100);
    const receiptReason=await page.locator('.trip-result-reason').innerText();
    for (const clue of reason) assert.match(receiptReason,clue);
    assert.match(await page.locator('.trip-stub-meta').innerText(),new RegExp(fuelLeftAtEnd+' / 42 gal left','i'));
  }
  await page.locator('.receipt a[href="#daily"]').click();
  assert.equal((await (await context.request.get(origin+'/api/today')).json()).attempt,null);
  await page.setViewportSize(portrait);
  await page.locator('[data-do="start"]').waitFor(); await shot('dispatch-mobile'); await noOverflow();
  await page.locator('[data-do="start"]').click();
  await page.getByRole('heading',{name:'Ranked shift',exact:true}).waitFor();
  const pack=getPrepared(day).primary, witness=season.days[day].primary;
  const board=pack.board;
  const goal=await page.locator('.trip-lesson').innerText();
  assert.match(goal,/earn as much as you can with one tank/i);
  assert.ok(goal.includes(board.parcels[0].drop) && goal.includes('1 gal left'),'The opening names the starting parcel’s real address and unloading reserve');
  let release;
  const hold=new Promise(resolve=>{release=resolve});
  const isRankedAction=request=>request.url().endsWith('/action') && request.method()==='POST';
  const filter='**/api/days/*/action';
  await page.route(filter,async route=>{await hold;await route.continue()},{times:1});
  const pending=page.waitForRequest(isRankedAction);
  const route=decisions(board,witness.route);
  await showDecision(route[0]);
  await choice(route[0]).click();
  await pending;
  try {
    await page.locator('.shift-sync:visible').waitFor();
    assert.equal(await page.locator('[data-fuel-left]').getAttribute('data-fuel-left'),String(board.H));
    assert.equal(await page.locator('.world-courier animateMotion').count(),0);
    assert.equal(await page.locator('.trip-stop h2').innerText(),board.start);
    await checkDriven([]);
  } finally {release();}
  let state=resolveTurn(board,initialState(board),route[0]).state;
  await page.waitForFunction(left=>document.querySelector('[data-fuel-left]')?.dataset.fuelLeft===String(left),board.H-state.t);
  await shot('ranked-mobile'); await noOverflow();
  await page.reload();
  await page.getByRole('heading',{name:'Ranked shift',exact:true}).waitFor();
  assert.equal(await page.locator('[data-fuel-left]').getAttribute('data-fuel-left'),String(board.H-state.t));
  const firstLeg=witness.route[0][0]==='move'?[[board.start,state.node]]:[];
  await checkDriven(firstLeg);
  const rankedRequests=[];
  const recordRankedAction=request=>{if(isRankedAction(request))rankedRequests.push(request)};
  page.on('request',recordRankedAction);
  await choice(['finish']).click();
  const finishPrompt=page.getByRole('group',{name:'Confirm finish'});
  assert.match(await finishPrompt.innerText(),/\$0.*A would go unpaid.*only ranked result/is);
  await finishPrompt.getByRole('button',{name:'Keep driving'}).click();
  assert.equal(await finishPrompt.count(),0);
  await choice(['finish']).click();
  await page.keyboard.press('Escape');
  assert.equal(await finishPrompt.count(),0);
  assert.equal(await page.locator('.trip-stop h2').innerText(),state.node);
  const rankedGuide=rack.locator('button[data-do="guide"]').first();
  await rankedGuide.click();
  await guide.getByRole('button',{name:'Close'}).click();
  page.off('request',recordRankedAction);
  assert.equal(rankedRequests.length,0,'Cancelling an early finish and inspecting cargo never submit a ranked turn');
  assert.equal(await fuelLeft.getAttribute('data-fuel-left'),String(board.H-state.t));
  const confirmedBays=await bays.evaluateAll(slots=>slots.map(el=>el.dataset.loadedParcel??null));
  let rejectPickup;
  const holdPickup=new Promise(resolve=>{rejectPickup=resolve});
  await page.route(filter,async route=>{
    await holdPickup;
    await route.fulfill({status:503,json:{error:'Dispatch temporarily unavailable.'}});
  },{times:1});
  await showDecision(route[1]);
  const loading=page.waitForRequest(isRankedAction);
  await choice(route[1]).click();
  await loading;
  try {
    await page.locator('.shift-sync:visible').waitFor();
    await checkBays(confirmedBays);
  } finally {rejectPickup();}
  await page.getByRole('alert').getByText(/confirmed position is shown/).waitFor();
  assert.equal(await page.locator('[data-fuel-left]').getAttribute('data-fuel-left'),String(board.H-state.t));
  assert.equal(await page.locator('.trip-stop h2').innerText(),state.node);
  await checkBays(confirmedBays);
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
  await page.locator('.receipt a[href="#fuel/'+day+'"]').click();
  await page.getByRole('heading',{name:'Fuel & deliveries',exact:true}).waitFor();
  assert.ok(Number(await fuelLeft.getAttribute('data-fuel-left'))<board.H,'An archived single-tank map can also be played with fuel stops');
  assert.ok(await city.locator('.world-stop[data-map-stop="'+board.parcels[0].drop+'"] .world-badge.is-fuel').isVisible());
  assert.deepEqual((await (await context.request.get(origin+'/api/days/'+day+'/standings')).json()).mine,standings.mine);

  clock=Date.parse(tomorrow+'T00:00:01Z');
  await page.getByRole('navigation').getByRole('link',{name:'Archive'}).click();
  await page.locator('a[href="#archive/'+day+'"]').click();
  await page.getByRole('link',{name:'Final standings'}).click();
  await page.getByRole('link',{name:'View city and remixes'}).click();
  await page.getByText(/make a paid delivery and finish the shift to publish/i).waitFor();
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
  await page.getByText('Place 1 · $'+official).waitFor();
  await shot('standings-mobile'); await noOverflow();

  async function openNewDay(p){
    await p.goto(origin+'/#daily');
    await p.locator('[data-do="start"]').click();
    await p.getByRole('heading',{name:'Ranked shift',exact:true}).waitFor();
  }
  // This prepared board offers two different jobs at Market while A is still aboard.
  clock=Date.parse('2026-11-25T12:00:00Z');
  await publishSingleTankFixture();
  for (const viewport of [{width:1256,height:1067},portrait]) {
    const mobile=viewport.width===portrait.width;
    const courier=await browser.newContext({viewport,hasTouch:mobile,reducedMotion:'reduce'});
    try {
      const marketPage=await courier.newPage();
      marketPage.setDefaultTimeout(8000);
      marketPage.on('pageerror',err=>errors.push(err.message));
      await openNewDay(marketPage);
      const roadTo=destination=>marketPage.locator('.trip-controls').getByRole('button',{name:new RegExp('^Drive to '+destination)});
      await roadTo('Market').click();
      await marketPage.locator('[data-fuel-left="41"]').waitFor();
      await checkTank(marketPage,41,48);
      const apiAttempt=async()=>(await (await courier.request.get(origin+'/api/today')).json()).attempt;
      const confirmed=await apiAttempt();
      assert.deepEqual(confirmed,{sequence:1,points:0,terminal:false});
      const mutations=[];
      marketPage.on('request',req=>{
        if(req.method()==='POST' && req.url().includes('/api/'))mutations.push(req);
      });
      const slots=marketPage.locator('.trip-slots > .trip-slot');
      const contents=()=>slots.evaluateAll(els=>els.map(el=>el.dataset.loadedParcel??null));
      const plus=slots.locator('[data-do="open-pickups"]'), options=marketPage.locator('.trip-controls [data-pickup-options]');
      const map=marketPage.locator('.world-board:visible');
      const open=async()=>{
        if(mobile)await plus.tap();
        else await plus.press('Enter');
        await options.waitFor();
      };
      await open();
      if(!mobile)assert.ok(await options.locator('[data-pickup-heading]').evaluate(el=>el===document.activeElement));
      assert.equal(await slots.locator('[data-do="close-pickups"]').count(),0,'The chooser has one way back without duplicating it in the free slot');
      assert.deepEqual(await options.locator('button[data-pickup]').evaluateAll(buttons=>buttons.map(b=>b.dataset.pickup)),['B','C'],
        'Two jobs with different addresses and payouts retain their own loading controls');
      const panelBounds=await marketPage.locator('.trip-controls').boundingBox(), mapBounds=await map.boundingBox();
      if(mobile)assert.ok(panelBounds.y+panelBounds.height<=mapBounds.y,'Compare all offers before the map on a phone');
      else assert.ok(mapBounds.x+mapBounds.width<=panelBounds.x,'Keep the map beside the open offers on desktop');
      await noOverflow(marketPage);
      await shot('market-compare-'+(mobile?'phone':'desktop'),marketPage);
      const zoomMap=marketPage.locator('.trip-board [data-do="zoom"]');
      if(mobile){
        await zoomMap.tap();
        assert.ok(await map.evaluate(el=>el.parentElement.scrollWidth>el.parentElement.clientWidth),'An enlarged map requires horizontal panning on the phone');
      }
      const journeys=[
        {id:'B',kind:'drop',path:['Market','Library'],pay:215,fuel:10},
        {id:'C',kind:'drop',path:['Market','Exchange','Bridge','Harbor'],pay:65,fuel:32},
        {id:'C',kind:'recovery',path:['Market','Exchange','Bridge','Shelter'],pay:30,fuel:31},
      ];
      for(const {id,kind,path,pay,fuel} of journeys){
        const selector=`[data-do="offer-route"][data-parcel="${id}"][data-kind="${kind}"]`;
        if(kind==='recovery'){
          const alternative=options.locator('details.trip-offer-alternative').filter({has:marketPage.locator(selector)});
          assert.equal(await alternative.getAttribute('open'),null,'The optional address is folded until it is needed');
          const summary=alternative.locator('summary');
          assert.ok((await summary.innerText()).includes(path.at(-1)),'The alternate address is discoverable before expanding');
          if(mobile)await summary.tap();else await summary.press('Enter');
        }
        const address=options.locator('.trip-offer-address').filter({has:marketPage.locator(selector)});
        const button=address.locator(selector);
        const offerText=await address.innerText();
        assert.ok(offerText.includes(path.at(-1)));
        assert.match(offerText,new RegExp('\\$'+pay+'\\b'));
        assert.match(offerText,new RegExp('\\b'+fuel+' gal\\b','i'));
        assert.match(offerText,/fuel|deliver/i,'The estimate labels the fuel needed for delivery');
        const destination=path.at(-1);
        const locate=address.locator('[data-do="locate-stop"]');
        if(mobile){
          await locateAndReturn(marketPage,locate,destination,true);
          assert.ok(await options.isVisible(),'Returning to the chooser preserves its offers');
        }else{
          await options.locator('button[data-pickup="'+id+'"]').hover();
          await checkLinkedStop(marketPage,id==='B'?'Library':'Harbor');
          await marketPage.keyboard.press('Tab');
          await locate.focus();
          await checkLinkedStop(marketPage,destination);
          await address.getByText('$'+pay,{exact:true}).hover();
          await checkLinkedStop(marketPage,destination);
        }
        if(mobile)await button.tap(); else await button.press('Enter');
        assert.equal(await button.getAttribute('aria-pressed'),'true');
        const itinerary=address.locator('.trip-offer-path');
        const announcement=await itinerary.getAttribute('data-announcement');
        assert.ok(announcement.includes(path.join(', then ')));
        if(id==='C'){
          assert.match(await itinerary.innerText(),/also delivers A at Exchange.*\$55\b/i);
          assert.match(announcement,/also delivers A at Exchange.*\$55\b/i);
        }
        for(let i=1;i<path.length;i++){
          assert.equal(await map.locator(`[data-road-from="${path[i-1]}"][data-road-to="${path[i]}"].is-guided`).count(),1);
        }
        assert.equal(await map.locator('[data-road-from].is-guided').count(),path.length-1);
        assert.equal(await map.locator('.world-stop.is-guide-target .world-sign text').first().textContent(),path.at(-1));
        assert.equal(await map.locator('[data-map-action]').count(),0,'A preview cannot move the van');
        assert.deepEqual(await contents(),['A',null]);
        assert.equal(await marketPage.locator('[data-score]').getAttribute('data-score'),'0');
        assert.equal(await marketPage.locator('[data-fuel-left]').getAttribute('data-fuel-left'),'41');
      }
      if(!mobile){
        await options.locator('button[data-pickup="B"]').hover();
        await checkLinkedStop(marketPage,'Library');
        assert.equal(await map.locator('.world-stop.is-guide-target').getAttribute('data-map-stop'),'Shelter','A temporary highlight preserves the selected route');
        await shot('offer-hover-beside-route',marketPage);
      }else await zoomMap.tap();
      await options.getByRole('button',{name:'Show Library on map'}).click();
      await checkLinkedStop(marketPage,'Library');
      await options.locator('[data-do="show-offer-map"]').click();
      assert.equal(await marketPage.locator('[data-location-note]').count(),0,'Opening the full route replaces the temporary address lookup');
      assert.equal(await map.locator('.world-stop.is-guide-target').getAttribute('data-map-stop'),'Shelter');
      const back=marketPage.locator('[data-do="return-to-offer"]');
      await back.waitFor();
      assert.ok(await back.evaluate(el=>{
        const r=el.getBoundingClientRect();
        return r.top>=0 && r.bottom<=innerHeight;
      }),'The map has an on-screen way back to the selected offer');
      if(mobile)await shot('market-route-map-phone',marketPage);
      await back.click();
      assert.ok(await options.locator('[data-do="offer-route"][aria-pressed="true"]').evaluate(el=>el===document.activeElement),
        'Returning from the map restores the selected parcel address');
      await shot('market-preview-'+(mobile?'phone':'desktop'),marketPage);
      if(mobile)await options.locator('[data-do="choose-roads"]').tap();
      else await marketPage.keyboard.press('Escape');
      await options.waitFor({state:'hidden'});
      assert.ok(await (mobile?marketPage.locator('[data-roads-heading]'):plus).evaluate(el=>el===document.activeElement),
        'Returning to the roads focuses their heading; Escape restores the cargo slot');
      assert.equal(await map.locator('[data-road-from].is-guided').count(),0);
      assert.ok(await roadTo('Library').isVisible());
      await open();
      await marketPage.locator('[data-do="choose-roads"]').click();
      assert.ok(await roadTo('Library').isVisible());
      await open();
      assert.deepEqual(await apiAttempt(),confirmed,'Comparing offers and returning to the roads preserve the official run');
      assert.equal(mutations.length,0,'Choosing and inspecting offers is entirely local');
      const id=mobile?'C':'B';
      await options.locator(`button[data-pickup="${id}"]`).click();
      await marketPage.locator('[data-fuel-left="40"]').waitFor();
      await checkTank(marketPage,40,48);
      assert.deepEqual(await contents(),['A',id]);
      assert.equal(await marketPage.locator('[data-score]').getAttribute('data-score'),'0');
      assert.deepEqual(mutations.map(req=>req.postDataJSON()),[{sequence:1,action:['pick',id]}]);
      if(mobile){
        await roadTo('Exchange').click();
        await marketPage.locator('[data-score="55"]').waitFor();
        await checkTank(marketPage,30,48);
        await roadTo('Bridge').click();
        await marketPage.locator('[data-fuel-left="21"]').waitFor();
        await roadTo('Harbor').click();
        await marketPage.locator('[data-do="view-results"]').click();
        assert.match(await marketPage.locator('.receipt h2').innerText(),/^\$120\b/);
        assert.match(await marketPage.locator('.trip-stub-meta').innerText(),/9 \/ 48 gal left/i);
      }else{
        await roadTo('Library').click();
        await marketPage.locator('[data-score="215"]').waitFor();
        assert.equal(await marketPage.locator('[data-fuel-left]').getAttribute('data-fuel-left'),'31');
        assert.deepEqual(await contents(),['A',null]);
      }
    } finally {await courier.close();}
  }

  // A prepared city has one unaffordable departure alongside a payable trip.
  clock=Date.parse('2026-11-27T12:00:00Z');
  await publishSingleTankFixture();
  await openNewDay(page);
  const fuelBoard=getPrepared('2026-11-27').primary.board;
  const arcade=await drive(fuelBoard,initialState(fuelBoard),[
    ['move','Market'],['pick','B'],['move','Library'],['move','Exchange'],
    ['pick','D'],['move','Quay'],['move','Bridge'],['move','Arcade']
  ]);
  assert.equal(fuelBoard.H-arcade.t,8);
  await page.reload();
  await checkTank(page,8,fuelBoard.H);
  const trapped=city.locator('.world-stop.is-fuel-blocked[data-fuel-required="10"][data-fuel-available="8"]');
  const costlyRoad=city.locator('[data-road-from="Arcade"][data-road-to="Library"]');
  assert.ok(await trapped.isVisible());
  assert.match(await trapped.textContent(),/Library/);
  assert.match(await trapped.locator('.world-place-cost').textContent(),/10.*8/i);
  assert.ok(await costlyRoad.evaluate(el=>el.classList.contains('is-fuel-blocked')));
  assert.equal(await trapped.getAttribute('data-map-action'),null,'A fuel-blocked map sign cannot move the van');
  assert.equal(await places.getByRole('button',{name:/Drive to Library/}).count(),0);
  assert.match(await page.locator('.trip-closed').filter({hasText:'Library'}).innerText(),/10 gal.*8 gal/is);
  await page.locator('.trip-closed').filter({hasText:'Library'}).hover();
  await checkLinkedStop(page,'Library');
  assert.equal(await trapped.getAttribute('data-map-action'),null,'The location cue keeps an unaffordable road closed');
  await page.locator('h1').hover();
  assert.ok(await places.getByRole('button',{name:/Drive to Shelter/}).isEnabled());
  await shot('fuel-short-at-arcade');
  await noOverflow();
  await page.setViewportSize({width:1256,height:990});
  await shot('fuel-short-at-arcade-desktop');
  await noOverflow();
  await page.setViewportSize(portrait);

  // Exercise the normal ranked path after the last packaged date, across two players
  // and another midnight. Each published city must also survive a browser reload.
  const lastPrepared=Object.keys(season.days).sort().at(-1);
  clock=Date.parse(lastPrepared+'T12:00:00Z')+86400000;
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
      {src:'Bridge',dst:'Harbor',cost:3,windows:[[9,14]]},{src:'Depot',dst:'Yard',cost:3,windows:[]},
      {src:'Bridge',dst:'Yard',cost:12,windows:[]}],
    parcels:[{id:'A',origin:'Depot',drop:'Harbor',value:100,recovery:'Shelter',partial:40}]};
  await page.route('**/api/days/'+practiceDay+'/practice',r=>r.fulfill({json:{board:fixture,difficulty:'entry',day:practiceDay}}));
  await page.goto(origin+'/#practice/'+practiceDay);
  const atOffer=await drive(fixture,initialState(fixture),[['move','Shelter']]);
  assert.equal(await page.locator('[data-score]').getAttribute('data-score'),'0');
  assert.match(await page.locator('button.is-drop').innerText(),/deliver.*A.*\$40/i);
  assert.match(await cargoStop.innerText(),/A.*\$100.*Harbor|Harbor.*\$100/is,'The offer identifies the full payment foregone by delivering here');
  assert.ok(await places.getByRole('button',{name:/^Drive to Bridge/}).isVisible());
  assert.ok(await city.getByRole('button',{name:/^On map, drive to Bridge\b/i}).isVisible());
  assert.match(await cargoStop.innerText(),/leave with A on board|keep.*A|A.*(?:stays|remains).*aboard/i,'The driver can keep A for its full payment');
  await page.keyboard.press('Tab');
  await page.locator('button.is-drop').focus();
  await checkLinkedStop(page,'Shelter');
  await bays.first().locator('[data-do="locate-stop"][data-linked-stop="Harbor"]').focus();
  await checkLinkedStop(page,'Harbor');
  await shot('optional-handoff-phone');
  await drive(fixture,atOffer,[['drop','A']]);
  await page.locator('[data-do="restart"]').click();
  const keepOffer=await drive(fixture,initialState(fixture),[['move','Shelter']]);
  assert.ok(await page.locator('button.is-drop').isVisible(),'The handoff remains available up to actual departure');
  assert.equal(await page.locator('[data-score]').getAttribute('data-score'),'0');
  assert.equal(await fuelLeft.getAttribute('data-fuel-left'),String(fixture.H-keepOffer.t));
  const atSignal=await drive(fixture,keepOffer,[['move','Bridge']]);
  const red=page.locator('button.is-wait');
  assert.ok(await city.locator('.world-stop.is-signal-blocked').filter({hasText:'Harbor'}).isVisible());
  assert.equal(await city.locator('.world-stop.is-fuel-blocked').count(),0,'A closed light with enough fuel is distinct from an unaffordable drive');
  assert.match(await red.innerText(),/5 gal to wait.*7 gal left.*stay at Bridge.*Harbor.*3 gal drive \+ 1 gal unload/is);
  await page.keyboard.press('Tab');
  await red.focus();
  await checkLinkedStop(page,'Bridge');
  await red.press('Space');
  await page.waitForFunction(()=>document.querySelector('[data-fuel-left]')?.dataset.fuelLeft==='7');
  assert.equal(await red.count(),0,'Waiting disappears once the crossing is green');
  assert.equal(await page.locator('.trip-stop h2').innerText(),'Bridge','Waiting opens the crossing without driving');
  await drive(fixture,resolveTurn(fixture,atSignal,['wait-green']).state,[['move','Harbor']]);
  assert.match(await page.locator('.receipt').innerText(),/\$100\b/);

  // A road that costs exactly the remaining fuel can still be driven.
  await page.locator('[data-do="restart"]').click();
  const fullDrive=await drive(fixture,initialState(fixture),[['move','Shelter'],['move','Bridge']]);
  await checkTank(page,12,16);
  const lastRoad=places.getByRole('button',{name:/Drive to Yard/});
  assert.match(await lastRoad.innerText(),/12 gal.*0 gal left/is);
  await drive(fixture,fullDrive,[['move','Yard']]);
  assert.match(await page.locator('.trip-stub-meta').innerText(),/0 \/ 16 gal left/i);
  assert.match(await page.locator('.trip-result-reason').innerText(),/fuel|tank|gas/i);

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

  // Loading at Depot misses the only green to A's main address. Driving
  // straight to Shelter instead keeps both the alternate and a new job open.
  const missedDay='2000-01-02';
  const missedMain={...fixture,edges:fixture.edges.map(e=>e.dst==='Harbor'?{...e,src:'Depot',windows:[[0,1]]}:e),
    parcels:[...fixture.parcels,{id:'B',origin:'Shelter',drop:'Bridge',value:20,recovery:null,partial:0},
      {id:'C',origin:'Depot',drop:'Yard',value:30,recovery:null,partial:0}]};
  await page.route('**/api/days/'+missedDay+'/practice',r=>r.fulfill({json:{board:missedMain,difficulty:'entry',day:missedDay}}));
  await page.goto(origin+'/#practice/'+missedDay);
  assert.match(await choice(['pick','C']).locator('.trip-cargo-risk').innerText(),/A.*only earn \$40 at Shelter/i);
  await drive(missedMain,initialState(missedMain),[['move','Shelter']]);
  assert.match(await page.locator('.trip-deliveries p').innerText(),/Harbor is out of reach for A.*\$40/is);
  assert.match(await page.locator('[data-loaded-parcel="A"] .trip-address').innerText(),/out of reach/i);
  assert.doesNotMatch(await page.locator('.trip-deliveries, [data-loaded-parcel="A"]').allInnerTexts().then(t=>t.join(' ')),/\$100/);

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
  assert.match(await page.locator('.receipt h2').innerText(),/^\$200\b/);
  const phone=await context.newPage();
  phone.on('pageerror',err=>errors.push(err.message));
  await phone.setViewportSize({width:320,height:568});
  await phone.emulateMedia({reducedMotion:'no-preference'});
  await phone.goto(origin+'/#tutorial');
  const roadButton=phone.getByRole('button',{name:/^Drive to Market\b/i});
  await phone.locator(seeRoadsOnMap).press('Enter');
  const phoneMap=phone.locator('.world-board:visible');
  const mapRoad=phoneMap.locator('.world-stop[data-map-action] .world-sign-back').first();
  assert.ok(await mapRoad.evaluate(sign=>{
    const r=sign.getBoundingClientRect();
    return scrollY>0 && sign.closest('.world-stop').contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
  }),'The map shortcut brings a reachable road into view on the phone');
  assert.ok(await phone.locator('.trip-board').evaluate(el=>el===document.activeElement),'Focus follows the player to the map');
  await checkTank(phone,tutorial.H,tutorial.H);
  await phone.locator(backToRoads).tap();
  assert.ok(await roadButton.evaluate(el=>{
    const r=el.getBoundingClientRect();
    return r.top>=0 && r.bottom<=innerHeight && el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
  }),'Returning to the road list shows the named driving action');
  assert.ok(await phone.locator('[data-roads-heading]').evaluate(el=>el===document.activeElement),'Returning from the map restores focus at the road choices');
  await checkTank(phone,tutorial.H,tutorial.H);
  assert.equal(await phone.locator('[data-station-heading]').innerText(),'Depot');
  await roadButton.scrollIntoViewIfNeeded();
  const panelFrame=await framing(phone,'Depot');
  await roadButton.tap();
  await phone.locator('.world-board:visible .world-courier animateMotion').waitFor({state:'attached'});
  checkFraming(panelFrame,await framing(phone,'Depot'));
  const drivingButton=phone.locator('.trip-controls button.is-move').filter({hasText:/Driving to Market/i});
  assert.ok(await drivingButton.evaluate(el=>{
    const box=el.getBoundingClientRect();
    return el.disabled && box.top>=0 && box.bottom<=innerHeight;
  }),'The chosen road stays in view and shows progress to a phone player driving from the controls');
  await phone.locator('.trip-controls.is-driving').waitFor({state:'hidden'});
  assert.equal(await phone.locator('[data-station-heading]').innerText(),'Market');
  await phone.close();
  for(const viewport of [portrait,{width:1256,height:900}]){
    const onPhone=viewport.width===portrait.width;
    const fuelPage=await context.newPage();
    fuelPage.on('pageerror',err=>errors.push(err.message));
    try {
      await fuelPage.setViewportSize(viewport);
      await fuelPage.emulateMedia({reducedMotion:'reduce'});
      await fuelPage.goto(origin+'/#daily');
      await fuelPage.locator('a[href="#fuel"]').click();
      const panel=fuelPage.locator('.trip-controls'), map=fuelPage.locator('.world-board:visible');
      const road=name=>panel.getByRole('button',{name:new RegExp('^Drive to '+name+'\\b')});
      const pump=panel.locator('#station-pump');
      const slider=pump.getByRole('slider');
      const buy=pump.locator('[data-do="buy-fuel"]');
      const funds=async dollars=>await fuelPage.locator('[data-score="'+dollars+'"]').waitFor();
      await checkTank(fuelPage,24,42);
      await funds(0);
      const pumpSign=map.locator('.world-stop[data-map-stop="Exchange"]');
      assert.ok(await pumpSign.locator('.world-badge.is-fuel').isVisible());
      assert.match(await pumpSign.locator('title').textContent(),/fuel station.*\$2/i);
      assert.equal(await buy.count(),0,'The pump is at Exchange only');
      await road('Market').click();
      await road('Exchange').click();
      await checkTank(fuelPage,9,42);
      await funds(100);
      const direct=panel.locator('[data-slot-load][data-pickup="C"]');
      assert.ok(await direct.isVisible());
      await direct.press('Enter');
      await panel.locator('[data-slot-load][data-pickup="D"]').click();
      await checkTank(fuelPage,7,42);
      await funds(100);
      if(!(await slider.isVisible()))await pump.locator('summary').press('Enter');
      assert.equal(await slider.inputValue(),'15','The suggested amount covers both roads to Harbor and a shared handover');
      assert.match(await pump.innerText(),/Harbor/,'The pump names the delivery its suggested amount can finish');
      if(!onPhone){
        const shelterRoute=panel.locator('[data-do="guide"][data-parcel="C"][data-kind="recovery"]');
        await shelterRoute.press('Enter');
        assert.equal(await slider.inputValue(),'13','Choosing the Shelter itinerary lowers the suggestion to its exact shortfall');
        assert.match(await pump.innerText(),/Shelter/);
        await shelterRoute.press('Enter');
        assert.equal(await slider.inputValue(),'15');
        await checkTank(fuelPage,7,42);
        await funds(100);
      }
      const tankAfter=async(left,net)=>{
        await checkTank(fuelPage,left,42);
        await funds(net);
      };
      async function chooseGallons(amount){
        if(!(await slider.isVisible()))await pump.locator('summary').press('Enter');
        await slider.press('Home');
        for(let i=1;i<amount;i++)await slider.press('ArrowRight');
        assert.equal(await slider.inputValue(),String(amount));
        assert.match(await buy.innerText(),new RegExp('\\b'+amount+' gal.*\\$'+(2*amount)+'\\b'));
      }
      await chooseGallons(15);
      assert.match(await pump.locator('#pump-effect').innerText(),/22 gal.*\$70/);
      await tankAfter(7,100);
      await noOverflow(fuelPage);
      await buy.scrollIntoViewIfNeeded();
      await shot('exchange-refuel-'+(onPhone?'phone':'desktop'),fuelPage);
      if(onPhone){
        await buy.tap();
      }else{
        await chooseGallons(3);
        assert.match(await pump.locator('#pump-effect').innerText(),/12 gal short for Harbor/i);
        await buy.press('Enter');
        await tankAfter(10,94);
        await fuelPage.reload();
        await tankAfter(10,94);
        await chooseGallons(12);
        assert.equal(await slider.getAttribute('max'),'15','Three bought gallons reduce the shared supply from eighteen to fifteen');
        await buy.press('Enter');
      }
      await tankAfter(22,70);
      await fuelPage.reload();
      await tankAfter(22,70);
      assert.equal(await map.locator('.world-stop.is-here').getAttribute('data-map-stop'),'Exchange','Buying fuel keeps the van at the same stop');
      await road('Bridge').click();
      await tankAfter(14,70);
      await road('Harbor').click();
      await fuelPage.getByRole('button',{name:'View results',exact:true}).click();
      const bill=fuelPage.locator('.receipt');
      assert.match(await bill.locator('h2').innerText(),/^\$270\b/);
      assert.match(await bill.locator('.trip-fuel-bill').innerText(),/15 gal.*\$2.*[−-]\$30/s);
      assert.match(await bill.locator('.trip-stub-meta').innerText(),/0 \/ 42 gal left/);
      assert.equal(await bill.locator('.trip-stub li').count(),3);
      await shot('fuel-receipt-'+(onPhone?'phone':'desktop'),fuelPage);
    } finally {await fuelPage.close();}
  }
  // A newly published date signs and scores the exact quantity bought.
  // Reopening it or retrying the same sequence must never debit the driver again.
  const freshDay='2026-11-28';
  clock=Date.parse(freshDay+'T12:00:00Z');
  const paying=await browser.newContext({viewport:portrait,hasTouch:true,reducedMotion:'reduce'});
  try {
    const officialPage=await paying.newPage();
    officialPage.on('pageerror',err=>errors.push(err.message));
    await openNewDay(officialPage);
    const getAttempt=async()=>(await paying.request.post(origin+'/api/days/'+freshDay+'/start',{data:{}})).json();
    const opening=await getAttempt();
    assert.ok(opening.board.fuel,'The new daily published a qualified pump map');
    await checkTank(officialPage,opening.board.fuel.initial,opening.board.H);
    let before=opening.state;
    for(const stop of ['Market','Exchange']){
      await officialPage.locator('.trip-controls').getByRole('button',{name:new RegExp('^Drive to '+stop+'\\b')}).click();
      before=resolveTurn(opening.board,before,['move',stop]).state;
      await officialPage.locator('[data-station-heading]').filter({hasText:stop}).waitFor();
    }
    const confirmed=await getAttempt(), pump=officialPage.locator('#station-pump');
    const knob=pump.getByRole('slider');
    if(!await knob.isVisible())await pump.locator('summary').tap();
    const calls=[];
    officialPage.on('request',r=>{if(isRankedAction(r))calls.push(r.postDataJSON());});
    await knob.press('Home');
    await knob.press('ArrowRight');
    assert.equal(calls.length,0,'Quoting two gallons sends no ranked command');
    const request={sequence:confirmed.sequence,action:['refuel','2']};
    await pump.locator('[data-do="buy-fuel"]').tap();
    const after=resolveTurn(opening.board,before,request.action).state;
    await checkTank(officialPage,opening.board.fuel.initial+2-after.t,opening.board.H);
    assert.deepEqual(calls,[request]);
    const repeat=await (await paying.request.post(origin+'/api/days/'+freshDay+'/action',{data:request})).json();
    assert.equal(repeat.sequence,confirmed.sequence+1);
    assert.deepEqual(repeat.state,after);
    await officialPage.reload();
    await checkTank(officialPage,opening.board.fuel.initial+2-after.t,opening.board.H);
    await officialPage.locator('button.is-finish').click();
    await officialPage.locator('[data-do="confirm-finish"]').click();
    await officialPage.locator('[data-do="view-results"]').click();
    const net=score(opening.board,after);
    assert.match(await officialPage.locator('.trip-stub-total').innerText(),new RegExp('\\$'+net+'\\b'));
    const ranked=await (await paying.request.get(origin+'/api/days/'+freshDay+'/standings')).json();
    assert.equal(ranked.mine.points,net,'The official place uses earnings after the fuel bill');
  } finally {await paying.close();}
  assert.deepEqual(errors,[]);
  console.log('Browser passed. Linked parcel and road highlights, keyboard and touch map lookup, ranked Market offer comparisons, free route previews, verified fuel costs and payouts, two cargo bays, unloading on arrival, optional handoffs, two paid tutorial routes, ranked '+official+', practice '+witness.optimum+', explicit results, touch and keyboard, 280–1256px layouts, reload, archive, published remix and generated daily rollover for two couriers.');
} finally {
  await browser?.close();
  await new Promise(resolve=>server.close(resolve));
  await rm(directory,{recursive:true,force:true});
}
