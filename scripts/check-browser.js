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
    if(screenshotDir) {await mkdir(screenshotDir,{recursive:true});await page.screenshot({path:join(screenshotDir,name+'.png')});}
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
        await page.waitForFunction(left=>document.querySelector('.instruments strong')?.textContent.startsWith(left+' /'),board.H-next.t);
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
  await drive(tutorial,initialState(tutorial),short);
  assert.equal((await (await context.request.get(origin+'/api/today')).json()).attempt,null);

  await page.locator('.receipt a[href="#daily"]').click();
  await page.setViewportSize(portrait);
  await page.locator('[data-do="start"]').waitFor(); await shot('dispatch-mobile'); await noOverflow();
  await page.locator('[data-do="start"]').click();
  await page.getByRole('heading',{name:'Ranked shift',exact:true}).waitFor();
  const pack=getPrepared(day).primary, witness=season.days[day].primary;
  const board=pack.board;
  let state=await drive(board,initialState(board),witness.route.slice(0,1));
  await shot('ranked-mobile'); await noOverflow();
  await page.reload();
  await page.getByRole('heading',{name:'Ranked shift',exact:true}).waitFor();
  assert.match(await page.locator('.instruments strong').first().innerText(),new RegExp('^'+(board.H-state.t)+' '));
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
  console.log('Browser passed. Tutorial 200, ranked '+official+', practice '+witness.optimum+', reload, mobile layout, archive, winning remix and a second courier.');
} finally {
  await browser?.close();
  await new Promise(resolve=>server.close(resolve));
  await rm(directory,{recursive:true,force:true});
}
