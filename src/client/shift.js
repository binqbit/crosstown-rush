import {legalActions,score} from '../game/rules.js'
import {btn,dateLabel,esc,icon,link,windowsText} from './view.js'
import {streetMap,roadDetails} from './map.js'

const modes={ranked:'Ranked shift', tutorial:'Tutorial',practice:'Practice shift',bonus:'Bonus remix',author:'Remix workshop'}
const statuses=['At pickup','On board','Full delivery','Partial delivery']

function lesson(board,state) {
  if (state.terminal) return 'Try again and change one decision. Can you beat the route you just drove?'
  if (state.node==='Depot') return 'Drive to the market. The road costs five ticks. Take as long as you like to read the map.'
  if (state.node==='Market') return 'Package B goes to the library. Take it for a local delivery or leave the second slot free for two packages waiting at the exchange.'
  if (state.node==='Exchange' && state.status[0]===1) return 'Unload package A here to collect 100 points and free its slot. Arriving by itself earns nothing.'
  if (state.node==='Exchange') return state.status[1]===1?'The library accepts B. You can also load a bridge package, but the two roads lead to different addresses.':'Load C and D separately, then head to the bridge. You can deliver both in one tick at the harbor.'
  if (state.node==='Bridge') return state.t<=26?'The last green departure this shift is tick 26. Leaving on green lets you complete the crossing after the light changes.':'You missed the green. The shelter still pays 40 for each bridge package.'
  if (state.status.some((s,i)=>s===1 && [board.parcels[i].drop,board.parcels[i].recovery].includes(state.node))) return 'Choose the packages to deliver. A group unload costs one tick and earns the payment for each package.'
  return 'Check your remaining cargo and roads. You can finish now to keep all the points you have earned.'
}

function deliveryGain(board,state,ids) {
  return ids.reduce((sum,id)=>{
    const p=board.parcels.find(p=>p.id===id)
    return sum+(p.drop===state.node?p.value:p.partial)
  },0)
}

export function describe(board,state,action) {
  const [type,...items]=action
  switch(type) {
    case 'move': return ['Drive to '+items[0],board.edges.find(e=>e.src===state.node&&e.dst===items[0]).cost+' ticks','arrow']
    case 'pick': return ['Load '+items[0]+' for '+board.parcels.find(p=>p.id===items[0]).drop,'1 tick','box']
    case 'drop': return ['Deliver '+items.join(' + '),'+'+deliveryGain(board,state,items)+' pts · 1 tick','check']
    case 'wait': return ['Wait','1 tick','clock']
    case 'finish': return ['Finish shift','Keep score','flag']
  }
}

function manifest(board,state) {
  return '<section class="pane manifest"><div class="pane-head"><h2>'+icon('box')+'Package manifest</h2><span>'+board.parcels.length+' jobs</span></div><div class="jobs">'+board.parcels.map((p,i)=>
    '<article class="job"><b class="job-letter">'+esc(p.id)+'</b><div><span class="job-state s'+state.status[i]+'">'+statuses[state.status[i]]+'</span><h3>'+esc(p.origin)+' → '+esc(p.drop)+'</h3>'+
    (p.recovery?'<p>Recovery at '+esc(p.recovery)+' · '+p.partial+' pts</p>':'')+'</div><strong>'+p.value+'<small> pts</small></strong></article>'
  ).join('')+'</div></section>'
}

function receipt(run,points) {
  const {state,board,mode,day}=run
  const delivered=board.parcels.filter((_,i)=>state.status[i]>=2)
  const note=mode==='ranked'?'Your first shift is recorded in the daily standings.':mode==='author'?(points?'Publish this route as your demonstration, or drive it again.':'Drive again and complete a delivery to demonstrate this remix.'):mode==='tutorial'?'This tutorial leaves your ranked attempt available.':'This result belongs to your practice run.'
  return '<section class="receipt"><div><div class="eyebrow">'+icon('flag')+'Shift complete</div><h2>'+points+' <span>points</span></h2><p>'+esc(note)+'</p></div><div class="receipt-items">'+
    (delivered.length ? delivered.map(p=>{
      const partial=state.status[board.parcels.indexOf(p)]===3
      return '<div><span>Package '+esc(p.id)+' · '+esc(partial?p.recovery:p.drop)+'</span><b>+'+(partial?p.partial:p.value)+'</b></div>'
    }).join(''):'<p>No deliveries completed.</p>')+
    '<div class="receipt-links">'+(mode==='ranked'?link('#practice/'+day,'Try another route','button primary','reset')+link('#standings/'+day,'Standings','button text-btn','trophy'):
    mode==='author' ? (points>0?btn('publish','Publish remix','button primary','check'):'')+btn('restart','Drive again','button outline','reset'):
    btn('restart',mode==='tutorial'?'Replay tutorial':'Try another route','button primary','reset')+(mode==='tutorial'?link('#daily','Daily dispatch','button text-btn','arrow'):link('#archive','Archive','button text-btn','archive')))+'</div></div></section>'
}

export function shiftView(run,options={}) {
  const {board,state,mode,day}=run
  const points=score(board,state), actions=state.terminal?[]:legalActions(board,state)
  const cargo=board.parcels.filter((_,i)=>state.status[i]===1)
  const title=modes[mode]
  const rows=actions.map((a,index)=>({a,index,info:describe(board,state,a)}))
  const actionOrder={drop:0,pick:1,move:2,wait:3,finish:4}
  rows.sort((x,y)=>actionOrder[x.a[0]]-actionOrder[y.a[0]] || (x.a[0]==='drop'?y.a.length-x.a.length:0))
  const command=(row)=>{
    const [text,cost,ic]=row.info
    return '<button type="button" class="action '+(row.a[0]==='move'?'move':row.a[0])+'" data-action="'+row.index+'"'+(options.busy?' disabled':'')+'>'+icon(ic)+'<span>'+esc(text)+'</span><small>'+esc(cost)+'</small></button>'
  }
  const signals=board.edges.filter(e=>e.windows.length)
  const blocked=state.terminal?[]:board.edges.filter(e=>e.src===state.node&&!actions.some(a=>a[0]==='move'&&a[1]===e.dst)).map(e=>{
    if(state.t+e.cost>board.H)return e.dst+' needs '+e.cost+' travel ticks.'
    const next=e.windows.find(([first])=>first>state.t&&first+e.cost<=board.H)
    return e.dst+(next?' is red until tick '+next[0]+'.':' has no green departure left this shift.')
  })
  const timeLeft=board.H-state.t
  const details=run.log.length?'<details id="route-log"><summary>'+icon('road')+'Recent moves</summary><ol class="log">'+run.log.slice(-8).map(entry=>'<li>'+esc(entry)+'</li>').join('')+'</ol></details>':''
  return '<div class="page shift-page"><div class="section-title"><div><div class="eyebrow">'+icon(mode==='author'?'layers':'calendar')+esc(day?dateLabel(day,true):'Driving school')+'</div><h1>'+esc(title)+'</h1></div>'+
    (mode==='ranked'?'<span class="mode-pill">'+icon('flag')+'Official attempt</span>':'')+'</div>'+
    (mode==='tutorial'&&!state.terminal?'<aside class="coach">'+icon('book')+'<div><b>Driving lesson</b><p>'+esc(lesson(board,state))+'</p></div></aside>':'')+
    ((mode==='bonus'||mode==='author')?'<div class="edit-note">'+icon('layers')+'<div>'+esc(run.editLabel)+(mode==='bonus'?'<small>By '+esc(run.author)+' · Remix ID <code>'+esc(run.editId)+'</code></small>':'')+'</div></div>':'')+
    (options.notice?'<div class="notice" role="alert">'+esc(options.notice)+'</div>':'')+
    (state.terminal?receipt(run,points):'')+
    '<div class="shift-grid"><div class="map-stack"><section class="pane map-pane"><div class="pane-head"><h2>'+icon('pin')+'City map</h2><button type="button" class="map-zoom" data-do="zoom" aria-pressed="'+!!options.zoom+'" aria-label="'+(options.zoom?'Fit map':'Enlarge map')+'">'+icon(options.zoom?'minus':'plus')+'</button></div>'+
    '<div class="map-wrap'+(options.zoom?' enlarged':'')+'">'+streetMap(board,state,actions,options.busy)+'</div>'+
    '<div class="map-key"><span><i class="key-here"></i>You</span><span><i class="key-route"></i>Outgoing road</span><span><b>◇</b> Traffic light</span></div>'+
    roadDetails(board)+'</section>'+
    (signals.length?'<section class="signal-board"><div>'+icon('signal')+'<b>Green departures</b><span>Now at tick '+state.t+'</span></div>'+signals.map(e=>'<p>'+esc(e.src)+' → '+esc(e.dst)+' <strong>'+esc(windowsText(e))+'</strong> ticks</p>').join('')+'</section>':'')+'</div>'+
    '<div class="drive-stack"><section class="pane console"><div class="pane-head"><h2>'+icon('van')+'Dispatch console</h2></div><div class="instruments"><div><small>Ticks left</small><strong>'+timeLeft+'<em> / '+board.H+'</em></strong></div><div><small>Points</small><strong>'+points+'</strong></div></div>'+
    '<div class="onboard"><span>In the van</span><div>'+[0,1].map(i=>'<span class="slot'+(cargo[i]?' filled':'')+'" aria-label="'+esc(cargo[i]?'Package '+cargo[i].id:'Empty slot')+'">'+icon('box')+(cargo[i]?esc(cargo[i].id):'—')+'</span>').join('')+'</div></div>'+
    (!state.terminal?'<div class="command-list"><h3>At '+esc(state.node)+'</h3>'+rows.filter(x=>!['wait','finish'].includes(x.a[0])).map(command).join('')+
      blocked.map(reason=>'<p class="closed-road">'+esc(reason)+'</p>').join('')+'<div class="minor-actions">'+rows.filter(x=>['wait','finish'].includes(x.a[0])).map(command).join('')+'</div></div>'+
      (options.confirm?'<div class="confirmation" role="group" aria-label="Confirm finish"><p>Finish now with <b>'+points+' points</b>?</p>'+btn('confirm-finish','Finish now','button primary')+btn('cancel-finish','Keep driving','button outline')+'</div>':''):'')+
    '</section>'+details+'</div></div>'+manifest(board,state)+'</div>'
}
