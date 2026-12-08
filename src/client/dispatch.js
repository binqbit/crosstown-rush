import {btn,link,dateLabel,difficultyName,esc,icon,money,remixLabel} from './view.js'
import {tutorial} from '../game/tutorial.js'
import cover from './assets/dispatch.webp'
import privacy from '../../docs/privacy.md?raw'
import terms from '../../docs/terms.md?raw'
import './dispatch.css'

const primary = 'button dispatch-button dispatch-primary'
const secondary = 'button dispatch-button dispatch-secondary'
const localDate = (day, options) => new Intl.DateTimeFormat('en-US', {timeZone:'UTC', ...options}).format(new Date(day+'T12:00:00Z'))

function dateStamp(day) {
  if (!day) return '<span class="dispatch-stamp no-date" aria-hidden="true">'+icon('calendar')+'</span>'
  return '<span class="dispatch-stamp" aria-hidden="true"><small>'+localDate(day,{month:'short'})+'</small><strong>'+localDate(day,{day:'2-digit'})+'</strong></span>'
}

const trainingKey = 'crosstown/tutorial-delivered/v1'
const rankedKey = 'crosstown/played-ranked/v1'
let hasPlayed = false
function rememberPlay(key) {
  hasPlayed = true
  try { localStorage.setItem(key,'1') } catch { /* The current session still remembers. */ }
}
export const rememberTutorialDelivery = () => rememberPlay(trainingKey)
export const rememberRankedCourier = () => rememberPlay(rankedKey)
function experiencedCourier() {
  if (hasPlayed) return true
  try { return localStorage.getItem(trainingKey)==='1' || localStorage.getItem(rankedKey)==='1' }
  catch { return false }
}

function dailyTicket(today, featured) {
  const style = featured ? primary : secondary
  if (!today) return {
    title:'Dispatch offline', message:'Reconnect to open today’s city.',
    actions:btn('retry','Reconnect',style,'reset')
  }
  if (!today.open) return {
    title:'Daily shift unavailable', message:'Explore a previous city while today’s shift is unavailable.',
    actions:link('#archive','Explore the archive',style,'archive')
  }
  if (!today.authenticated) return {
    title:'Today’s ranked shift', message:'Sign in to save your shift and compete in today’s standings.',
    actions:btn('sign-in','Sign in with Reddit',style,'arrow')
  }
  const ranked = today.attempt
  if (ranked?.terminal) return {
    title:'Ranked shift complete', message:'Your ranked earnings are '+money(ranked.points)+'. Try another route in practice to see what it pays.',
    actions:link('#practice/'+today.day,'Play in practice',style,'reset')+link('#standings/'+today.day,'Daily standings','dispatch-text-link','trophy')
  }
  return {
    title:ranked?'Your shift in progress':'Today’s ranked shift',
    message:ranked?'Your moves are saved. Finish by midnight UTC to enter the standings.':'Starting uses your one ranked attempt. Finish by midnight UTC to post earnings and unlock practice.',
    actions:btn('start',ranked?'Resume ranked shift':'Start ranked shift',style,'arrow')
  }
}

function lessonTicket(featured) {
  if (!featured) return '<section class="dispatch-stub" aria-labelledby="lesson-title">'+
    '<span class="dispatch-stub-icon" aria-hidden="true">'+icon('book')+'</span>'+
    '<div class="dispatch-ticket-copy"><h2 id="lesson-title">Driving lesson</h2><p>Practice deliveries on a separate map.</p></div>'+
    '<div>'+link('#tutorial','Play tutorial',secondary,'arrow')+link('#fuel','Try fuel & deliveries','dispatch-text-link','fuel')+'</div></section>'
  const parcel = tutorial.parcels[0]
  return '<section class="dispatch-job" aria-labelledby="lesson-title">'+
    '<p class="dispatch-section-label">'+icon('box')+'Driving lesson</p>'+
    '<h2 id="lesson-title">Make your first delivery</h2>'+
    '<p class="dispatch-job-copy">Parcel A is already in your van. Choose <strong>Drive to Market</strong> for your first move. Exchange pays you when you arrive with A.</p>'+
    '<ol class="dispatch-route" aria-label="Tutorial delivery route">'+
      '<li><span class="dispatch-route-mark">'+icon('van')+'</span><span><b>'+esc(tutorial.start)+'</b><small>A on board</small></span></li>'+
      '<li><span class="dispatch-route-mark">'+icon('pin')+'</span><span><b>Market</b><small>First stop</small></span></li>'+
      '<li><span class="dispatch-route-mark">'+icon('flag')+'</span><span><b>'+esc(parcel.drop)+'</b><small>Auto-deliver · '+money(parcel.value)+'</small></span></li></ol>'+
    '<div class="dispatch-job-actions">'+link('#tutorial','Play tutorial',primary,'arrow')+
    link('#fuel','Try fuel & deliveries','dispatch-text-link','fuel')+'</div></section>'
}

function rankedTicket(today, featured) {
  const ticket = dailyTicket(today,featured)
  const date = today ? '<p class="dispatch-dateline"><time datetime="'+esc(today.day)+'">'+esc(dateLabel(today.day,false))+'</time>'+
    (today.open&&today.difficulty?' <span>· '+esc(difficultyName(today.difficulty))+'</span>':'')+'</p>' : ''
  return '<section class="'+(featured?'dispatch-job is-ranked':'dispatch-stub')+'" aria-labelledby="ranked-title">'+
    (featured?'':dateStamp(today?.day))+'<div class="dispatch-ticket-copy">'+date+'<h2 id="ranked-title">'+ticket.title+'</h2>'+
    '<p id="ranked-description">'+esc(ticket.message)+'</p></div><div class="dispatch-rank-actions">'+ticket.actions+'</div></section>'
}

export function home(today,notice) {
  const rankedFirst = today?.open && today.authenticated && (today.attempt || experiencedCourier())
  return '<div class="dispatch-home">'+
    (notice?'<p class="dispatch-notice" role="alert">'+esc(notice)+'</p>':'')+
    '<div class="dispatch-stage"><div class="dispatch-scene"><img class="dispatch-art" src="'+cover+'" alt="" fetchpriority="high">'+
    '<div class="dispatch-billing"><p class="dispatch-kicker"><span></span>Daily courier puzzle</p>'+
    '<h1 id="dispatch-title" class="dispatch-title">Crosstown <em>Rush</em></h1>'+
    '<p class="dispatch-goal">Pick up parcels, plan your fuel stops and finish with the most money.</p></div></div>'+
    '<div class="dispatch-orders">'+(rankedFirst?rankedTicket(today,true)+lessonTicket(false):lessonTicket(true)+rankedTicket(today,false))+'</div></div>'+
    '<footer class="dispatch-info-links"><a href="#privacy">Privacy policy</a><a href="#terms">Terms of play</a></footer></div>'
}

export function playerInfo(section) {
  const [title,...paragraphs] = (section==='privacy'?privacy:terms).trim().split(/\r?\n\s*\r?\n/)
  return '<article class="dispatch-ledger player-info">'+heading(title.replace(/^# /,''),'Crosstown Rush','book')+
    link('#daily','Back to daily shift','ledger-back','left')+
    paragraphs.map(text=>'<p>'+esc(text)+'</p>').join('')+'</article>'
}

export function heading(title,caption,ic) {
  return '<header class="ledger-heading"><span class="ledger-emblem" aria-hidden="true">'+icon(ic)+'</span><div><p class="ledger-caption">'+esc(caption)+'</p><h1>'+esc(title)+'</h1></div></header>'
}

function panel(title, extras, body) {
  return '<section class="ledger-panel"><header><h2>'+title+'</h2>'+extras+'</header>'+body+'</section>'
}

function empty(mark,title,description,action='') {
  return '<div class="ledger-empty">'+icon(mark)+'<h3>'+title+'</h3><p>'+description+'</p>'+action+'</div>'
}

export function table(data) {
  if (!data.rows.length) return data.total
    ? empty('trophy','No scores on this page','Use the page controls to see the ranked couriers.')
    : data.final ? empty('trophy','No ranked finishes','This day is closed and has no recorded results.')
    : empty('trophy','No ranked finishes yet','Completed ranked shifts appear here.')
  return '<table class="ledger-scores"><thead><tr><th scope="col">Place</th><th scope="col">Courier</th><th scope="col">Earnings</th></tr></thead><tbody>'+
    data.rows.map(row=>'<tr><td><span class="ledger-rank rank-'+(row.rank<4?row.rank:'other')+'">'+esc(row.rank)+'</span></td><td>'+esc(row.name)+'</td><td>'+esc(money(row.points))+'</td></tr>').join('')+'</tbody></table>'
}

export function pages(data,href,size) {
  const from=data.offset
  if (!data.total || (data.total<=size && !from)) return ''
  const lastPage=Math.floor((data.total-1)/size)*size
  return '<nav class="ledger-pages" aria-label="Results pages">'+
    (from?link(href(Math.min(lastPage,Math.max(0,from-size))),'Previous',secondary,'left'):'')+
    '<span>'+(from>=data.total?'End of list':(from+1)+'–'+Math.min(from+size,data.total)+' of '+data.total)+'</span>'+
    (from+size<data.total?link(href(from+size),'Next',secondary,'arrow'):'')+'</nav>'
}

function provisional() {
  return '<div class="ledger-status">'+icon('clock')+'<div><strong>Verifying final results</strong><p>Remix invitations open once all on-time finishes are checked.</p></div>'+btn('retry','Refresh',secondary,'reset')+'</div>'
}

export function standings(day,data,today) {
  const closed = day < today
  const winner = data.final && data.mine?.rank <= 3
  return '<div class="dispatch-ledger">'+heading('Daily standings',dateLabel(day),'trophy')+
    (closed && !winner ? link('#archive/'+day,'Original city and remixes','ledger-back','left') : '')+
    (closed&&!data.final?provisional():'')+
    (data.mine?'<aside class="ledger-personal">'+icon('flag')+'<div><p>Your ranked shift</p><strong>Place '+data.mine.rank+' · '+esc(money(data.mine.points))+'</strong>'+
      (winner?'<span>Your place earned a remix of this city.</span>':'')+'</div>'+
      (winner?link('#archive/'+day,'View city and remixes',secondary,'layers'):'')+'</aside>':'')+
    panel('Ranked couriers','<span>'+data.total+' '+(data.total===1?'result':'results')+'</span>',table(data)+pages(data,offset=>'#standings/'+day+'/'+offset,25))+
    '<p class="ledger-note">'+icon('trophy')+'Your final balance determines your place. Equal balances share a place.'+
      (closed?'':' Everyone in the final top three can make a remix of this city.')+'</p></div>'
}

export function archive(data) {
  const body = data.days.length?'<div class="ledger-list">'+data.days.map(d=>
    '<a href="#archive/'+esc(d.day)+'">'+dateStamp(d.day)+'<div><strong>'+esc(dateLabel(d.day,true))+'</strong><small>'+esc(difficultyName(d.difficulty))+' shift</small></div>'+icon('arrow')+'</a>').join('')+'</div>':
    data.total?empty('archive','No shifts on this page','Use the page controls to visit earlier shifts.'):
      empty('archive','No archived shifts yet','Once a daily closes, you can replay its city and explore its remixes here.',link('#daily','Today’s dispatch',secondary,'arrow'))
  return '<div class="dispatch-ledger">'+heading('Shift archive','Past dispatches','archive')+
    panel('Closed shifts','<span>'+data.total+' '+(data.total===1?'day':'days')+'</span>',body+pages(data,offset=>'#archive/page/'+offset,20))+'</div>'
}

export function archiveDay(day,remixes) {
  const choices=remixes.eligible && remixes.edits.length
  const remixed=remixes.items.length?'<div class="ledger-list">'+remixes.items.map(item=>
    '<a href="#bonus/'+esc(day)+'/'+encodeURIComponent(item.id)+'"><span class="ledger-list-icon">'+icon('road')+'</span><div><strong>'+esc(remixLabel(item.label))+'</strong><small>By '+esc(item.author)+'</small></div>'+icon('arrow')+'</a>').join('')+'</div>':
    '<p class="ledger-description">'+(remixes.total?'No bonus maps on this page.':'No remixes have been published for this city yet.')+'</p>'
  const edits=choices?'<p class="ledger-description">Choose one change to try. Make a paid delivery and finish the shift to publish your version for other couriers.</p><div class="ledger-list">'+remixes.edits.map(e=>
    '<a href="#author/'+esc(day)+'/'+encodeURIComponent(e.id)+'"><span class="ledger-list-icon">'+icon('layers')+'</span><strong>'+esc(remixLabel(e.label))+'</strong>'+icon('arrow')+'</a>').join('')+'</div>':''
  return '<div class="dispatch-ledger">'+link('#archive','All past shifts','ledger-back','left')+
    heading('Archived shift',dateLabel(day),'archive')+
    '<section class="ledger-original"><div><h2>Original city</h2><p>Replay in practice. The daily standings keep the original ranked earnings.</p></div><div class="ledger-actions">'+
      link('#practice/'+day,'Play original',primary,'arrow')+link('#standings/'+day,remixes.final?'Final standings':'View standings',secondary,'trophy')+'</div></section>'+
    (remixes.final?'':provisional())+
    (choices?panel('Make your remix','',edits):'')+
    panel('Winners’ remixes','<span>'+remixes.total+' '+(remixes.total===1?'map':'maps')+'</span>',remixed+pages(remixes,offset=>'#archive/'+day+'/'+offset,25))+'</div>'
}
