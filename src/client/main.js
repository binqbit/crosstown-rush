import '@fontsource/barlow-condensed/latin-700.css'
import '@fontsource/barlow-condensed/latin-600.css'
import '@fontsource/dm-sans/latin-400.css'
import '@fontsource/dm-sans/latin-500.css'
import '@fontsource/dm-sans/latin-700.css'
import './style.css'
import badge from './assets/badge.svg'
import {initialState,applyAction,score,CARRIED} from '../game/rules.js'
import {resolveTurn,settleTurn,replayTurns} from '../game/player-turn.js'
import {tutorial} from '../game/tutorial.js'
import {esc,icon,btn,link} from './view.js'
import {describe,finishBanner,shiftView,turnChoices} from './shift.js'
import {onCourierParked} from './map.js'
import {home,heading,standings,archive,archiveDay,rememberTutorialDelivery,rememberRankedCourier} from './dispatch.js'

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
  header.innerHTML='<div class="nav-shell"><a href="#daily" class="brand" aria-label="Crosstown Rush home"><span class="brand-mark"><img src="'+badge+'" alt=""></span><span>Crosstown <i>Rush</i></span></a><nav aria-label="Game sections">'+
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

function savedRouteKey(){return 'crosstown/shift/v1/'+route.map(encodeURIComponent).join('/')}
function localKey(){return savedRouteKey()+(route[0]==='author'?'/auto-delivery':'')}
function saveLocal(actions) {
  try{sessionStorage.setItem(localKey(),JSON.stringify(actions))}catch{/* Browser storage is optional for practice. */}
}
function restoreRoute(board,actions,state=initialState(board)) {
  const log=[]
  for(const action of actions){
    const previous=state
    state=applyAction(board,previous,action)
    log.push(describe(board,previous,action)[0])
  }
  return {state,actions,log}
}
function newLocalRoute(board) {
  return restoreRoute(board,settleTurn(board,initialState(board)).actions)
}
function makeLocal(board,mode,{day='',editId='',editLabel='',restartCompleted=false}={}) {
  let saved=restoreRoute(board,[])
  let changed=false
  try{
    const data=sessionStorage.getItem(localKey())??(mode==='author'?sessionStorage.getItem(savedRouteKey()):null)
    const stored=JSON.parse(data||'[]')
    if(Array.isArray(stored)&&stored.length<=board.H+1)saved=restoreRoute(board,stored)
  } catch { /* An invalid local save starts a new practice run. */ }
  if(restartCompleted && saved.state.terminal){
    saved=newLocalRoute(board)
    changed=true
  }
  const settled=settleTurn(board,saved.state)
  if(settled.actions.length){
    saved.actions.push(...settled.actions)
    saved.log.push(...restoreRoute(board,settled.actions,saved.state).log)
    saved.state=settled.state
    changed=true
  }
  if(mode==='author' && saved.actions.length){
    try{replayTurns(board,saved.actions)}catch{
      saved=newLocalRoute(board)
      notice='Automatic delivery is now part of this map. Drive a new route to demonstrate your remix.'
      changed=true
    }
  }
  if(changed)saveLocal(saved.actions)
  return {board,mode,day,editId,editLabel,...saved}
}
function makeRanked(data) {
  const {board,actions,day,difficulty,state,sequence}=data
  return {mode:'ranked',day,difficulty,board,state,sequence,actions,log:restoreRoute(board,actions).log}
}

const controls = '[data-action], [data-map-action]'
let lastPointerAction = null

function rememberFocus(state=run?.state) {
  const el=document.activeElement
  if(!content.contains(el) || !el.matches(':focus-visible'))return null
  if(el.dataset.do==='guide')return {guide:{id:el.dataset.parcel,kind:el.dataset.kind}}
  if(el.dataset.do)return {command:el.dataset.do}
  if(!el.matches(controls) || !run)return null
  const kind=el.hasAttribute('data-map-action')?'data-map-action':'data-action'
  const action=turnChoices(run.board,state)[Number(el.getAttribute(kind))]
  return action?{kind,action}:null
}

function resultKey(){return JSON.stringify([location.hash,run.actions])}

function rememberResults(open) {
  if(!open && !history.state?.crosstownResults)return
  const entry={...history.state}
  if(open)entry.crosstownResults=resultKey()
  else delete entry.crosstownResults
  history.replaceState(entry,'')
}

function drawShift({focus,feedback}={}) {
  const terminal=run.state.terminal
  if(terminal && !run.finishPhase){
    run.finishPhase=history.state?.crosstownResults===resultKey()?'results':'arrived'
  }
  if(!terminal)rememberResults(false)
  const open=[...content.querySelectorAll('details[open][id]')].map(d=>d.id)
  const previousMap=content.querySelector('.map-scroller')
  const left=previousMap?.scrollLeft||0, top=previousMap?.scrollTop||0
  content.innerHTML=shiftView(run,{notice,busy,confirm,zoom,feedback:feedback??run.finishFeedback,finishPhase:run.finishPhase})
  for(const id of open){const d=document.getElementById(id);if(d)d.open=true}
  const map=content.querySelector('.map-scroller')
  if(map && !terminal){map.scrollLeft=left;map.scrollTop=top}
  let target
  if(terminal && run.finishPhase!=='results'){
    const stage=content.querySelector('.trip-finish-stage')
    const banner=stage.querySelector('.trip-finish-banner')
    if(feedback)stage.scrollIntoView({block:'start',behavior:'instant'})
    if(run.finishPhase==='driving'){
      if(focus)banner.focus({preventScroll:true})
      onCourierParked(stage,()=>{
        const moveFocus=document.activeElement===banner
        run.finishPhase='arrived'
        banner.outerHTML=finishBanner(run,'arrived',run.finishFeedback)
        const arrived=stage.querySelector('.trip-finish-banner')
        announcer.textContent=run.finishFeedback.announcement
        if(moveFocus)arrived.querySelector('[data-do="view-results"]').focus({preventScroll:true})
      })
    }else if(focus){
      target=banner.querySelector('[data-do="view-results"]')
    }
  }else if(terminal && focus?.receipt){
    target=content.querySelector('.receipt')
    target.tabIndex=-1
    target.scrollIntoView({block:'start',behavior:'instant'})
  }else if(focus?.guide){
    target=content.querySelector('button[data-parcel="'+CSS.escape(focus.guide.id)+'"][data-kind="'+CSS.escape(focus.guide.kind)+'"]')
  }else if(focus?.command){
    target=content.querySelector('[data-do="'+CSS.escape(focus.command)+'"]')
  }else if(focus?.kind){
    const actions=turnChoices(run.board,run.state)
    const index=actions.findIndex(action=>JSON.stringify(action)===JSON.stringify(focus.action))
    const selector=focus.kind==='data-map-action'?'[data-map-action][tabindex="0"]':'button[data-action]'
    const visible=[...content.querySelectorAll(selector)].filter(el=>el.getClientRects().length)
    target=visible.find(el=>el.getAttribute(focus.kind)===String(index))||visible[0]||content.querySelector('button[data-action]')
  }else if(focus?.first){
    target=content.querySelector('[data-action]')
  }
  target?.focus({preventScroll:true})
  if(target && (confirm || target.matches(':focus-visible'))){
    const bounds=target.getBoundingClientRect()
    if(bounds.top<0 || bounds.bottom>innerHeight)target.scrollIntoView({block:'nearest'})
  }
}

async function navigate() {
  const token=++revision
  const previousSection=route?.[0]
  route=readRoute()
  const [section,day,value]=route
  nav(section)
  notice='';confirm=false;zoom=false;run=null;busy=false
  lastPointerAction=null
  content.removeAttribute('aria-busy')
  announcer.textContent=''
  loading=true
  content.innerHTML='<div class="page"><p class="loading">Opening dispatch…</p></div>'
  try {
    if(section==='tutorial') {
      run=makeLocal(tutorial,'tutorial',{restartCompleted:previousSection==='daily'})
      if(score(tutorial,run.state)>0)rememberTutorialDelivery()
      drawShift()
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
      run=makeRanked(data);rememberRankedCourier();drawShift()
    } else if(section==='practice') {
      const result=await api(dayKey(day)+'/practice');if(token!==revision)return
      run=makeLocal(result.board,section,{day})
      run.difficulty=result.difficulty
      drawShift()
    } else if(section==='bonus') {
      const result=await api(dayKey(day)+'/remixes/'+encodeURIComponent(value));if(token!==revision)return
      run=makeLocal(result.board,section,{day,editId:value,editLabel:result.label});run.author=result.author;drawShift()
    } else if(section==='author'){
      const result=await api(dayKey(day)+'/remixes');if(token!==revision)return
      const edit=result.eligible&&result.edits.find(e=>e.id===value)
      if(!edit)throw Error('This remix invitation is unavailable. Open the archived shift to see published maps.')
      run=makeLocal(edit.board,section,{day,editId:value,editLabel:edit.label});drawShift()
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
    route=readRoute();run=makeRanked(result);rememberRankedCourier();notice='';busy=false;drawShift()
    document.title='Ranked shift · Crosstown Rush';window.scrollTo(0,0);content.focus({preventScroll:true})
  }catch(error){
    if(token!==revision)return
    notice=networkMessage(error)
    if(error.status===409||error.status===410)void navigate()
    else content.innerHTML=home(today,notice)
  }finally{if(token===revision)busy=false}
}

async function takeAction(action,focus) {
  if(busy||!run||run.state.terminal)return
  const token=revision,prev=run.state
  const text=describe(run.board,prev,action)[0]
  const initialFocus=document.activeElement
  let feedback,syncTimer,steps
  notice='';confirm=false;busy=true
  try {
    if(run.mode==='ranked'){
      content.setAttribute('aria-busy','true')
      for(const el of content.querySelectorAll(controls))el.setAttribute('aria-disabled','true')
      syncTimer=setTimeout(()=>{
        if(token!==revision)return
        const indicator=content.querySelector('.shift-sync')
        if(indicator)indicator.hidden=false
      },250)
      const latest=await api(dayKey(run.day)+'/action',{sequence:run.sequence,action})
      if(token!==revision)return
      steps=latest.actions.slice(run.actions.length)
      run.state=latest.state
      run.sequence=latest.sequence
      run.actions=latest.actions
      if(today)today.attempt={sequence:latest.sequence,terminal:latest.state.terminal,points:latest.points}
    }else{
      const turn=resolveTurn(run.board,prev,action)
      steps=turn.actions
      run.state=turn.state
      run.actions.push(...steps);saveLocal(run.actions)
    }
    run.log.push(...restoreRoute(run.board,steps,prev).log)
    const points=score(run.board,run.state)
    const gain=points-score(run.board,prev)
    if(run.mode==='tutorial' && gain>0)rememberTutorialDelivery()
    if(run.guide && !run.board.parcels.some((p,i)=>p.id===run.guide.id && run.state.status[i]===CARRIED))delete run.guide
    feedback={action,actions:steps,from:prev,to:run.state,gain}
    const delivered=steps.filter(a=>a[0]==='drop').flatMap(a=>a.slice(1))
    const announcement=text+'. '+(gain?'Delivered '+delivered.join(' and ')+' at '+run.state.node+' for '+gain+' points. ':'')+
      (run.state.terminal?'Shift complete.':'At '+run.state.node+'. '+(run.board.H-run.state.t)+' ticks left.')+' '+points+' points total.'
    if(run.state.terminal){
      const driving=action[0]==='move' && !matchMedia('(prefers-reduced-motion: reduce)').matches
      run.finishPhase=driving?'driving':'arrived'
      run.finishFeedback={...feedback,announcement}
      zoom=false
      announcer.textContent=driving?'Driving to '+run.state.node+'.':announcement
    }else announcer.textContent=announcement
  } catch(error) {
    if(token!==revision)return
    notice=networkMessage(error)
    if(run.mode==='ranked'){
      try {
        const synced=await api(dayKey(run.day)+'/start',{})
        if(token!==revision)return
        const advanced=synced.sequence!==run.sequence
        run=makeRanked(synced)
        if(today)today.attempt={sequence:synced.sequence,terminal:synced.state.terminal,points:synced.points}
        notice=advanced?'Your latest confirmed position has been restored.':notice+' Your confirmed position is shown.'
      }catch(syncError){
        if(token!==revision)return
        if([404,410].includes(syncError.status)||[404,410].includes(error.status)){errorView(error);run=null;return}
        notice+=' Reopen this shift to check your last confirmed move.'
      }
    }
  } finally {
    clearTimeout(syncTimer)
    if(token===revision){
      busy=false;content.removeAttribute('aria-busy')
      if(feedback?.action[0]==='move' && lastPointerAction?.mapMove)lastPointerAction.time=performance.now()
      if(run)drawShift({focus:document.activeElement===initialFocus?focus:rememberFocus(prev),feedback})
    }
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
    if(token===revision){notice=networkMessage(error);busy=false;drawShift({focus:{command:'publish'}})}
  }finally{if(token===revision)busy=false}
}

function handle(el,event){
  if(!el||busy||loading)return
  const cmd=el.dataset.do
  if(cmd==='start')return void startRanked()
  if(cmd==='retry')return void navigate()
  if(!run)return
  const focus=rememberFocus()
  if(cmd==='view-results' && run.state.terminal && run.finishPhase==='arrived'){
    run.finishPhase='results'
    rememberResults(true)
    announcer.textContent=''
    drawShift({focus:{receipt:true}})
    return
  }
  if(cmd==='guide' && !run.state.terminal){
    const {parcel:id,kind}=el.dataset
    run.guide=run.guide?.id===id && run.guide.kind===kind ? null : {id,kind}
    drawShift({focus})
    const preview=content.querySelector('.trip-route-preview')
    announcer.textContent=preview ? preview.dataset.announcement : 'Route hidden.'
    return
  }
  if(cmd==='close-guide'){
    const guide=run.guide
    run.guide=null
    drawShift({focus:focus&&guide?{guide}:null})
    announcer.textContent='Route hidden.'
    return
  }
  if(cmd==='zoom'){zoom=!zoom;drawShift({focus});return}
  if(cmd==='restart'&&run.mode!=='ranked'){
    Object.assign(run,newLocalRoute(run.board))
    delete run.finishPhase
    delete run.finishFeedback
    run.guide=null;notice='';confirm=false;saveLocal(run.actions);drawShift({focus:focus?{first:true}:null});window.scrollTo(0,0);return
  }
  if(cmd==='publish')return void publish()
  if(cmd==='confirm-finish')return void takeAction(['finish'],focus)
  if(cmd==='cancel-finish'){confirm=false;drawShift({focus:{kind:'data-action',action:['finish']}});return}
  const index=el.dataset.action??el.dataset.mapAction
  if(index!==undefined && !run.state.terminal){
    const action=turnChoices(run.board,run.state)[Number(index)]
    if(!action)return
    if(event.type==='click' && event.detail>0){
      const signature=JSON.stringify(action)
      const {clientX:x,clientY:y}=event
      const time=performance.now()
      const last=lastPointerAction
      // After arrival the same marker can now spend a tick staying here.
      // A touch double-tap can send two independent clicks across the redraw.
      if(last && time-last.time<450 && Math.hypot(x-last.x,y-last.y)<16 &&
          last.signature!==signature && (last.mapMove || event.detail>1))return
      lastPointerAction={x,y,time,signature,mapMove:el.hasAttribute('data-map-action') && action[0]==='move'}
    }else{lastPointerAction=null}
    if(action[0]==='finish'){confirm=true;drawShift({focus:{command:'cancel-finish'}});return}
    void takeAction(action,focus)
  }
}

content.addEventListener('click',event=>handle(event.target.closest('[data-do],'+controls),event))
content.addEventListener('keydown',event=>{
  if(!['Enter',' '].includes(event.key) || !event.target.matches(controls))return
  if(event.repeat){event.preventDefault();return}
  if(event.target.hasAttribute('data-map-action')){event.preventDefault();handle(event.target,event)}
})

// Pointing at a place shows its route. Only a place or turn choice can spend ticks.
function preview(el) {
  const index=el?.dataset?.mapAction??el?.dataset?.action
  for(const option of content.querySelectorAll(controls+', [data-preview-action]')){
    const matches=index!==undefined && (option.dataset.mapAction??option.dataset.action??option.dataset.previewAction)===index
    option.classList.toggle('is-preview',matches)
  }
}
content.addEventListener('pointerover',e=>{if(e.pointerType!=='touch')preview(e.target.closest(controls))})
content.addEventListener('pointerleave',()=>preview(document.activeElement.closest(controls)))
content.addEventListener('focusin',e=>preview(e.target.closest(controls)))
content.addEventListener('focusout',e=>preview(e.relatedTarget?.closest?.(controls)))
document.querySelector('.skip').addEventListener('click',event=>{event.preventDefault();content.focus()})
window.addEventListener('hashchange',navigate)
void navigate()
