import '@fontsource/barlow-condensed/latin-700.css'
import '@fontsource/barlow-condensed/latin-600.css'
import '@fontsource/dm-sans/latin-400.css'
import '@fontsource/dm-sans/latin-500.css'
import '@fontsource/dm-sans/latin-700.css'
import './style.css'
import {initialState,legalActions,applyAction,score} from '../game/rules.js'
import {tutorial} from '../game/tutorial.js'
import {esc,icon,btn,link} from './view.js'
import {describe,shiftView} from './shift.js'
import {home,heading,standings,archive,archiveDay} from './dispatch.js'

const content=document.querySelector('#content')
const announcer=document.querySelector('#announcement')
let revision=0, today=null, run=null, busy=false, notice='', confirm=false, zoom=false
let route, navKey='', loading=false
let midnightTimer
const dayPattern=/^\d{4}-\d{2}-\d{2}$/

async function api(path,body) {
  const response=await fetch('/api/'+path,{method:body===undefined?'GET':'POST',credentials:'same-origin',cache:'no-store',
    headers:body===undefined?undefined:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body),
    signal:AbortSignal.timeout(15000)})
  const data=await response.json().catch(()=>({}))
  if(!response.ok) {
    const message=typeof data.error==='string'?data.error:data.error?.message||data.message
    const error=new Error(message||'The dispatch server could not complete this request.')
    error.status=response.status
    throw error
  }
  return data
}

function networkMessage(error) {
  return error instanceof TypeError || ['TimeoutError','AbortError'].includes(error?.name) ?
    'Could not reach dispatch. Check your connection and try again.' : error?.message || 'Could not load this shift.'
}

function nav(section) {
  const archiveSection=['archive','bonus','author'].includes(section) || (section==='practice' && route[1]!==today?.day)
  const active=section==='standings'?'standings':archiveSection?'archive':'daily'
  const header=document.querySelector('#masthead')
  const key=active
  if(navKey===key)return
  navKey=key
  header.innerHTML='<div class="nav-shell"><a href="#daily" class="brand" aria-label="Crosstown Rush home"><span class="brand-mark">'+icon('van')+'</span><span>Crosstown <i>Rush</i></span></a><nav aria-label="Game sections">'+
    [['daily','Daily shift','road'],['standings','Standings','trophy'],['archive','Archive','archive']].map(([href,name,ic])=>'<a href="#'+href+'"'+(active===href?' aria-current="page"':'')+'>'+icon(ic)+'<span>'+name+'</span></a>').join('')+'</nav></div>'
}

function readRoute() {
  const raw=location.hash.slice(1)
  if(!raw||raw==='content')return ['daily']
  try{return raw.split('/').map(decodeURIComponent)}catch{return ['invalid']}
}
function go(hash) {
  if(location.hash===hash) void navigate()
  else location.hash=hash
}
function dayKey(day){if(!dayPattern.test(day||''))throw Error('Invalid shift date.');return 'days/'+day}
function pageOffset(value){const n=Number(value||0);return Number.isSafeInteger(n)&&n>=0?n:0}
function errorView(error) {
  content.innerHTML='<div class="page read-page">'+heading('Dispatch unavailable','Crosstown Rush','signal')+
    '<div class="pane empty" role="alert"><p>'+esc(networkMessage(error))+'</p><div class="error-actions">'+btn('retry','Try again','button primary','reset')+link('#daily','Daily dispatch','button outline','left')+link('#tutorial','Play tutorial','button text-btn','book')+'</div></div></div>'
}

function scheduleDate() {
  clearTimeout(midnightTimer)
  const next=Date.parse((today?.day||'')+'T00:00:00Z')+86400000
  const serverDayMatches=Number.isFinite(next)&& Math.abs(Date.now()-next)<86410000
  // The server owns the date. This refresh also works with a local test clock.
  const delay=serverDayMatches?Math.max(1500,next-Date.now()+150):1830000
  midnightTimer=setTimeout(async()=>{
    try {
      const previous=today?.day
      const fresh=await api('today')
      today=fresh
      if(previous!==fresh.day && !busy && ['daily','ranked','standings','archive'].includes(route[0])) void navigate()
    } catch {
      // Keep the current screen usable while connectivity returns.
    } finally {scheduleDate()}
  },delay)
}

function localKey(){return 'crosstown/shift/v1/'+route.map(encodeURIComponent).join('/')}
function saveLocal() {
  if(!run||run.mode==='ranked')return
  try{sessionStorage.setItem(localKey(),JSON.stringify(run.actions))}catch{/* Browser storage is optional for practice. */}
}
function makeLocal(board,mode,day='',editId='',editLabel='') {
  const state=initialState(board)
  const trial={board,mode,day,editId,editLabel,state,actions:[],log:[]}
  try{
    const stored=JSON.parse(sessionStorage.getItem(localKey())||'[]')
    if(Array.isArray(stored)&&stored.length<=board.H+1){
      for(const a of stored) {
        const text=describe(board,trial.state,a)[0]
        trial.state=applyAction(board,trial.state,a)
        trial.actions.push(a);trial.log.push(text)
      }
    }
  } catch {trial.state=state;trial.actions=[];trial.log=[]}
  return trial
}
function makeRanked(data,log=[]) {
  return {mode:'ranked',day:data.day,board:data.board,state:data.state,sequence:data.sequence,log,actions:[]}
}

function drawShift(focusAction=false) {
  const open=[...content.querySelectorAll('details[open]')].map(d=>d.id)
  const mapScroll=content.querySelector('.map-scroller')?.scrollLeft||0
  content.innerHTML=shiftView(run,{notice,busy,confirm,zoom})
  for(const id of open){const d=document.getElementById(id);if(d)d.open=true}
  const map=content.querySelector('.map-scroller')
  if(map)map.scrollLeft=mapScroll
  if(focusAction){
    const target=confirm?content.querySelector('[data-do="cancel-finish"]'):run.state.terminal?content.querySelector('.receipt-links .button'):content.querySelector('.command-list button')
    if(target)target.focus({preventScroll:true})
  }
}

async function navigate() {
  const token=++revision
  route=readRoute()
  const [section,day,value]=route
  nav(section)
  notice='';confirm=false;zoom=false;run=null;busy=false
  loading=true
  content.innerHTML='<div class="page"><p class="loading">Opening dispatch…</p></div>'
  try {
    if(section==='tutorial') {
      run=makeLocal(tutorial,'tutorial');drawShift()
    } else if(section==='daily') {
      let issue=''
      try{const info=await api('today');if(token!==revision)return;today=info;scheduleDate()}catch(error){if(token!==revision)return; today=null;issue=networkMessage(error)}
      content.innerHTML=home(today,issue)
    } else if(section==='standings') {
      let date=day
      if(!date||!today){const info=await api('today');if(token!==revision)return;today=info;date=day||info.day;scheduleDate()}
      const data=await api(dayKey(date)+'/standings?offset='+pageOffset(value));if(token!==revision)return
      content.innerHTML=standings(date,data,today.day)
    } else if(section==='archive'&&(!day||day==='page')){
      const data=await api('archive?offset='+pageOffset(value));if(token!==revision)return
      content.innerHTML=archive(data)
    } else if(section==='archive') {
      const result=await api(dayKey(day)+'/remixes?offset='+pageOffset(value));if(token!==revision)return
      content.innerHTML=archiveDay(day,result)
    } else if(section==='ranked'){
      const info=await api('today');if(token!==revision)return;today=info;scheduleDate()
      // The Start button consumes the attempt. A bookmark can only resume an existing one.
      if(day!==info.day||!info.attempt){go('#daily');return}
      const data=await api(dayKey(day)+'/start',{});if(token!==revision)return
      run=makeRanked(data);drawShift()
    } else if(section==='practice') {
      const result=await api(dayKey(day)+'/practice');if(token!==revision)return
      run=makeLocal(result.board,section,day);drawShift()
    } else if(section==='bonus') {
      const result=await api(dayKey(day)+'/remixes/'+encodeURIComponent(value));if(token!==revision)return
      run=makeLocal(result.board,section,day,value,result.label);run.author=result.author;drawShift()
    } else if(section==='author'){
      const result=await api(dayKey(day)+'/remixes');if(token!==revision)return
      const edit=result.eligible&&result.edits.find(e=>e.id===value)
      if(!edit)throw Error('This remix invitation is unavailable. Open the archived shift to see published maps.')
      run=makeLocal(edit.board,section,day,value,edit.label);drawShift()
    } else { throw Error('This dispatch was not found.') }
    if(token===revision) {
      const title=content.querySelector('h1')?.textContent
      document.title=section==='daily'?'Crosstown Rush · Daily courier puzzle':(title||'Dispatch')+' · Crosstown Rush'
      window.scrollTo(0,0)
      if(token>1)content.focus({preventScroll:true})
    }
  } catch(error){if(token===revision)errorView(error)}
  finally{if(token===revision)loading=false}
}

async function startRanked() {
  if(busy||!today?.authenticated||!today.open)return
  const token=revision,day=today.day
  busy=true
  const b=content.querySelector('[data-do="start"]')
  if(b){b.disabled=true;b.textContent='Opening shift…'}
  try{
    const result=await api(dayKey(day)+'/start',{})
    if(token!==revision)return
    today.attempt={sequence:result.sequence,terminal:result.state.terminal,points:result.points}
    history.pushState(null,'','#ranked/'+day)
    route=readRoute();run=makeRanked(result);notice='';busy=false;drawShift()
    document.title='Ranked shift · Crosstown Rush';window.scrollTo(0,0);content.focus({preventScroll:true})
  }catch(error){
    if(token!==revision)return
    notice=networkMessage(error)
    if(error.status===409||error.status===410)void navigate()
    else content.innerHTML=home(today,notice)
  }finally{if(token===revision)busy=false}
}

async function takeAction(action) {
  if(busy||!run||run.state.terminal)return
  const token=revision,prev=run.state
  const text=describe(run.board,prev,action)[0]
  notice='';confirm=false;busy=true
  try {
    if(run.mode==='ranked'){
      drawShift()
      const latest=await api(dayKey(run.day)+'/action',{sequence:run.sequence,action})
      if(token!==revision)return
      run=makeRanked(latest,[...run.log,text])
      if(today)today.attempt={sequence:latest.sequence,terminal:latest.state.terminal,points:latest.points}
    }else{
      run.state=applyAction(run.board,prev,action)
      run.actions.push(action);run.log.push(text);saveLocal()
    }
    announcer.textContent=text+'. Tick '+run.state.t+'. '+score(run.board,run.state)+' points.'
  } catch(error) {
    if(token!==revision)return
    notice=networkMessage(error)
    if(run.mode==='ranked'){
      try {
        const synced=await api(dayKey(run.day)+'/start',{})
        if(token!==revision)return
        const advanced=synced.sequence!==run.sequence
        run=makeRanked(synced,advanced?[]:run.log)
        if(today)today.attempt={sequence:synced.sequence,terminal:synced.state.terminal,points:synced.points}
        notice=advanced?'Your latest confirmed position has been restored.':notice+' Your confirmed position is shown.'
      }catch(syncError){
        if(token!==revision)return
        if([404,410].includes(syncError.status)||[404,410].includes(error.status)){errorView(error);run=null;return}
        notice+=' Reopen this shift to check your last confirmed move.'
      }
    }
  } finally {
    if(token===revision){busy=false;if(run)drawShift(true)}
  }
}

async function publish() {
  if(busy||run?.mode!=='author'||!run.state.terminal)return
  const token=revision
  busy=true;notice=''
  const button=content.querySelector('[data-do="publish"]');if(button)button.disabled=true
  try {
    const item=await api(dayKey(run.day)+'/remixes',{editId:run.editId,actions:run.actions})
    if(token!==revision)return
    announcer.textContent='Remix published.'
    go('#bonus/'+run.day+'/'+encodeURIComponent(item.id))
  }catch(error){
    if(token===revision){notice=networkMessage(error);drawShift()}
  }finally{if(token===revision)busy=false}
}

function handle(el){
  if(!el||busy||loading)return
  const cmd=el.dataset.do
  if(cmd==='start')return void startRanked()
  if(cmd==='retry')return void navigate()
  if(!run)return
  if(cmd==='zoom'){zoom=!zoom;drawShift();content.querySelector('[data-do="zoom"]').focus({preventScroll:true});return}
  if(cmd==='restart'&&run.mode!=='ranked'){
    run.state=initialState(run.board);run.log=[];run.actions=[];notice='';confirm=false;saveLocal();drawShift(true);return
  }
  if(cmd==='publish')return void publish()
  if(cmd==='confirm-finish')return void takeAction(['finish'])
  if(cmd==='cancel-finish'){confirm=false;drawShift(true);return}
  const index=el.dataset.action??el.dataset.mapAction
  if(index!==undefined && !run.state.terminal){
    const action=legalActions(run.board,run.state)[Number(index)]
    if(!action)return
    if(action[0]==='finish'){confirm=true;drawShift(true);return}
    void takeAction(action)
  }
}

content.addEventListener('click',event=>handle(event.target.closest('[data-do],[data-action],[data-map-action]')))
content.addEventListener('keydown',event=>{
  if(['Enter',' '].includes(event.key)&&event.target.hasAttribute('data-map-action')){event.preventDefault();handle(event.target)}
})
document.querySelector('.skip').addEventListener('click',event=>{event.preventDefault();content.focus()})
window.addEventListener('hashchange',navigate)
void navigate()
