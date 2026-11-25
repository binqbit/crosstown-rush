import {CARRIED, WAITING, score} from '../game/rules.js'
import {resolveTurn} from '../game/player-turn.js'
import {esc, icon, windowsText} from './view.js'
import {cityStreets} from './city-layout.js'
import {cityScenery} from './city-scenery.js'
import './world.css'

const glyph = {
  pickup:'<path d="m-5-2 5-3 5 3v5l-5 3-5-3zm0 0 5 3 5-3M0 1v5"/>',
  delivery:'<path d="M-4 6V-5m0 0c3-3 6 2 9 0v6c-3 2-6-2-9 0"/>',
  recovery:'<path d="M-5-1h6c5 0 5 6 0 6h-1M-2-4l-3 3 3 3"/>',
  wait:'<circle r="5"/><path d="M0-3v3l2 1"/>'
}

const box=(x,y,w,h)=>({x:x-w/2,y:y-h/2,w,h})
const overlap=(a,b)=>Math.max(0,Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x))*
  Math.max(0,Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y))

function markerPositions(roads,points,width,height,names) {
  const stops=Object.values(points).map(([x,y])=>box(x,y-5,34,28))
  for(const road of roads)for(const bridge of road.bridges)stops.push(box(...bridge.center,24,24))
  const streetSamples=roads.map(road=>Array.from({length:9},(_,i)=>box(...road.sample((i+1)/10),6,6)))
  const boundary={x:2,y:2,w:width-4,h:height-4}
  const tags=[]
  const placeTag=(road,i,occupied,refine=false)=>{
    // A remix can change a one-digit fare to two digits on the same road.
    const w=Math.max(31, String(road.edge.cost).length*7+15)+(road.edge.windows.length?7:0)
    const samples=refine?[road.tag.t,.5,.55,.45,.61,.39,.67,.33,.73,.27,.79,.21,.84,.16]:[.5,.57,.43,.64,.36,.71,.29,.77,.23]
    let best
    const tryPosition=(t,offset)=>{
      const [ax,ay]=road.sample(t)
      const dx=(1-t)*(road.cx-road.x)+t*(road.endX-road.cx)
      const dy=(1-t)*(road.cy-road.y)+t*(road.endY-road.cy)
      const length=Math.hypot(dx,dy)||1
      const x=ax-offset*dy/length, y=ay+offset*dx/length
      const rect=box(x,y,w+3,19)
      const outside=rect.w*rect.h-overlap(rect,boundary)
      const crossings=streetSamples.reduce((sum,other,j)=>sum+(j===i?0:other.reduce((n,b)=>n+overlap(rect,b),0)),0)
      const clashes=occupied.reduce((sum,b)=>sum+overlap(rect,b),0)
      const penalty=clashes*40+outside*100+crossings*.18+Math.abs(t-.5)*10+Math.abs(offset)*1.5
      if(!best || penalty<best.penalty) best={x,y,ax,ay,t,w,penalty,obstructed:clashes+outside>.01}
    }
    for(const t of samples)tryPosition(t,0)
    // A short street between two large signs can have no room for its cost.
    // Keep its tag attached to the street with a short leader in that case.
    if(refine){
      for(const distance of [8,16,24,32,40,48,56]) {
        if(!best.obstructed)break
        for(const t of samples){tryPosition(t,distance);tryPosition(t,-distance)}
      }
    }
    road.tag=best
    return box(best.x,best.y,w+3,19)
  }
  roads.forEach((road,i)=>tags.push(placeTag(road,i,stops.concat(tags))))
  const laneSamples=streetSamples.flat()
  const occupied=[]
  const labels={}
  for (const {node,reserved:w} of names) {
    const [x,y]=points[node]
    const candidates=[
      [0,22],[0,-27],[w/2+10,0],[-w/2-10,0],
      [w/3,22],[-w/3,22],[w/3,-25],[-w/3,-25],[0,35],[0,-39],
      [w/2+9,16],[-w/2-9,16],[w/2+9,-16],[-w/2-9,-16],
      [w/3,35],[-w/3,35],[w/3,-39],[-w/3,-39],
      [0,45],[0,-48],[w/3,45],[-w/3,45],[w/3,-48],[-w/3,-48],
      [w/2+10,29],[-w/2-10,29],[w/2+10,-30],[-w/2-10,-30],
      [w/2,39],[-w/2,39],[w/2,-40],[-w/2,-40]
    ]
    const best=candidates.map(([dx,dy],i)=>{
      const rect=box(x+dx,y+dy,w+4,34)
      const outside=rect.w*rect.h-overlap(rect,boundary)
      const clashes=stops.concat(tags).reduce((sum,b)=>sum+overlap(rect,b),0)
      const signs=occupied.reduce((sum,b)=>sum+overlap(rect,b),0)
      const roadCover=laneSamples.reduce((sum,b)=>sum+overlap(rect,b),0)
      return {dx,dy,rect,penalty:outside*180+signs*140+clashes*30+roadCover*.25+i*4}
    }).sort((a,b)=>a.penalty-b.penalty)[0]
    labels[node]=best
    occupied.push(best.rect)
  }
  const signs=Object.values(labels).map(label=>label.rect)
  roads.forEach((road,i)=>{
    tags[i]=placeTag(road,i,stops.concat(signs,tags.filter((_,j)=>j!==i)),true)
  })
  return labels
}

function stopJobs(board,state,node) {
  const jobs={pickup:[],delivery:[],recovery:[]}
  board.parcels.forEach((parcel,i)=>{
    if(state.status[i]===WAITING && parcel.origin===node) jobs.pickup.push(parcel.id)
    if(state.status[i]===CARRIED && parcel.drop===node) jobs.delivery.push(parcel.id)
    if(state.status[i]===CARRIED && parcel.recovery===node) jobs.recovery.push(parcel.id)
  })
  return Object.entries(jobs).filter(([,ids])=>ids.length)
}

const signWidth=(node,badges)=>Math.ceil(node.length*7+11+badges*14)
const lastStopWidth=72
const staySignWidth=62
const ticks=n=>n+' '+(n===1?'tick':'ticks')

function stopName(board,state,node) {
  const jobs=stopJobs(board,state,node)
  const lastStop=!board.edges.some(edge=>edge.src===node)
  return {node,jobs,lastStop,w:Math.max(signWidth(node,jobs.length),lastStop?lastStopWidth:0)}
}

// Arrows follow the tangent toward the destination and leave space around signs.
function directionMarks(road,obstacles) {
  const length=Math.hypot(road.endX-road.x,road.endY-road.y)
  const count=length>155?3:2, marks=[]
  for(let i=0;i<count;i++){
    const center=(i+.5)/count
    for(const offset of [0,-.06,.06,-.12,.12]){
      const t=center+offset
      if(t<.12 || t>.88)continue
      const [x,y]=road.sample(t)
      if(obstacles.some(zone=>overlap(box(x,y,11,11),zone)>0))continue
      const [ax,ay]=road.sample(t-.015), [bx,by]=road.sample(t+.015)
      const angle=Math.atan2(by-ay,bx-ax)*180/Math.PI
      marks.push(`<path class="world-lane-arrow" transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${angle.toFixed(1)})" d="m-3-3 5 3-5 3"/>`)
      break
    }
  }
  return marks.join('')
}

function roadPaint(road,driven,guided) {
  const bridge=road.bridges.map(({path})=>`<path class="world-span-gap" d="${path}"/><path class="world-span-rail" d="${path}"/>`).join('')
  const trail=driven?`<path class="world-trail-glow" d="${road.path}"/>`:''
  const guide=guided?`<path class="world-guideline" d="${road.path}"/>`:''
  return `${trail}${bridge}<path class="world-curb" d="${road.path}"/><path class="world-asphalt" d="${road.path}"/><path class="world-dashes" d="${road.path}"/>${guide}${road.arrows}`
}

function roadTag(road,tick) {
  const {edge,tag}=road
  const [ax,ay]=road.sample(tag.t-.02), [bx,by]=road.sample(tag.t+.02)
  const angle=Math.atan2(by-ay,bx-ax)*180/Math.PI
  const signal=edge.windows.length>0, isGreen=edge.windows.some(([a,b])=>a<=tick&&tick<b)
  const lamp=signal?`<g class="world-lamp ${isGreen?'is-green':''}" transform="translate(${-tag.w/2+6} 0)"><rect x="-3.6" y="-5.5" width="7.2" height="11" rx="3"/><circle class="red-light" cy="-2.3" r="1.6"/><circle class="green-light" cy="2.3" r="1.6"/></g>`:''
  const leader=tag.x!==tag.ax||tag.y!==tag.ay?`<path class="world-tag-leader" d="M${tag.ax-tag.x} ${tag.ay-tag.y}L0 0"/>`:''
  return `<g class="world-tag" transform="translate(${tag.x} ${tag.y})">${leader}<rect x="${-tag.w/2}" y="-8" width="${tag.w}" height="16" rx="6"/>${lamp}<text x="${signal?0:-4}" y="4">${edge.cost}</text><path class="world-arrow" transform="translate(${tag.w/2-6} 0) rotate(${angle})" d="m-1.8-3.1 3.6 3.1-3.6 3.1"/></g>`
}

function stopMark(named,label,point,here,choice,busy,guideTarget,terminal) {
  const {node,jobs,lastStop}=named, [x,y]=point, {dx,dy}=label
  const w=Math.max(named.w,here?staySignWidth:0,choice?.ends?lastStopWidth:0)
  const move=choice && !here
  const jobDesc=jobs.map(([kind,ids])=>`${kind} ${ids.join(', ')}`).join(', ')
  const cost=choice?ticks(choice.cost):''
  const ending=choice?.ends ? ', shift ends' : ''
  const payment=choice?.gain ? ', automatic delivery earns '+choice.gain+' points' : ''
  const info=esc((here?(choice?'Wait at ':'You are at '):'')+node+(choice?', '+cost:'')+payment+ending+(lastStop?', last stop, no outgoing street':'')+(jobDesc?', '+jobDesc:''))
  const detail=here ? (choice?'Wait · '+cost:terminal?'Final stop':'Van here') : choice ? cost+(choice.ends?' · End':'') : lastStop?'Last stop':''
  const target=choice && !busy?` data-map-action="${choice.index}" role="button" tabindex="0" aria-label="${info}"`:''
  const icons=jobs.map(([kind],i)=>`<g class="world-badge is-${kind}" transform="translate(${w/2-8-(jobs.length-1-i)*14} ${detail?-5:0})"><rect x="-6.3" y="-6.4" width="12.6" height="12.8" rx="2.5"/><g transform="scale(.82)">${glyph[kind]}</g></g>`).join('')
  const delivery=jobs.some(([kind])=>kind==='delivery')
  return `<g class="world-stop${here?' is-here':''}${move?' is-open':''}${choice?.ends && !choice.gain?' is-empty-ending':''}${delivery?' is-dropoff':''}${guideTarget===node?' is-guide-target':''}"${target} transform="translate(${x} ${y})"><title>${info}</title>
    <path class="world-stem" d="M0 0 L${dx} ${dy}"/><circle class="world-junction" r="${move?7.6:5}"/><circle class="world-hub" r="${move?3:2}"/>
    <g class="world-sign" transform="translate(${dx} ${dy})"><rect class="world-sign-back" x="${-w/2}" y="${detail?-16:-9}" width="${w}" height="${detail?32:18}" rx="${detail?6:4}"/>
    <text x="${-jobs.length*7}" y="${detail?-.6:4.1}">${esc(node)}</text>${icons}
    ${detail?`<text class="world-place-cost" y="11">${detail}</text>`:''}</g></g>`
}

function vanSprite() {
  return `<ellipse cx="0" cy="1.7" rx="18.5" ry="4.7" fill="#26342f" opacity=".28"/>
    <g stroke="#322e28" stroke-width="1.45" stroke-linejoin="round">
      <path fill="#ad4629" d="m-16-13 7-5 15 1 8 8 2 7-7 4-25-5z"/>
      <path fill="#ffd184" d="m-16-13 6-5 17 1-6 5z"/>
      <path fill="#f77c46" d="m-16-13 17 1 4 4 5 1 1 8-27-4z"/>
      <path fill="#ffaf67" d="m1-12 6-5 5 6-7 3z"/>
      <path fill="#38565a" d="m2-12 4-2 4 4-5 2z"/>
      <path fill="#ff9c59" d="m10-7 5-3 2 7-6 4z"/>
      <path stroke="#f9e6bb" stroke-width="2" d="m-13-9 8 .6m-9 2.5 6 .4"/>
      <path fill="#fff1ba" d="m13-4 3-1 .4 2-3 1z"/>
      <g fill="#263731"><ellipse cx="-10.5" cy="-1.5" rx="3.3" ry="3.9"/><ellipse cx="6.9" cy=".5" rx="3.2" ry="3.8"/></g>
      <g fill="#e1c8a5" stroke="none"><circle cx="-10.6" cy="-1.7" r="1.45"/><circle cx="6.9" cy=".4" r="1.4"/></g>
    </g>`
}

function courier(state,point,roads,feedback,waitIndex) {
  const action=feedback?.action?.[0]
  const travel=action==='move' && roads.find(r=>r.edge.src===feedback.from?.node && r.edge.dst===state.node)
  const [x,y]=point
  const animate=feedback && !globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  const heading=travel || roads.find(r=>r.edge.src===state.node)
  const left=heading && heading.endX<heading.x
  const tilt=heading?Math.max(-23,Math.min(23,Math.atan2(heading.endY-heading.y,Math.abs(heading.endX-heading.x))*180/Math.PI)):0
  const moving=animate && travel
  const duration=state.terminal?'900ms':'460ms'
  const originX=moving?travel.x:x, originY=moving?travel.y:y
  const motion=moving?`<animateMotion dur="${duration}" path="M0 0 Q${travel.cx-originX} ${travel.cy-originY} ${x-originX} ${y-originY}" keyPoints="0;1" keyTimes="0;1" calcMode="spline" keySplines=".28 .02 .23 1" fill="freeze"/>`:''
  const payout=feedback?.gain>0
  const cue=animate && (payout || ['pick','drop','wait'].includes(action))
  const mark=cue?(payout?`<text y="4">+${esc(feedback.gain)}</text>`:`<g class="world-effect-icon">${glyph[action==='pick'?'pickup':'wait']}</g>`):''
  // Only the parked van issues a wait. While travelling, its silhouette
  // catches stray taps before they reach a different address underneath.
  const transitShield=moving?`<rect class="world-van-hit" x="-20" y="-22" width="40" height="30" rx="8"><set attributeName="visibility" to="hidden" begin="${duration}" fill="freeze"/></rect>`:''
  const parkedHit=waitIndex!==undefined?`<rect class="world-van-hit" data-map-action="${waitIndex}" aria-hidden="true" x="${x-20}" y="${y-22}" width="40" height="30" rx="8"${moving?' visibility="hidden"':''}>${moving?`<set attributeName="visibility" to="visible" begin="${duration}" fill="freeze"/>`:''}</rect>`:''
  return `<g class="world-courier" transform="translate(${originX} ${originY})" style="--drive-duration:${duration}" aria-hidden="true"><g>${motion}
    <g transform="scale(${left?-1:1} 1) rotate(${tilt})">${vanSprite()}</g>
    ${cue?`<g class="world-effect${payout?' is-payout':''}${moving?' on-arrival':''}"><rect x="-16" y="-9" width="32" height="17" rx="5"/>${mark}</g>`:''}${transitShield}</g></g>${parkedHit}`
}

// Use the visible map's own timeline so resizing, background tabs, and
// reduced-motion settings cannot reveal the outcome ahead of the van.
export function onCourierParked(stage, onArrival) {
  const motions=[...stage.querySelectorAll('.world-courier animateMotion')]
  const reduce=window.matchMedia('(prefers-reduced-motion: reduce)')
  function checkPosition() {
    if(!stage.isConnected)return
    const motion=motions.find(m=>m.ownerSVGElement.getClientRects().length)
    if(!reduce.matches && motion && typeof motion.getSimpleDuration==='function' &&
      motion.ownerSVGElement.getCurrentTime()<motion.getSimpleDuration()){
      requestAnimationFrame(checkPosition)
      return
    }
    // Leave both responsive layouts parked, including a hidden SVG whose
    // animation clock the browser may have suspended.
    for(const m of motions){
      const stop=m.ownerSVGElement.querySelector('.world-stop.is-here')
      m.closest('.world-courier').setAttribute('transform',stop.getAttribute('transform'))
      m.remove()
    }
    onArrival()
  }
  requestAnimationFrame(checkPosition)
}

// A board is immutable for the duration of a run. Cargo and legal moves are
// redrawn on every action, while streets and reserved sign positions stay put.
const cityLayouts=new WeakMap()

function cityLayout(board,narrow,day) {
  let plans=cityLayouts.get(board)
  if(plans?.day!==day) {
    plans={day}
    cityLayouts.set(board,plans)
  }
  const size=narrow?'compact':'wide'
  if(!plans[size]) {
    const geometry=cityStreets(board,narrow,day)
    const {points,width,height,roads}=geometry
    const signs=[...board.nodes].sort().map(node=>{
      const roles=['origin','drop','recovery'].filter(role=>board.parcels.some(parcel=>parcel[role]===node))
      return {node,reserved:Math.max(lastStopWidth,signWidth(node,roles.length))}
    })
    const labels=markerPositions(roads,points,width,height,signs)
    const obstacles=[...Object.values(labels).map(label=>label.rect),...roads.map(({tag})=>box(tag.x,tag.y,tag.w,17))]
    for(const road of roads)for(const bridge of road.bridges)obstacles.push(box(...bridge.center,22,22))
    for(const road of roads)road.arrows=directionMarks(road,obstacles)
    const scenery=cityScenery({...geometry,labels})
    plans[size]={points,width,height,roads,labels,scenery}
  }
  return plans[size]
}

function drawCity(board,state,choices,busy,feedback,narrow,names,history,day,guideEdges,guideTarget) {
  const {points,width,height,roads,labels,scenery}=cityLayout(board,narrow,day)
  const waitIndex=choices.get(state.node)?.index
  const streets=roads.map(road=>{
    const {edge}=road
    const index=edge.src===state.node?(choices.get(edge.dst)?.index??-1):-1
    const key=JSON.stringify([edge.src,edge.dst])
    const driven=history.has(key), guided=guideEdges.has(key)
    const cls='world-road'+(index>=0?' is-open':'')+(driven?' is-traveled':'')+(guided?' is-guided':'')
    const attrs=index>=0?` data-preview-action="${index}"`:''
    const detail=esc(`${edge.src} to ${edge.dst}, ${edge.cost} ticks, one-way${driven?', driven':''}${edge.windows.length?', green at '+windowsText(edge):''}`)
    return {index,bed:`<g class="${cls}" data-road-from="${esc(edge.src)}" data-road-to="${esc(edge.dst)}"${attrs}><title>${detail}</title>${roadPaint(road,driven,guided)}</g>`,
      tag:`<g class="${cls}"${attrs}><title>${detail}</title>${roadTag(road,state.t)}</g>`}
  })
  const signHits=busy?'':names.filter(name=>choices.has(name.node)).map(({node,w})=>{
    const [x,y]=points[node], {dx,dy}=labels[node]
    const choice=choices.get(node)
    const width=Math.max(w,node===state.node?staySignWidth:0,choice.ends?lastStopWidth:0)
    const lot=node!==state.node && scenery.addresses.get(node)
    const building=lot?`<rect class="world-building-hit" x="${lot.x}" y="${lot.y}" width="${lot.w}" height="${lot.h}" rx="5"/>
      <g class="world-building-marker" transform="translate(${lot.x+6} ${lot.y+lot.h-6})"><circle r="6"/><path d="M-3 0h6m-2.5-2.5L3 0 .5 2.5"/></g>`:''
    return `<g class="world-touch-stop${choice.ends && !choice.gain?' is-empty-ending':''}" data-map-action="${choice.index}" aria-hidden="true">${building}<circle cx="${x}" cy="${y}" r="18"/>
      <rect x="${x+dx-width/2-3}" y="${y+dy-24}" width="${width+6}" height="48" rx="8"/></g>`
  }).join('')
  // Put the current stop after the destinations in keyboard order.
  const ordered=names.filter(n=>n.node!==state.node).concat(names.find(n=>n.node===state.node))
  const stops=ordered.map(name=>stopMark(name,labels[name.node],points[name.node],name.node===state.node,choices.get(name.node),busy,guideTarget,state.terminal))
  const help=state.terminal?'Shift complete.':'Choose a highlighted stop to drive there.'+(waitIndex!==undefined?' Choose your parked van to wait.':'')
  return `<svg class="world-board world-${narrow?'compact':'wide'}" viewBox="0 0 ${width} ${height}" role="group" aria-label="City map. You are at ${esc(state.node)}. ${help}">
    ${scenery.background}${signHits}${streets.map(s=>s.bed).join('')}${streets.map(s=>s.tag).join('')}${stops.join('')}${courier(state,points[state.node],roads,feedback,busy?undefined:waitIndex)}</svg>`
}

export function streetMap(board,state,actions,busy=false,feedback=null,traveled=[],day='',guide=null) {
  const history=new Set(traveled.map(leg=>JSON.stringify(leg)))
  const guideEdges=new Set(guide?.legs.map(leg=>JSON.stringify(leg)))
  const names=board.nodes.map(node=>stopName(board,state,node))
  const choices=new Map(), currentScore=score(board,state)
  actions.forEach((action,index)=>{
    if(action[0]!=='wait-green' && action[0]!=='wait' && action[0]!=='move')return
    const {state:after}=resolveTurn(board,state,action)
    choices.set(after.node,{index,cost:after.t-state.t,ends:after.terminal,gain:score(board,after)-currentScore})
  })
  return '<div class="map-scroller city-map">'+
    drawCity(board,state,choices,busy,feedback,false,names,history,day,guideEdges,guide?.address)+
    drawCity(board,state,choices,busy,feedback,true,names,history,day,guideEdges,guide?.address)+'</div>'
}

export function roadDetails(board,traveled=[]) {
  const history=new Set(traveled.map(leg=>JSON.stringify(leg)))
  return '<details id="streets"><summary>'+icon('road')+'Street list &amp; green departures</summary><ul class="street-list">'+board.edges.map(e=>
    '<li><span>'+esc(e.src)+' → '+esc(e.dst)+(history.has(JSON.stringify([e.src,e.dst]))?' · Driven':'')+'</span><b>'+e.cost+' ticks</b>'+(e.windows.length?'<small>Green at ticks '+esc(windowsText(e))+'</small>':'')+'</li>'
  ).join('')+'</ul></details>'
}
