import {btn,link,dateLabel,difficultyName,esc,icon} from './view.js'
import cover from './assets/dispatch.webp'
import './dispatch.css'

const primary = 'button dispatch-button dispatch-primary'
const secondary = 'button dispatch-button dispatch-secondary'
const localDate = (day, options) => new Intl.DateTimeFormat('en-US', {timeZone:'UTC', ...options}).format(new Date(day+'T12:00:00Z'))

function dateStamp(day) {
  if (!day) return '<span class="dispatch-stamp no-date" aria-hidden="true">'+icon('calendar')+'</span>'
  return '<span class="dispatch-stamp" aria-hidden="true"><small>'+localDate(day,{month:'short'})+'</small><strong>'+localDate(day,{day:'2-digit'})+'</strong></span>'
}

function dailyTicket(today) {
  if (!today) return {
    title:'Dispatch offline', message:'Try reconnecting, or drive the tutorial while dispatch is offline.',
    actions:btn('retry','Reconnect',primary,'reset')+link('#tutorial','Learn to play',secondary,'book')
  }
  if (!today.open || !today.authenticated) return {
    title:today.open?'Guest shift':'Daily shift unavailable',
    message:today.open?'Sign in on Reddit to take your ranked shift. The tutorial and past shifts are open to everyone.':'Today’s map is unavailable. Drive the tutorial or choose a past shift from the archive.',
    actions:link('#tutorial','Start tutorial',primary,'book')+link('#archive','Shift archive',secondary,'archive')
  }
  const ranked = today.attempt
  if (ranked?.terminal) return {
    title:'Ranked shift complete', message:'You banked '+ranked.points+' official points. Try a different route in practice.',
    actions:link('#practice/'+today.day,'Play in practice',primary,'reset')+link('#standings/'+today.day,'Daily standings',secondary,'trophy')
  }
  return {
    title:ranked?'Shift in progress':'Today’s ranked shift',
    message:ranked?'Your last confirmed move is saved. Resume your route before midnight UTC.':'Starting uses your one ranked attempt for today. Finish before midnight UTC.',
    actions:btn('start',ranked?'Resume ranked shift':'Start ranked shift',primary,'arrow')+link('#tutorial','Learn to play',secondary,'book')
  }
}

export function home(today,notice) {
  const ticket = dailyTicket(today)
  const tips = [
    ['box','Two cargo slots','Start with one parcel aboard. Choose what fills the other slot.'],
    ['pin','Choose your next stop','Pick a place by name to drive there, or stay for one tick.'],
    ['signal','Catch the green','At a traffic light, enter the crossing on a green tick.']
  ]
  return '<div class="dispatch-home">'+
    (notice?'<p class="dispatch-notice" role="alert">'+esc(notice)+'</p>':'')+
    '<section class="dispatch-stage" aria-labelledby="dispatch-title">'+
    '<div class="dispatch-scene"><img class="dispatch-art" src="'+cover+'" alt="" fetchpriority="high">'+
    '<div class="dispatch-billing"><p class="dispatch-kicker"><span></span>Daily courier puzzle</p>'+
    '<h1 id="dispatch-title" class="dispatch-title">Crosstown <em>Rush</em></h1>'+
    '<p class="dispatch-goal">Deliver parcels and score before your shift ends.</p></div></div>'+
    '<div class="dispatch-ticket"><div class="dispatch-ticket-info">'+dateStamp(today?.day)+
    '<div class="dispatch-ticket-copy">'+(today?'<p class="dispatch-dateline"><time datetime="'+esc(today.day)+'">'+esc(dateLabel(today.day))+'</time>'+(today.open&&today.difficulty?' <span>· '+esc(difficultyName(today.difficulty))+'</span>':'')+'</p>':'')+
    '<h2>'+ticket.title+'</h2><p>'+esc(ticket.message)+'</p></div></div>'+
    '<div class="dispatch-actions">'+ticket.actions+'</div></div></section>'+
    '<ul class="dispatch-tips" aria-label="How to play">'+tips.map(([mark,title,body])=>
      '<li><span class="dispatch-tip-icon">'+icon(mark)+'</span><div><h2>'+title+'</h2><p>'+body+'</p></div></li>').join('')+
    '</ul></div>'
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
    : empty('trophy','No ranked shifts yet','The first courier to finish will appear here.')
  return '<table class="ledger-scores"><thead><tr><th scope="col">Place</th><th scope="col">Courier</th><th scope="col">Points</th></tr></thead><tbody>'+
    data.rows.map(row=>'<tr><td><span class="ledger-rank rank-'+(row.rank<4?row.rank:'other')+'">'+esc(row.rank)+'</span></td><td>'+esc(row.name)+'</td><td>'+esc(row.points)+'</td></tr>').join('')+'</tbody></table>'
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
  return '<div class="dispatch-ledger">'+heading('Daily standings',dateLabel(day),'trophy')+
    (day<today&&!data.final?provisional():'')+
    (data.mine?'<aside class="ledger-personal">'+icon('flag')+'<div><p>Your shift</p><strong>Place '+data.mine.rank+' · '+data.mine.points+' points</strong></div></aside>':'')+
    panel('Ranked couriers','<span>'+data.total+' '+(data.total===1?'result':'results')+'</span>',table(data)+pages(data,offset=>'#standings/'+day+'/'+offset,25))+
    '<p class="ledger-note">'+icon('trophy')+'Equal points share a place. Only your first shift counts.</p></div>'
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
    '<a href="#bonus/'+esc(day)+'/'+encodeURIComponent(item.id)+'"><span class="ledger-list-icon">'+icon('road')+'</span><div><strong>'+esc(item.label)+'</strong><small>By '+esc(item.author)+'</small></div>'+icon('arrow')+'</a>').join('')+'</div>':
    '<p class="ledger-description">'+(remixes.total?'No bonus maps on this page.':'No remixes have been published for this city yet.')+'</p>'
  const edits=choices?'<p class="ledger-description">Your top-three finish earned you a remix. Choose one change, drive your route and publish it for other couriers.</p><div class="ledger-list">'+remixes.edits.map(e=>
    '<a href="#author/'+esc(day)+'/'+encodeURIComponent(e.id)+'"><span class="ledger-list-icon">'+icon('layers')+'</span><strong>'+esc(e.label)+'</strong>'+icon('arrow')+'</a>').join('')+'</div>':''
  return '<div class="dispatch-ledger">'+link('#archive','All past shifts','ledger-back','left')+
    heading('Archived shift',dateLabel(day),'archive')+
    '<section class="ledger-original"><div><h2>Original city</h2><p>Drive this daily map again in practice.</p></div><div class="ledger-actions">'+
      link('#practice/'+day,'Play original',primary,'arrow')+link('#standings/'+day,remixes.final?'Final standings':'View standings',secondary,'trophy')+'</div></section>'+
    (remixes.final?'':provisional())+
    panel('Winner’s remixes','<span>'+remixes.total+' '+(remixes.total===1?'map':'maps')+'</span>',remixed+pages(remixes,offset=>'#archive/'+day+'/'+offset,25))+
    (choices?panel('Make your remix','',edits):'')+'</div>'
}
