import {CARRIED, WAITING, fuelLeft, score} from '../game/rules.js'
import {nextClosedCrossing, resolveTurn} from '../game/player-turn.js'
import {firstGreen,streetNavigator} from '../game/streets.js'
import {cargoConsequences} from './parcel-journey.js'
import {esc, gallons, icon, money, windowsText} from './view.js'
import {cityStreets} from './city-layout.js'
import {cityScenery} from './city-scenery.js'
import './world.css'

const driveDuration = '460ms'

const glyph = {
  pickup:'<path d="m-5-2 5-3 5 3v5l-5 3-5-3zm0 0 5 3 5-3M0 1v5"/>',
  delivery:'<path d="M-4 6V-5m0 0c3-3 6 2 9 0v6c-3 2-6-2-9 0"/>',
  recovery:'<path d="M-5-1h6c5 0 5 6 0 6h-1M-2-4l-3 3 3 3"/>',
  fuel:'<path d="M-6 5.5h7M-5 5V-5h6V5M-5-.8h6M1 0h1.2c1.2 0 1.6.8 1.6 2v1.5c0 1.7 2.5 1.7 2.5 0v-5l-2.5-2.7"/>'
}
const fuelBadge={kind:'fuel',ids:[],label:'',width:16}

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
    // Reserve the unit, direction arrow and, on crossings, the signal lamp.
    const w=String(road.edge.cost).length*7+30+(road.edge.windows.length?10:0)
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
      const obstructed=clashes+outside>.01
      if(!best || (refine && obstructed!==best.obstructed ? !obstructed : penalty<best.penalty)) best={x,y,ax,ay,t,w,penalty,obstructed}
    }
    for(const t of samples)tryPosition(t,0)
    // A short street between two large signs can have no room for its cost.
    // Keep its tag attached to the street with a short leader in that case.
    if(refine){
      for(const distance of [8,16,24,32,40,48,56,64,72]) {
        if(!best.obstructed)break
        for(const t of samples){tryPosition(t,distance);tryPosition(t,-distance)}
      }
      if(best.obstructed){
        // A narrow gap between longer signs may fall between the usual samples.
        for(let distance=0;distance<=84 && best.obstructed;distance+=3){
          for(let step=4;step<=46;step++){
            tryPosition(step/50,distance)
            if(distance)tryPosition(step/50,-distance)
          }
        }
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
    function assess(dx,dy,i){
      const rect=box(x+dx,y+dy,w+4,34)
      const outside=rect.w*rect.h-overlap(rect,boundary)
      const clashes=stops.concat(tags).reduce((sum,b)=>sum+overlap(rect,b),0)
      const signs=occupied.reduce((sum,b)=>sum+overlap(rect,b),0)
      const roadCover=laneSamples.reduce((sum,b)=>sum+overlap(rect,b),0)
      return {dx,dy,rect,penalty:outside*180+signs*140+clashes*30+roadCover*.25+i*4}
    }
    let best=candidates.map(([dx,dy],i)=>assess(dx,dy,i)).sort((a,b)=>a.penalty-b.penalty)[0]
    // A pump, pickup and delivery can share a junction. Slide a wider sign
    // along the map's margin if none of the usual offsets clears its neighbor.
    if(occupied.some(rect=>overlap(rect,best.rect)>0)){
      for(let dy=-60;dy<=60;dy+=10)for(let dx=-75;dx<=75;dx+=15){
        const insideX=Math.max(w/2+4,Math.min(width-w/2-4,x+dx))-x
        const insideY=Math.max(19,Math.min(height-19,y+dy))-y
        const next=assess(insideX,insideY,candidates.length+Math.hypot(insideX,insideY)/4)
        if(next.penalty<best.penalty)best=next
      }
    }
    labels[node]=best
    occupied.push(best.rect)
  }
  const signs=Object.values(labels).map(label=>label.rect)
  roads.forEach((road,i)=>{
    tags[i]=placeTag(road,i,stops.concat(signs,tags.filter((_,j)=>j!==i)),true)
  })
  return labels
}

function stopJobs(board,state,node,offer) {
  const jobs={pickup:[],delivery:[],recovery:[]}
  const prospects={delivery:[],recovery:[]}
  const canLoad=!offer && !state.terminal && fuelLeft(board,state)>0 && state.status.filter(s=>s===CARRIED).length<2
  board.parcels.forEach((parcel,i)=>{
    if(state.status[i]===WAITING && parcel.origin===node) jobs.pickup.push(parcel.id)
    const selected=offer?.address===node && offer.parcelIds.includes(parcel.id)
    const waitingHere=state.status[i]===WAITING && parcel.origin===state.node && (canLoad || selected)
    const addresses=state.status[i]===CARRIED?jobs:waitingHere?prospects:null
    if(addresses && parcel.drop===node) addresses.delivery.push(parcel.id)
    if(addresses && parcel.recovery===node) addresses.recovery.push(parcel.id)
  })
  const badges=[]
  for(const [kind,ids] of Object.entries(jobs)){
    if(ids.length)badges.push(jobBadge(kind,ids))
    else if(prospects[kind]?.length)badges.push({...jobBadge(kind,prospects[kind]),prospective:true})
  }
  if(board.fuel?.stations.includes(node))badges.push(fuelBadge)
  return badges
}

function jobBadge(kind,ids) {
  // The city uses lettered crates. Longer custom identifiers stay in the
  // sign's accessible description without crowding the street.
  const label=kind==='pickup' ? String(ids.length) : ids.every(id=>id.length===1) ? ids.slice(0,2).join('·')+(ids.length>2?'+':'') : ''
  return {kind,ids,label,width:14+label.length*7}
}
const badgeSpace=badges=>badges.reduce((width,badge)=>width+badge.width,0)
const signWidth=(node,space)=>Math.ceil(node.length*7+11+space)
const lastStopWidth=72
const staySignWidth=62
const blockedStopWidth=84
const cargoWarningWidth=110

// A red light may make an otherwise affordable road too expensive once the
// van has spent the fuel needed to idle until its next green departure.
export function roadBlock(board,state,edge) {
  const available=fuelLeft(board,state)
  const opens=firstGreen(edge,state.t)
  if(!Number.isFinite(opens)){
    return {kind:'signal',short:'Light closed',detail:'The last green has passed'}
  }
  const waiting=opens-state.t
  const required=edge.cost+waiting
  if(required>available){
    const breakdown=waiting ? ' ('+gallons(waiting)+' to wait + '+gallons(edge.cost)+' to drive)' : ' to drive'
    return {kind:'fuel',required,available,short:'Need '+required+' · '+available+' left',
      detail:'Needs '+gallons(required)+breakdown+' · '+gallons(available)+' in tank · '+gallons(required-available)+' short'}
  }
  if(waiting){
    const signal={kind:'signal',short:'Red light'}
    if(required===available)return {...signal,detail:'Red light · waiting and driving would use all '+gallons(available)+' and leave 0 gal to unload'}
    if(!nextClosedCrossing(board,state))return {...signal,detail:'Red light · waiting here cannot lead to a paid delivery'}
    return {...signal,detail:board.fuel?'Red light · opens after '+gallons(waiting)+' of idling' : 'Red light · next green with '+gallons(board.H-opens)+' left'}
  }
  return null
}

function crossingSchedule(board,edge) {
  if(board.fuel){
    const windows=edge.windows.filter(([open])=>open<board.H).map(([open,end])=>{
      const last=Math.min(end,board.H)-1
      return last===open?String(open):open+'–'+last
    })
    return windows.length?'Green departures at '+windows.join(' or ')+' gal used this shift':'No green this shift'
  }
  const levels=windowsText(edge,board.H)
  return levels?'Green with '+levels:'No green this shift'
}

function stopName(board,state,node,offer) {
  const jobs=stopJobs(board,state,node,offer)
  const space=badgeSpace(jobs)
  const fuelPrice=board.fuel?.stations.includes(node)?board.fuel.price:0
  const lastStop=!board.edges.some(edge=>edge.src===node)
  return {node,jobs,space,lastStop,fuelPrice,w:Math.max(signWidth(node,space),lastStop||fuelPrice?lastStopWidth:0)}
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
  return `<g class="world-tag" transform="translate(${tag.x} ${tag.y})">${leader}<rect x="${-tag.w/2}" y="-8" width="${tag.w}" height="16" rx="6"/>${lamp}<text x="${signal?0:-4}" y="4">${edge.cost}<tspan class="world-tag-unit"> gal</tspan></text><path class="world-arrow" transform="translate(${tag.w/2-6} 0) rotate(${angle})" d="m-1.8-3.1 3.6 3.1-3.6 3.1"/></g>`
}

function stopMark(named,label,point,here,choice,blocked,busy,guideTarget,vanLabel) {
  const {node,jobs,space,lastStop}=named, [x,y]=point, {dx,dy}=label
  const w=Math.max(named.w,here?staySignWidth:0,choice?.ends?lastStopWidth:0,blocked?blockedStopWidth:0,choice?.risk?cargoWarningWidth:0)
  const move=choice && !here
  const jobDesc=jobs.map(({kind,ids,prospective})=>{
    if(kind==='fuel')return 'Fuel station, '+money(named.fuelPrice)+' per gallon'
    return (prospective?'Possible '+kind+' if you load ':kind+' ')+ids.join(', ')
  }).join(', ')
  const cost=choice?gallons(choice.cost):''
  const ending=choice?.ends ? ', shift ends' : ''
  const payment=choice?.gain ? ', automatic delivery earns '+money(choice.gain) : ''
  const breakdown=move && choice.unloading ? ' ('+gallons(choice.cost-choice.unloading)+' to drive + '+gallons(choice.unloading)+' to unload)' : ''
  const use=choice ? ', '+cost+' total'+breakdown+', '+gallons(choice.remaining)+' left' : ''
  const wait=choice?.crossing?', stay here until the road to '+choice.crossing+' turns green':''
  const warning=choice?.warnings.length ? '. '+choice.warnings.map(item=>item.message).join(' ') : ''
  const info=esc((here?(choice?'Wait at ':'You are at '):move?'On map, drive to ':'')+node+use+wait+payment+ending+(blocked?', '+blocked.detail:'')+(lastStop?', last stop, no outgoing street':'')+(jobDesc?', '+jobDesc:'')+warning)
  const detail=choice ? (here?'Wait · ':'')+cost+(choice.ends?' · End':choice.gain && !choice.risk?' total':'')+(choice.risk?' · '+choice.risk:'') :
    here?vanLabel:blocked?blocked.short:lastStop?'Road ends':named.fuelPrice?'Fuel station':''
  const departure=move && choice.leavingCargo?' aria-describedby="map-departure"':''
  const target=choice && !busy?` data-map-action="${choice.index}" role="button" tabindex="0" aria-label="${info}"${departure}`:
    blocked || jobs.length ?` role="img" aria-label="${info}"`:''
  const shortage=blocked?.kind==='fuel'?` data-fuel-required="${blocked.required}" data-fuel-available="${blocked.available}"`:''
  let left=w/2-space-1
  const icons=jobs.map(({kind,label,width,prospective})=>{
    const x=left+7
    left+=width
    const letters=label?`<text class="world-parcel-ids" x="${(width-14)/2+6}" y="3.4">${esc(label)}</text>`:''
    return `<g class="world-badge is-${kind}${prospective?' is-prospective':''}" transform="translate(${x} ${detail?-5:0})"><rect x="-6.3" y="-6.4" width="${width-1.4}" height="12.8" rx="2.5"/><g transform="scale(.82)">${glyph[kind]}</g>${letters}</g>`
  }).join('')
  const delivery=jobs.some(job=>job.kind==='delivery' && !job.prospective)
  const right=w/2+2, bottom=detail?18:11
  const corners=`M${-right} ${-bottom+5}v-5h8 M${right-8} ${-bottom}h8v5 M${right} ${bottom-5}v5h-8 M${-right+8} ${bottom}h-8v-5`
  const markup=`<g class="world-stop${here?' is-here':''}${move?' is-open':''}${blocked?' is-'+blocked.kind+'-blocked':''}${choice?.ends && !choice.gain?' is-empty-ending':''}${delivery?' is-dropoff':''}${guideTarget===node?' is-guide-target':''}" data-map-stop="${esc(node)}"${target}${shortage} transform="translate(${x} ${y})"><title>${info}</title>
    <path class="world-stem" d="M0 0 L${dx} ${dy}"/><circle class="world-junction" r="${move?7.6:5}"/><circle class="world-hub" r="${move?3:2}"/>
    <circle class="world-locator-rim" r="11" aria-hidden="true"/><circle class="world-locator-ring" r="11" aria-hidden="true"/>
    <g class="world-sign" transform="translate(${dx} ${dy})"><rect class="world-sign-back" x="${-w/2}" y="${detail?-16:-9}" width="${w}" height="${detail?32:18}" rx="${detail?6:4}"/>
    <path class="world-locator-frame" d="${corners}" aria-hidden="true"/>
    <text x="${-space/2}" y="${detail?-.6:4.1}">${esc(node)}</text>${icons}
    ${detail?`<text class="world-place-cost${choice?.risk?' has-cargo-warning':''}" y="11">${esc(detail)}</text>`:''}</g></g>`
  return {markup, rect:box(x+dx, y+dy, w+4, bottom*2)}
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

// Give the short receipt its own space beside the parked van. On a different
// day's map the same stop may have its sign above, below, or to either side.
function courierReceipt(city, point, stops, feedback, onArrival) {
  const [action, item] = feedback.action ?? []
  const payment = feedback.payment ?? feedback.gain
  const paid = payment > 0
  const caption = paid ? '+' + money(payment) :
    action === 'pick' ? (item?.length === 1 ? 'Loaded ' + item : 'Loaded') :
    action === 'refuel' ? '+' + gallons(item) :
    action === 'wait' || action === 'wait-green' ? 'Waited' : ''
  if (!caption) return ''

  const width = Math.max(43, caption.length * 6.6 + 14)
  const [x, y] = point
  const obstacles = [
    ...stops.map(stop => stop.rect),
    ...city.roads.map(({tag}) => box(tag.x, tag.y, tag.w + 4, 20)),
    ...Object.values(city.points).map(([cx,cy]) => box(cx, cy, 18, 18)),
    box(x, y - 7, 54, 42),
  ]
  // The nearest free rectangle can sit flush against any sign, tag or map edge.
  const half = width / 2 + 2, top = 12
  const xs = [x, half, city.width-half], ys = [y-8, top, city.height-top]
  for (const rect of obstacles) {
    xs.push(rect.x-half, rect.x+rect.w+half)
    ys.push(rect.y-top, rect.y+rect.h+top)
  }
  let nearest
  for (const cx of new Set(xs)) {
    if (cx < half || cx > city.width-half) continue
    for (const cy of ys) {
      if (cy < top || cy > city.height-top) continue
      const distance = (cx-x)**2 + (cy-y+8)**2
      if (nearest && nearest.distance <= distance) continue
      const rect = box(cx, cy, width+3, 22)
      if (obstacles.every(item => !overlap(rect, item))) nearest = {cx, cy, distance}
    }
  }
  // The station also shows the receipt. Leave crowded map signs readable.
  if (!nearest) return ''
  return `<g transform="translate(${nearest.cx} ${nearest.cy})" aria-hidden="true" pointer-events="none"><g class="world-effect${paid?' is-payout':action==='refuel'?' is-refuel':''}${onArrival?' on-arrival':''}"><rect x="${-width/2}" y="-9" width="${width}" height="18" rx="9"/><text y="3.6">${esc(caption)}</text></g></g>`
}

function courier(state,city,stops,feedback,waitIndex) {
  const {points,roads}=city
  const action=feedback?.action?.[0]
  const travel=action==='move' && roads.find(r=>r.edge.src===feedback.from?.node && r.edge.dst===state.node)
  const point=points[state.node], [x,y]=point
  const animate=feedback && !globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  const heading=travel || roads.find(r=>r.edge.src===state.node)
  const left=heading && heading.endX<heading.x
  const tilt=heading?Math.max(-23,Math.min(23,Math.atan2(heading.endY-heading.y,Math.abs(heading.endX-heading.x))*180/Math.PI)):0
  const moving=animate && !feedback.parked && travel
  const duration=state.terminal?'900ms':driveDuration
  const originX=moving?travel.x:x, originY=moving?travel.y:y
  const motion=moving?`<animateMotion dur="${duration}" path="M0 0 Q${travel.cx-originX} ${travel.cy-originY} ${x-originX} ${y-originY}" keyPoints="0;1" keyTimes="0;1" calcMode="spline" keySplines=".28 .02 .23 1" fill="freeze"/>`:''
  const receipt=animate?courierReceipt(city,point,stops,feedback,moving):''
  // Only the parked van issues a wait. While travelling, its silhouette
  // catches stray taps before they reach a different address underneath.
  const transitShield=moving?`<rect class="world-van-hit" x="-20" y="-22" width="40" height="30" rx="8"><set attributeName="visibility" to="hidden" begin="${duration}" fill="freeze"/></rect>`:''
  const parkedHit=waitIndex!==undefined?`<rect class="world-van-hit" data-map-stop="${esc(state.node)}" data-map-action="${waitIndex}" aria-hidden="true" x="${x-20}" y="${y-22}" width="40" height="30" rx="8"${moving?' visibility="hidden"':''}>${moving?`<set attributeName="visibility" to="visible" begin="${duration}" fill="freeze"/>`:''}</rect>`:''
  return `<g class="world-courier" transform="translate(${originX} ${originY})" aria-hidden="true"><g>${motion}
    <g transform="scale(${left?-1:1} 1) rotate(${tilt})">${vanSprite()}</g>
    ${transitShield}</g></g>${parkedHit}${receipt}`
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
      const label=stop.querySelector('.world-place-cost')
      if(label && stage.matches('.trip-finish-stage'))label.textContent='Route ended'
      m.ownerSVGElement.querySelector('.world-effect.on-arrival')?.classList.remove('on-arrival')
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
    const forks=new Set(board.nodes.filter(node=>board.edges.filter(edge=>edge.src===node).length>1 || board.parcels.some(p=>p.recovery===node)))
    const branchStops=new Set(board.edges.filter(edge=>forks.has(edge.src)).map(edge=>edge.dst))
    const signs=[...board.nodes].sort().map(node=>{
      const badges=[]
      for(const [role,kind] of [['origin','pickup'],['drop','delivery'],['recovery','recovery']]){
        const ids=board.parcels.filter(parcel=>parcel[role]===node).map(parcel=>parcel.id)
        if(ids.length)badges.push(jobBadge(kind,kind==='pickup'?ids:ids.filter(id=>id.length===1)))
      }
      if(board.fuel?.stations.includes(node))badges.push(fuelBadge)
      return {node,reserved:Math.max(blockedStopWidth,branchStops.has(node)?cargoWarningWidth:0,signWidth(node,badgeSpace(badges)))}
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

function drawCity(board,state,choices,blocks,busy,feedback,narrow,names,history,day,guideEdges,guideTarget,cargoPending,locatedStop) {
  const city=cityLayout(board,narrow,day)
  const {points,width,height,roads,labels,scenery}=city
  const waitIndex=choices.get(state.node)?.index
  const streets=roads.map(road=>{
    const {edge}=road
    const index=edge.src===state.node?(choices.get(edge.dst)?.index??-1):-1
    const key=JSON.stringify([edge.src,edge.dst])
    const driven=history.has(key), guided=guideEdges.has(key)
    const blocked=edge.src===state.node && blocks.get(edge.dst)
    const cls='world-road'+(index>=0?' is-open':'')+(blocked?' is-'+blocked.kind+'-blocked':'')+(driven?' is-traveled':'')+(guided?' is-guided':'')
    const attrs=index>=0?` data-map-stop="${esc(edge.dst)}" data-preview-action="${index}"`:''
    const detail=esc(`${edge.src} to ${edge.dst}, ${gallons(edge.cost)} to drive, one-way${driven?', driven':''}${edge.windows.length?', '+crossingSchedule(board,edge):''}${blocked?', '+blocked.detail:''}`)
    return {index,bed:`<g class="${cls}" data-road-from="${esc(edge.src)}" data-road-to="${esc(edge.dst)}"${attrs}><title>${detail}</title>${roadPaint(road,driven,guided)}</g>`,
      tag:`<g class="${cls}"${attrs}><title>${detail}</title>${roadTag(road,state.t)}</g>`}
  })
  const signHits=busy?'':names.filter(name=>choices.has(name.node)).map(({node,w})=>{
    const [x,y]=points[node], {dx,dy}=labels[node]
    const choice=choices.get(node)
    const width=Math.max(w,node===state.node?staySignWidth:0,choice.ends?lastStopWidth:0,choice.risk?cargoWarningWidth:0)
    const lot=node!==state.node && scenery.addresses.get(node)
    const building=lot?`<rect class="world-building-hit" x="${lot.x}" y="${lot.y}" width="${lot.w}" height="${lot.h}" rx="5"/>
      <g class="world-building-marker" transform="translate(${lot.x+6} ${lot.y+lot.h-6})"><circle r="6"/><path d="M-3 0h6m-2.5-2.5L3 0 .5 2.5"/></g>`:''
    return `<g class="world-touch-stop${choice.ends && !choice.gain?' is-empty-ending':''}" data-map-stop="${esc(node)}" data-map-action="${choice.index}" aria-hidden="true">${building}<circle cx="${x}" cy="${y}" r="18"/>
      <rect x="${x+dx-width/2-3}" y="${y+dy-24}" width="${width+6}" height="48" rx="8"/></g>`
  }).join('')
  // Put the current stop after the destinations in keyboard order.
  const ordered=names.filter(n=>n.node!==state.node).concat(names.find(n=>n.node===state.node))
  const arriving=(busy || state.terminal) && feedback?.action?.[0]==='move'
  const vanLabel=arriving?'Arriving':state.terminal?'Route ended':cargoPending?'Cargo stop':'Van here'
  const stops=ordered.map(name=>stopMark(name,labels[name.node],points[name.node],name.node===state.node,choices.get(name.node),blocks.get(name.node),busy,guideTarget,vanLabel))
  let help='No road is open.'
  if(state.terminal)help='Shift complete.'
  else if(arriving)help='Driving to '+state.node+'.'
  else if(locatedStop)help='Showing '+locatedStop+'. Use Back to parcel to return.'
  else if(guideTarget && !choices.size)help='Previewing the route to '+guideTarget+'. Use Back to parcel to return.'
  else if(cargoPending)help='Comparing parcels. Close the parcel choices to drive.'
  else if(choices.size)help='Choose a highlighted stop to drive there.'+(waitIndex!==undefined?' Choose your parked van to wait.':'')
  return `<svg class="world-board world-${narrow?'compact':'wide'}" viewBox="0 0 ${width} ${height}" role="group" aria-label="City map. You are at ${esc(state.node)}. ${esc(help)}">
    ${scenery.background}${signHits}${streets.map(s=>s.bed).join('')}${streets.map(s=>s.tag).join('')}${stops.map(s=>s.markup).join('')}${courier(state,city,stops,feedback,busy?undefined:waitIndex)}</svg>`
}

export function streetMap(board,state,actions,busy=false,feedback=null,traveled=[],day='',guide=null,cargoPending=false,leavingCargo=false,locatedStop=null) {
  const history=new Set(traveled.map(leg=>JSON.stringify(leg)))
  const guideEdges=new Set(guide?.legs.map(leg=>JSON.stringify(leg)))
  const offer=guide?.offer?guide:null
  const names=board.nodes.map(node=>stopName(board,state,node,offer))
  const blocks=new Map()
  if(!state.terminal)for(const edge of board.edges){
    if(edge.src!==state.node)continue
    const block=roadBlock(board,state,edge)
    if(block)blocks.set(edge.dst,block)
  }
  const choices=new Map(), currentScore=score(board,state)
  const navigator=streetNavigator(board)
  actions.forEach((action,index)=>{
    if(action[0]!=='wait-green' && action[0]!=='wait' && action[0]!=='move')return
    const {state:after,actions:steps}=resolveTurn(board,state,action)
    const unloading=steps.filter(([kind])=>kind==='drop').length
    const warnings=cargoConsequences(board,state,after,navigator)
    const first=warnings[0]
    const risk=warnings.length===1 && first.id.length===1 ? first.id+' '+(first.amount?'≤':'')+money(first.amount) : warnings.length?'Cargo risk':''
    const crossing=action[0]==='wait-green'?nextClosedCrossing(board,state)?.edge.dst:null
    choices.set(after.node,{index,cost:after.t-state.t,remaining:fuelLeft(board,after),ends:after.terminal,gain:score(board,after)-currentScore,leavingCargo,warnings,risk,crossing,unloading})
  })
  return '<div class="map-scroller city-map">'+
    drawCity(board,state,choices,blocks,busy,feedback,false,names,history,day,guideEdges,guide?.address,cargoPending,locatedStop)+
    drawCity(board,state,choices,blocks,busy,feedback,true,names,history,day,guideEdges,guide?.address,cargoPending,locatedStop)+'</div>'
}

export function roadDetails(board,traveled=[]) {
  const history=new Set(traveled.map(leg=>JSON.stringify(leg)))
  return '<details id="streets"><summary>'+icon('road')+'Street list &amp; green departures</summary><ul class="street-list">'+board.edges.map(e=>
    '<li><span>'+esc(e.src)+' → '+esc(e.dst)+(history.has(JSON.stringify([e.src,e.dst]))?' · Driven':'')+'</span><b>'+gallons(e.cost)+'</b>'+(e.windows.length?'<small>'+esc(crossingSchedule(board,e))+'</small>':'')+'</li>'
  ).join('')+'</ul></details>'
}
