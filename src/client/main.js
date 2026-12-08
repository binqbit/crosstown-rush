import '@fontsource/barlow-condensed/latin-700.css'
import '@fontsource/barlow-condensed/latin-600.css'
import '@fontsource/dm-sans/latin-400.css'
import '@fontsource/dm-sans/latin-500.css'
import '@fontsource/dm-sans/latin-700.css'
import './style.css'
import badge from './assets/badge.svg'
import {initialState,applyAction,score,CARRIED,fuelLeft,fuelOffer,maxRouteLength} from '../game/rules.js'
import {resolveTurn,settleTurn,replayTurns} from '../game/player-turn.js'
import {tutorial} from '../game/tutorial.js'
import {fuelRoute} from '../game/fuel-route.js'
import {esc,icon,btn,link,gallons,money,remixLabel} from './view.js'
import {cargoRack,describe,finishBanner,finishReason,pumpEstimate,shiftView,transitMap,turnChoices} from './shift.js'
import {onCourierParked} from './map.js'
import {bindMapHighlights,revealMapStop} from './map-highlights.js'
import {home,heading,playerInfo,standings,archive,archiveDay,rememberTutorialDelivery,rememberRankedCourier} from './dispatch.js'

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
    if(Array.isArray(stored)&&stored.length<=maxRouteLength(board))saved=restoreRoute(board,stored)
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
  return {board,mode,day,editId,editLabel:remixLabel(editLabel),...saved}
}
function makeRanked(data) {
  const {board,actions,day,difficulty,state,sequence}=data
  return {mode:'ranked',day,difficulty,board,state,sequence,actions,log:restoreRoute(board,actions).log}
}

const controls = '[data-action], [data-map-action]'
let lastPointerAction = null
const refreshMapHighlights=bindMapHighlights(content,()=>run && !run.state.terminal && !busy)

function rememberFocus(state=run?.state) {
  const el=document.activeElement
  if(!content.contains(el) || !el.matches(':focus-visible'))return null
  if(el.dataset.do==='guide' || el.dataset.do==='offer-route'){
    return {routeButton:{command:el.dataset.do,id:el.dataset.parcel,kind:el.dataset.kind}}
  }
  if(el.dataset.do)return {command:el.dataset.do}
  if(!el.matches(controls) || !run)return null
  const kind=el.hasAttribute('data-map-action')?'data-map-action':'data-action'
  const action=turnChoices(run.board,state)[Number(el.getAttribute(kind))]
  return action?{kind,action}:null
}

function positionKey(){return JSON.stringify([location.hash,run.actions])}

function rememberView(key,open) {
  if(!open && !history.state?.[key])return
  const entry={...history.state}
  if(open)entry[key]=positionKey()
  else delete entry[key]
  // The current stop stays usable if the embedding browser restricts history.
  try{history.replaceState(entry,'')}catch{/* Only reload persistence is optional. */}
}

function revealControl(target,keyboard) {
  if(!target)return
  if(keyboard)target.focus({preventScroll:true})
  const bounds=target.getBoundingClientRect()
  if(bounds.top<0 || bounds.bottom>innerHeight){
    const heading=target.closest('[data-pickup-options], .trip-rack, .trip-destinations, .trip-controls')?.getBoundingClientRect()
    if(heading && bounds.bottom-heading.top<innerHeight-16)window.scrollBy({top:heading.top-8,behavior:'instant'})
    else target.scrollIntoView({block:'center',behavior:'instant'})
  }
}

function routeButton(command,{id,kind}) {
  return content.querySelector(`button[data-do="${command}"][data-parcel="${CSS.escape(id)}"][data-kind="${CSS.escape(kind)}"]`)
}

function animateDrive(focus,feedback,revealChoices) {
  const stage=content.querySelector('.trip-playfield')
  const panel=stage.querySelector('.trip-controls')
  const map=stage.querySelector('.map-scroller')
  const {scrollTop,scrollLeft}=map
  refreshMapHighlights()
  map.outerHTML=transitMap(run,feedback)
  const moving=stage.querySelector('.map-scroller')
  moving.scrollTop=scrollTop
  moving.scrollLeft=scrollLeft
  panel.classList.add('is-driving')
  panel.querySelector('.trip-kicker').textContent='Driving from'
  panel.querySelector('.shift-sync').hidden=true
  const road=panel.querySelector('button.is-move[data-linked-stop="'+CSS.escape(run.state.node)+'"]')
  if(road){
    const duration=moving.querySelector('animateMotion')?.getAttribute('dur')
    if(duration)road.style.setProperty('--drive-duration',duration)
    road.classList.add('is-en-route')
    road.querySelector('.trip-place-name b').textContent='Driving to '+run.state.node
  }
  if(focus)panel.querySelector('[data-station-heading]').focus({preventScroll:true})
  for(const button of stage.querySelectorAll('button'))button.disabled=true
  for(const details of stage.querySelectorAll('details'))details.inert=true
  const previousFocus=document.activeElement
  const departureScroll=window.scrollY
  onCourierParked(stage,()=>{
    const stayed=document.activeElement===previousFocus && Math.abs(window.scrollY-departureScroll)<2
    busy=false
    drawShift({focus:stayed?focus:null,feedback:{...feedback,parked:true},revealChoices:stayed && revealChoices})
    announcer.textContent=feedback.announcement
  })
}

function drawShift({focus,feedback,revealChoices=false,driving=false}={}) {
  if(driving)return animateDrive(focus,feedback,revealChoices)
  const terminal=run.state.terminal
  if(terminal && !run.finishPhase){
    run.finishPhase=history.state?.crosstownResults===positionKey()?'results':'arrived'
  }
  if(!terminal)rememberView('crosstownResults',false)
  const open=[...content.querySelectorAll('details[open][id]')].map(d=>d.id)
  const previousMap=content.querySelector('.map-scroller')
  const left=previousMap?.scrollLeft||0, top=previousMap?.scrollTop||0
  content.innerHTML=shiftView(run,{notice,busy,confirm,zoom,feedback:feedback??run.finishFeedback,finishPhase:run.finishPhase})
  refreshMapHighlights(run.locatedStop)
  for(const id of open){const d=document.getElementById(id);if(d)d.open=true}
  const map=content.querySelector('.map-scroller')
  if(map && !terminal){map.scrollLeft=left;map.scrollTop=top}
  if(revealChoices && !terminal){
    const outcome=feedback?.action[0]!=='move' && content.querySelector('.trip-notification.is-fresh')
    revealControl(outcome || content.querySelector('[data-station-heading]'),Boolean(focus))
    return
  }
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
        stage.querySelector('.trip-rack').outerHTML=cargoRack(run,{finishPhase:'arrived',feedback:run.finishFeedback})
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
  }else if(focus?.routeButton){
    target=routeButton(focus.routeButton.command,focus.routeButton)
  }else if(focus?.picker){
    revealControl(content.querySelector('[data-pickup-heading]'),true)
    return
  }else if(focus?.slotLoad){
    revealControl(content.querySelector('[data-slot-load]'),true)
    return
  }else if(focus?.roads){
    revealControl(content.querySelector('[data-roads-heading]') ?? content.querySelector('[data-station-heading]'),true)
    return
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
    } else if(section==='fuel') {
      const board=day ? (await api(dayKey(day)+'/practice')).board : tutorial
      if(token!==revision)return
      run=makeLocal(fuelRoute(board),'fuel',{day,restartCompleted:previousSection==='daily'})
      drawShift()
    } else if(section==='daily') {
      let issue=''
      try{const info=await api('today');if(token!==revision)return;today=info;scheduleDate()}catch(error){if(token!==revision)return; today=null;issue=networkMessage(error)}
      content.innerHTML=home(today,issue)
    } else if(section==='privacy' || section==='terms') {
      content.innerHTML=playerInfo(section)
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

async function signIn() {
  if (!today?.open || today.authenticated) return
  if (globalThis.devvit?.context?.postId) {
    try {
      const {showLoginPrompt}=await import('@devvit/web/client')
      showLoginPrompt()
      return
    } catch { /* Older Reddit clients can use the account menu. */ }
  }
  const description=content.querySelector('#ranked-description')
  if(description){
    description.textContent='Open this post in Reddit and sign in from the account menu to play ranked.'
    announcer.textContent=description.textContent
  }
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
  let feedback,syncTimer,steps,driving=false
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
    run.pickupsOpen=false
    run.offerGuide=null
    run.log.push(...restoreRoute(run.board,steps,prev).log)
    const points=score(run.board,run.state)
    const gain=points-score(run.board,prev)
    if(run.mode==='tutorial' && gain>0)rememberTutorialDelivery()
    if(run.guide && !run.board.parcels.some((p,i)=>p.id===run.guide.id && run.state.status[i]===CARRIED))delete run.guide
    const delivered=steps.filter(a=>a[0]==='drop').flatMap(a=>a.slice(1))
    const payment=gain+(action[0]==='refuel'?Number(action[1])*run.board.fuel.price:0)
    feedback={action,actions:steps,from:prev,to:run.state,gain,payment}
    const outcome=run.state.terminal ? (payment?'Shift complete.':'Shift complete. '+finishReason(run)) :
      'At '+run.state.node+'. '+gallons(fuelLeft(run.board,run.state))+' left in the tank.'
    const announcement=text+'. '+(delivered.length?'Delivered '+delivered.join(' and ')+' at '+run.state.node+' for '+money(payment)+'. ':'')+
      outcome+(run.board.fuel?' Balance ':' Total earnings ')+money(points)+'.'
    const animateDrive=action[0]==='move' && !matchMedia('(prefers-reduced-motion: reduce)').matches
    if(run.state.terminal){
      run.finishPhase=animateDrive?'driving':'arrived'
      run.finishFeedback={...feedback,announcement}
      zoom=false
    }else if(animateDrive){
      driving=true
      feedback.announcement=announcement
    }
    announcer.textContent=animateDrive?'Driving to '+run.state.node+'.':announcement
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
      busy=driving;content.removeAttribute('aria-busy')
      if(feedback && lastPointerAction)lastPointerAction.time=performance.now()
      const keptFocus=document.activeElement===initialFocus
      if(run)drawShift({focus:keptFocus?focus:rememberFocus(prev),feedback,driving,revealChoices:keptFocus && Boolean(feedback)})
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
  if(cmd==='sign-in')return void signIn()
  if(cmd==='start')return void startRanked()
  if(cmd==='retry')return void navigate()
  if(!run)return
  const focus=rememberFocus()
  const index=el.dataset.action??el.dataset.mapAction
  const action=index===undefined?null:turnChoices(run.board,run.state)[Number(index)]
  const cargoCommand=cmd==='choose-roads' || cmd==='open-pickups'
  // A tap can replace the control under the finger, including when arrival
  // scrolls the cargo buttons into view. A second tap must not choose for it.
  if(action || cmd){
    if(event.type==='click' && event.detail>0){
      const signature=cmd||JSON.stringify(action)
      const {clientX:x,clientY:y}=event
      const time=performance.now(),last=lastPointerAction
      if(cmd==='buy-fuel' && last?.signature===cmd && time-last.time<450 && Math.hypot(x-last.x,y-last.y)<16)return
      const freeReturn=cmd==='return-from-locate' && last?.signature==='locate-stop'
      if(last && !freeReturn && time-last.time<450 && Math.hypot(x-last.x,y-last.y)<16 && last.signature!==signature &&
        (last.mapMove || event.pointerType==='touch' || event.detail>1))return
      lastPointerAction={x,y,time,signature,mapMove:el.hasAttribute('data-map-action') && action?.[0]==='move'}
    }else{lastPointerAction=null}
  }
  if(cmd==='locate-stop' && !run.state.terminal){
    const stop=el.dataset.linkedStop
    if(!run.board.nodes.includes(stop))return
    run.locatedStop=stop
    run.locatorId=el.id
    drawShift()
    content.querySelector('[data-do="return-from-locate"]').focus({preventScroll:true})
    revealMapStop(content,stop)
    announcer.textContent=stop+' highlighted on the city map.'
    return
  }
  if(cmd==='zoom'){
    zoom=!zoom
    drawShift({focus})
    if(run.locatedStop)revealMapStop(content,run.locatedStop)
    return
  }
  if(run.locatedStop){
    const sourceId=run.locatorId
    delete run.locatedStop
    delete run.locatorId
    if(cmd==='return-from-locate'){
      drawShift()
      revealControl(document.getElementById(sourceId),true)
      announcer.textContent=''
      return
    }
    if(cmd==='show-offer-map' || cmd==='see-roads-on-map')drawShift()
  }
  if(cargoCommand && !run.state.terminal){
    const open=cmd==='open-pickups'
    if(open && turnChoices(run.board,run.state).filter(([kind])=>kind==='pick').length<2)return
    if(!open && !run.pickupsOpen)return
    run.pickupsOpen=open
    run.offerGuide=null
    confirm=false
    drawShift({focus:open?{picker:true}:event.key==='Escape'?{slotLoad:true}:{roads:true}})
    return
  }
  if(cmd==='view-results' && run.state.terminal && run.finishPhase==='arrived'){
    run.finishPhase='results'
    rememberView('crosstownResults',true)
    announcer.textContent=''
    drawShift({focus:{receipt:true}})
    return
  }
  if(cmd==='guide' && !run.state.terminal){
    const {parcel:id,kind}=el.dataset
    run.offerGuide=null
    run.guide=run.guide?.id===id && run.guide.kind===kind ? null : {id,kind}
    drawShift({focus})
    const preview=content.querySelector('.trip-route-preview')
    announcer.textContent=preview ? preview.dataset.announcement : 'Route hidden.'
    return
  }
  if(cmd==='close-guide'){
    const guide=run.guide
    run.guide=null
    drawShift({focus:focus&&guide?{routeButton:{command:'guide',...guide}}:null})
    announcer.textContent='Route hidden.'
    return
  }
  if(cmd==='offer-route' && !run.state.terminal){
    const {parcel:id,kind}=el.dataset
    run.offerGuide=run.offerGuide?.id===id && run.offerGuide.kind===kind ? null : {id,kind}
    run.guide=null
    drawShift({focus})
    const path=content.querySelector('.trip-offer-path')
    announcer.textContent=path?.dataset.announcement || (run.offerGuide?'Parcel route shown on the map.':'Route hidden.')
    return
  }
  if(cmd==='see-roads-on-map' || (cmd==='show-offer-map' && run.offerGuide)){
    if(cmd==='see-roads-on-map' && run.offerGuide){
      run.offerGuide=null
      drawShift()
    }
    const map=content.querySelector('.trip-board')
    map.focus({preventScroll:true})
    map.scrollIntoView({block:'start',behavior:'instant'})
    return
  }
  if(cmd==='back-to-roads'){
    revealControl(content.querySelector('[data-roads-heading]'),true)
    return
  }
  if(cmd==='return-to-offer' && run.offerGuide){
    revealControl(routeButton('offer-route',run.offerGuide),true)
    return
  }
  if(cmd==='restart'&&run.mode!=='ranked'){
    run.pickupsOpen=false
    run.offerGuide=null
    Object.assign(run,newLocalRoute(run.board))
    delete run.finishPhase
    delete run.finishFeedback
    run.guide=null;notice='';confirm=false;saveLocal(run.actions);drawShift({focus:focus?{first:true}:null});window.scrollTo(0,0);return
  }
  if(cmd==='publish')return void publish()
  if(cmd==='buy-fuel'){
    const amount=Number(content.querySelector('#pump-gallons')?.value)
    if(Number.isInteger(amount) && amount>0 && amount<=fuelOffer(run.board,run.state))
      void takeAction(['refuel',String(amount)],focus)
    return
  }
  if(cmd==='confirm-finish')return void takeAction(['finish'],focus)
  if(cmd==='cancel-finish'){confirm=false;drawShift({focus:{kind:'data-action',action:['finish']}});return}
  if(action && !run.state.terminal){
    if(run.pickupsOpen && !el.closest('[data-pickup-options]'))return
    if(action[0]==='finish'){confirm=true;drawShift({focus:{command:'cancel-finish'}});return}
    void takeAction(action,focus)
  }
}

content.addEventListener('input',event=>{
  if(event.target.id!=='pump-gallons' || busy || !run?.board.fuel)return
  const amount=Number(event.target.value)
  const pump=event.target.closest('.trip-pump')
  pump.querySelector('[data-pump-amount]').textContent=gallons(amount)
  pump.querySelector('#pump-effect').textContent=pumpEstimate(run.board,run.state,amount,Number(pump.dataset.fuelNeeded),pump.dataset.fuelTarget)
  pump.querySelector('[data-do="buy-fuel"]').innerHTML=icon('fuel')+'Buy '+gallons(amount)+' for '+money(amount*run.board.fuel.price)
})
content.addEventListener('click',event=>handle(event.target.closest('[data-do],'+controls),event))
content.addEventListener('toggle',event=>{
  const details=event.target
  if(busy || !run?.offerGuide || details.open || !details.matches('.trip-single-estimate,.trip-offer-alternative'))return
  if(!details.contains(routeButton('offer-route',run.offerGuide)))return
  const restoreFocus=details.querySelector('summary')===document.activeElement
  run.offerGuide=null
  drawShift()
  if(restoreFocus)document.getElementById(details.id)?.querySelector('summary')?.focus({preventScroll:true})
  announcer.textContent='Route hidden.'
},true)
content.addEventListener('keydown',event=>{
  if(event.key==='Escape' && run?.locatedStop && !busy){
    event.preventDefault()
    handle(content.querySelector('[data-do="return-from-locate"]'),event)
    return
  }
  if(event.key==='Escape' && run?.pickupsOpen && !busy){
    event.preventDefault()
    handle(content.querySelector('[data-do="choose-roads"]'),event)
    return
  }
  if(event.key==='Escape' && confirm && !busy){
    event.preventDefault()
    handle(content.querySelector('[data-do="cancel-finish"]'),event)
    return
  }
  if(!['Enter',' '].includes(event.key) || !event.target.matches(controls+', [data-do]'))return
  if(event.repeat){event.preventDefault();return}
  if(event.target.hasAttribute('data-map-action')){event.preventDefault();handle(event.target,event)}
})

window.addEventListener('resize',()=>{
  if(run?.locatedStop && content.querySelector('[data-location-note]'))revealMapStop(content,run.locatedStop)
})
document.querySelector('.skip').addEventListener('click',event=>{event.preventDefault();content.focus()})
window.addEventListener('hashchange',navigate)
void navigate()
