import {btn,link,dateLabel,difficultyName,esc,icon} from './view.js'
import cover from './assets/dispatch.webp'

export function home(today,notice) {
  const ranked=today?.attempt
  const primary=!today ? btn('retry','Reconnect','button primary','reset') :
    !today.open||!today.authenticated ? link('#tutorial','Start tutorial','button primary','book') :
    ranked?.terminal ? link('#practice/'+today.day,'Play in practice','button primary','reset') :
    btn('start',ranked?'Resume ranked shift':'Start ranked shift','button primary','arrow')
  const sub=!today?'Daily dispatch could not connect. You can still play the tutorial.':!today.open?'There is no prepared shift today. The tutorial and archived maps are available.':
    !today.authenticated?'Sign in on Reddit for your ranked shift. You can play the tutorial and archived maps as a guest.':
    ranked?.terminal?'Your official score is '+ranked.points+' points. Drive another route in practice or see how your shift ranks.':
    ranked?'Your van is where you left it. Continue from your last confirmed move.':'Load two cargo slots, catch the green and deliver as much as you can. One city and one ranked attempt each day.'
  return '<div class="page home"><div class="edition"><span>'+icon('calendar')+'Daily dispatch</span><span>'+esc(today?dateLabel(today.day):'Connection unavailable')+'</span></div>'+
    (notice?'<div class="notice" role="alert">'+esc(notice)+'</div>':'')+
    '<section class="hero"><div class="hero-copy"><div class="eyebrow"><i class="swatch"></i>Daily courier puzzle</div><h1>Crosstown<br><i>Rush</i></h1><p>'+esc(sub)+'</p><div class="hero-actions">'+primary+
    (ranked?.terminal?link('#standings/'+today.day,'Daily standings','button secondary','trophy'):today?.open&&today.authenticated||!today?link('#tutorial','Learn to play','button secondary','book'):'')+'</div></div>'+
    '<div class="poster"><img src="'+cover+'" alt="An orange delivery van drives past waterfront shops toward the Crosstown skyline." fetchpriority="high"></div></section>'+
    '<section class="handbook"><div class="section-rule"><h2>Courier handbook</h2><span></span>'+link('#tutorial','Play tutorial','inline-link','arrow')+'</div><div class="lessons">'+
    [['box','Pack the van','You start with one package on board. Keep a slot free when a better job lies ahead.'],['signal','Read the lights','Roads and stops cost ticks. Reading the map takes as long as you need.'],['trophy','Earn your place','Full and partial deliveries pay once. Your first shift sets your official score.']].map(([ic,title,text])=>'<article><div class="lesson-icon">'+icon(ic)+'</div><div><h3>'+title+'</h3><p>'+text+'</p></div></article>').join('')+'</div></section></div>'
}

export function heading(title,caption,ic) {
  return '<div class="section-title"><div><div class="eyebrow">'+icon(ic)+esc(caption)+'</div><h1>'+esc(title)+'</h1></div></div>'
}

export function table(data) {
  if(!data.rows.length) return '<div class="empty">'+icon('trophy')+'<h3>No ranked shifts yet</h3><p>Completed official runs appear here.</p></div>'
  return '<table class="scores"><thead><tr><th scope="col">Place</th><th scope="col">Courier</th><th scope="col">Points</th></tr></thead><tbody>'+
    data.rows.map(row=>'<tr><td>'+row.rank+'</td><td>'+esc(row.name)+'</td><td>'+row.points+'</td></tr>').join('')+'</tbody></table>'
}

export function pages(data,href,size) {
  if(data.total<=size) return ''
  const from=data.offset
  return '<nav class="pages" aria-label="Results pages">'+
    (from?link(href(Math.max(0,from-size)),'Previous','button outline','left'):'')+
    '<span>'+(from+1)+'–'+Math.min(from+size,data.total)+' of '+data.total+'</span>'+
    (from+size<data.total?link(href(from+size),'Next','button outline','arrow'):'')+'</nav>'
}

function provisional() {
  return '<div class="verification">'+icon('clock')+'<span><b>Verifying final results</b><br>On-time finishes are being checked. Remix invitations unlock when verification ends.</span>'+btn('retry','Refresh','button outline','reset')+'</div>'
}

export function standings(day,data,today) {
  return '<div class="page read-page">'+heading('Daily standings',dateLabel(day),'trophy')+
    (day<today&&!data.final?provisional():'')+
    (data.mine?'<div class="your-result">'+icon('flag')+'<b>Your shift</b><span>Place '+data.mine.rank+' · '+data.mine.points+' points</span></div>':'')+
    '<section class="pane"><div class="pane-head"><h2>Ranked couriers</h2><span>'+data.total+' '+(data.total===1?'result':'results')+'</span></div>'+table(data)+pages(data,offset=>'#standings/'+day+'/'+offset,25)+'</section>'+
    '<p class="footnote">Equal points share a place. Each courier’s first shift counts once.</p></div>'
}

export function archive(data) {
  return '<div class="page read-page">'+heading('Shift archive','Past dispatches','archive')+
    '<section class="pane"><div class="pane-head"><h2>Closed shifts</h2><span>'+data.total+' '+(data.total===1?'day':'days')+'</span></div>'+
    (!data.days.length?'<div class="empty">'+icon('archive')+'<h3>The archive opens after the first daily closes</h3><p>Come back to replay that city and see its final standings.</p>'+link('#daily','Today’s dispatch','button outline','arrow')+'</div>':
    '<div class="archive-list">'+data.days.map(d=>'<a href="#archive/'+esc(d.day)+'"><div><strong>'+esc(dateLabel(d.day,true))+'</strong><small>'+esc(difficultyName(d.difficulty))+' shift</small></div>'+icon('arrow')+'</a>').join('')+'</div>')+
    pages(data,offset=>'#archive/page/'+offset,20)+'</section></div>'
}

export function archiveDay(day,remixes) {
  return '<div class="page read-page">'+link('#archive','All past shifts','inline-link','left')+
    heading('Archived shift',dateLabel(day),'archive')+
    '<section class="archive-hero"><div><h2>Original city</h2><p>Drive the map as it opened on this date.'+(remixes.final?' Its official results are final.':'')+'</p></div><div>'+
    link('#practice/'+day,'Play original','button primary','arrow')+link('#standings/'+day,remixes.final?'Final standings':'View standings','button outline','trophy')+'</div></section>'+
    (!remixes.final?provisional():'')+
    '<section class="pane"><div class="pane-head"><h2>'+icon('layers')+'Winner’s remixes</h2></div>'+
    (remixes.items.length?'<div class="archive-list">'+remixes.items.map(item=>'<a href="#bonus/'+esc(day)+'/'+encodeURIComponent(item.id)+'"><div><strong>'+esc(item.label)+'</strong><small>By '+esc(item.author)+'</small></div>'+icon('arrow')+'</a>').join('')+'</div>':
    '<div class="empty compact"><p>No bonus maps on this page.</p></div>')+pages(remixes,offset=>'#archive/'+day+'/'+offset,25)+'</section>'+
    (remixes.eligible&&remixes.edits.length?'<section class="pane workshop"><div class="pane-head"><h2>'+icon('layers')+'Make your remix</h2></div><p>Your top-three finish gives you one edit. Choose a change, play it through and publish your route with the new map.</p><div class="archive-list">'+remixes.edits.map(e=>'<a href="#author/'+esc(day)+'/'+encodeURIComponent(e.id)+'"><strong>'+esc(e.label)+'</strong>'+icon('arrow')+'</a>').join('')+'</div></section>':'')+'</div>'
}
