import {CARRIED, WAITING} from '../game/rules.js'
import {esc, icon, windowsText} from './view.js'
import './world.css'

// The same junctions keep recognizable addresses across shifts. On narrow screens
// the city folds south so that the coast and every stop still fit in the post.
const wide = {
  Depot:[60,195], Market:[182,108], Library:[345,54], Exchange:[350,201],
  Bridge:[503,106], Harbor:[649,53], Shelter:[639,282], Station:[163,295],
  Foundry:[342,309], Park:[498,336], Square:[508,228],
  marketLink:[226,181], exchangeLink:[442,186], bridgeLink:[590,174]
}
const compact = {
  Depot:[41,59], Market:[147,61], Library:[47,163], Exchange:[130,239],
  Bridge:[237,137], Harbor:[316,52], Shelter:[306,331], Station:[37,284],
  Foundry:[107,359], Park:[214,424], Square:[210,331],
  marketLink:[153,151], exchangeLink:[226,242], bridgeLink:[310,215]
}
const splitRoads = {Market:'marketLink', Exchange:'exchangeLink', Bridge:'bridgeLink'}
const glyph = {
  pickup:'<path d="m-5-2 5-3 5 3v5l-5 3-5-3zm0 0 5 3 5-3M0 1v5"/>',
  delivery:'<path d="M-4 6V-5m0 0c3-3 6 2 9 0v6c-3 2-6-2-9 0"/>',
  recovery:'<path d="M-5-1h6c5 0 5 6 0 6h-1M-2-4l-3 3 3 3"/>',
  wait:'<circle r="5"/><path d="M0-3v3l2 1"/>'
}

function layout(board, narrow) {
  const atlas=narrow?compact:wide
  const points={}
  const compactScale=board.nodes.length<=8 ? .75 : board.nodes.length<=11 ? .81 : .9
  for (const [i,node] of board.nodes.entries()) {
    const source=board.edges.find(edge=>edge.dst===node)?.src
    const [x,y]=atlas[node] ?? atlas[splitRoads[source]] ?? [45+(i%3)*105,50+Math.floor(i/3)*60]
    points[node]=[x,narrow ? Math.round(y*compactScale) : y]
  }
  const width=narrow?360:710
  const height=(narrow?Math.max(...Object.values(points).map(p=>p[1]))+42:
    board.nodes.includes('Park')?385:board.nodes.includes('Station')?347:326)
  return {points,width,height}
}

function roadGeometry(edge,points,narrow) {
  const [x,y]=points[edge.src], [endX,endY]=points[edge.dst]
  const dx=endX-x, dy=endY-y, length=Math.hypot(dx,dy)||1
  // Long bypasses bow around the central junctions. Local streets only bend slightly.
  const bypass=(edge.dst==='Library' && !['Market','Exchange'].includes(edge.src)) ||
    (edge.dst==='Harbor' && edge.src!=='Bridge')
  const bend=(bypass?-.22:.07)*length
  let cx=(x+endX)/2-dy/length*bend, cy=(y+endY)/2+dx/length*bend
  if (edge.src==='Park' && edge.dst==='Harbor') {
    cx=narrow?427:693
    cy=narrow?(y+endY)*.59:197
  }
  const sample=t=>[(1-t)**2*x+2*(1-t)*t*cx+t*t*endX,(1-t)**2*y+2*(1-t)*t*cy+t*t*endY]
  return {edge,x,y,cx,cy,endX,endY,sample,path:`M${x} ${y} Q${cx} ${cy} ${endX} ${endY}`}
}

const box=(x,y,w,h)=>({x:x-w/2,y:y-h/2,w,h})
const overlap=(a,b)=>Math.max(0,Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x))*
  Math.max(0,Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y))

function markerPositions(roads,points,width,height,names) {
  const stops=Object.values(points).map(([x,y])=>box(x,y-5,34,28))
  const streetSamples=roads.map(road=>Array.from({length:9},(_,i)=>box(...road.sample((i+1)/10),6,6)))
  const boundary={x:2,y:2,w:width-4,h:height-4}
  const tags=[]
  const placeTag=(road,i,occupied,refine=false)=>{
    const w=road.edge.windows.length?37:road.edge.cost>=10?31:25
    const samples=refine?[road.tag.t,.5,.55,.45,.61,.39,.67,.33,.73,.27,.79,.21]:[.5,.57,.43,.64,.36,.71,.29,.77,.23]
    let best
    for(const t of samples) {
      const [x,y]=road.sample(t)
      const rect=box(x,y,w+3,19)
      const outside=rect.w*rect.h-overlap(rect,boundary)
      const crossings=streetSamples.reduce((sum,other,j)=>sum+(j===i?0:other.reduce((n,b)=>n+overlap(rect,b),0)),0)
      const penalty=occupied.reduce((sum,b)=>sum+overlap(rect,b),0)*40+outside*100+crossings*.18+Math.abs(t-.5)*10
      if(!best || penalty<best.penalty) best={x,y,t,w,penalty}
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
      [0,45],[0,-48],[w/3,45],[-w/3,45],[w/3,-48],[-w/3,-48]
    ]
    const best=candidates.map(([dx,dy],i)=>{
      const rect=box(x+dx,y+dy,w+4,24)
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

function stopName(board,state,node) {
  const jobs=stopJobs(board,state,node)
  return {node,jobs,w:signWidth(node,jobs.length)}
}

// Only the middle of a road gets a wider touch target. Routes sharing a
// junction keep their own approach; every painted road and sign sits above it.
function roadHit(road,index) {
  const [start,middle,end]=[.24,.55,.86].map(t=>road.sample(t))
  const cx=2*middle[0]-(start[0]+end[0])/2
  const cy=2*middle[1]-(start[1]+end[1])/2
  return `<path class="world-touch-road" data-map-action="${index}" d="M${start} Q${cx} ${cy} ${end}" aria-hidden="true"/>`
}

function roadPaint(road) {
  return `<path class="world-curb" d="${road.path}"/><path class="world-asphalt" d="${road.path}"/><path class="world-dashes" d="${road.path}"/>`
}

function roadTag(road,tick) {
  const {edge,tag}=road
  const [ax,ay]=road.sample(tag.t-.02), [bx,by]=road.sample(tag.t+.02)
  const angle=Math.atan2(by-ay,bx-ax)*180/Math.PI
  const signal=edge.windows.length>0, isGreen=edge.windows.some(([a,b])=>a<=tick&&tick<b)
  const lamp=signal?`<g class="world-lamp ${isGreen?'is-green':''}" transform="translate(${-tag.w/2+6} 0)"><rect x="-3.6" y="-5.5" width="7.2" height="11" rx="3"/><circle class="red-light" cy="-2.3" r="1.6"/><circle class="green-light" cy="2.3" r="1.6"/></g>`:''
  return `<g class="world-tag" transform="translate(${tag.x} ${tag.y})"><rect x="${-tag.w/2}" y="-8" width="${tag.w}" height="16" rx="6"/>${lamp}<text x="${signal?0:-4}" y="4">${edge.cost}</text><path class="world-arrow" transform="translate(${tag.w/2-6} 0) rotate(${angle})" d="m-1.8-3.1 3.6 3.1-3.6 3.1"/></g>`
}

function stopMark(named,label,point,here,move,busy) {
  const {node,w,jobs}=named, [x,y]=point, {dx,dy}=label
  const jobDesc=jobs.map(([kind,ids])=>`${kind} ${ids.join(', ')}`).join(', ')
  const info=esc(node+(here?', current stop':'')+(jobDesc?', '+jobDesc:''))
  const target=move && !busy?` data-map-action="${move.index}" role="button" tabindex="0" aria-label="Drive to ${esc(node)}, ${move.edge.cost} ticks${jobDesc?', '+esc(jobDesc):''}"`:''
  const icons=jobs.map(([kind],i)=>`<g class="world-badge is-${kind}" transform="translate(${w/2-8-(jobs.length-1-i)*14} 0)"><rect x="-6.3" y="-6.4" width="12.6" height="12.8" rx="2.5"/><g transform="scale(.82)">${glyph[kind]}</g></g>`).join('')
  return `<g class="world-stop${here?' is-here':''}${move?' is-open':''}"${target} transform="translate(${x} ${y})"><title>${info}</title>
    ${here?'<ellipse class="world-parked" cy="-6" rx="18" ry="15"/>':''}<path class="world-stem" d="M0 0 L${dx} ${dy}"/><circle class="world-junction" r="${move?6.8:5}"/><circle class="world-hub" r="2"/>
    <g class="world-sign" transform="translate(${dx} ${dy})"><rect class="world-sign-back" x="${-w/2}" y="${move?-11:-9}" width="${w}" height="${move?22:18}" rx="4"/>
    <text x="${-jobs.length*7}" y="4.1">${esc(node)}</text>${icons}</g></g>`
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

function courier(state,point,roads,feedback) {
  const action=feedback?.action?.[0]
  const travel=action==='move' && roads.find(r=>r.edge.src===feedback.from?.node && r.edge.dst===state.node)
  const [x,y]=point
  const animate=feedback && !globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  const heading=travel || roads.find(r=>r.edge.src===state.node)
  const left=heading && heading.endX<heading.x
  const tilt=heading?Math.max(-23,Math.min(23,Math.atan2(heading.endY-heading.y,Math.abs(heading.endX-heading.x))*180/Math.PI)):0
  const moving=animate && travel
  const originX=moving?travel.x:x, originY=moving?travel.y:y
  const motion=moving?`<animateMotion dur="460ms" path="M0 0 Q${travel.cx-originX} ${travel.cy-originY} ${x-originX} ${y-originY}" keyPoints="0;1" keyTimes="0;1" calcMode="spline" keySplines=".28 .02 .23 1" fill="freeze"/>`:''
  const cue=animate && ['pick','drop','wait'].includes(action)
  const mark=cue?(action==='drop'?`<text y="4">+${esc(feedback.gain)}</text>`:`<g class="world-effect-icon">${glyph[action==='pick'?'pickup':'wait']}</g>`):''
  return `<g class="world-courier" transform="translate(${originX} ${originY})" aria-hidden="true"><g>${motion}
    <g transform="scale(${left?-1:1} 1) rotate(${tilt})">${vanSprite()}</g>
    ${cue?`<g class="world-effect"><rect x="-14" y="-9" width="28" height="17" rx="5"/>${mark}</g>`:''}</g></g>`
}

// A board is immutable for the duration of a run. Cargo and legal moves are
// redrawn on every action, while streets and reserved sign positions stay put.
const cityLayouts=new WeakMap()

function cityLayout(board,narrow) {
  let plans=cityLayouts.get(board)
  if(!plans) {
    plans={}
    cityLayouts.set(board,plans)
  }
  const size=narrow?'compact':'wide'
  if(!plans[size]) {
    const {points,width,height}=layout(board,narrow)
    const roads=board.edges.map(edge=>roadGeometry(edge,points,narrow))
    const signs=board.nodes.map(node=>{
      const roles=['origin','drop','recovery'].filter(role=>board.parcels.some(parcel=>parcel[role]===node))
      return {node,reserved:signWidth(node,roles.length)}
    })
    const labels=markerPositions(roads,points,width,height,signs)
    plans[size]={points,width,height,roads,labels}
  }
  return plans[size]
}

function drawCity(board,state,actions,busy,feedback,narrow,names) {
  const {points,width,height,roads,labels}=cityLayout(board,narrow)
  const open=new Map()
  const streets=roads.map(road=>{
    const {edge}=road
    const index=edge.src===state.node?actions.findIndex(a=>a[0]==='move' && a[1]===edge.dst):-1
    if(index>=0) open.set(edge.dst,{edge,index})
    const cls='world-road'+(index>=0?' is-open':'')
    const attrs=index>=0 && !busy?` data-map-action="${index}"`:''
    const detail=esc(`${edge.src} to ${edge.dst}, ${edge.cost} ticks${edge.windows.length?', green at '+windowsText(edge):''}`)
    return {index,hit:attrs?roadHit(road,index):'',bed:`<g class="${cls}"${attrs}><title>${detail}</title>${roadPaint(road)}</g>`,
      tag:`<g class="${cls}"${attrs}><title>${detail}</title>${roadTag(road,state.t)}</g>`}
  }).sort((a,b)=>a.index-b.index)
  const signHits=busy?'':names.filter(name=>open.has(name.node)).map(({node,w})=>{
    const [x,y]=points[node], {dx,dy}=labels[node]
    return `<rect class="world-touch-sign" data-map-action="${open.get(node).index}" x="${x+dx-w/2-3}" y="${y+dy-24}" width="${w+6}" height="48" rx="8" aria-hidden="true"/>`
  }).join('')
  const stops=names.map(name=>stopMark(name,labels[name.node],points[name.node],state.node===name.node,open.get(name.node),busy))
  return `<svg class="world-board world-${narrow?'compact':'wide'}" viewBox="0 0 ${width} ${height}" role="group" aria-label="City map. You are at ${esc(state.node)}. Arrows mark one-way roads and numbers show their travel time in ticks.">
    ${streets.map(s=>s.hit).join('')}${signHits}${streets.map(s=>s.bed).join('')}${streets.map(s=>s.tag).join('')}${stops.join('')}${courier(state,points[state.node],roads,feedback)}</svg>`
}

export function streetMap(board,state,actions,busy=false,feedback=null) {
  const names=board.nodes.map(node=>stopName(board,state,node))
  return '<div class="map-scroller city-map">'+
    drawCity(board,state,actions,busy,feedback,false,names)+
    drawCity(board,state,actions,busy,feedback,true,names)+'</div>'
}

export function roadDetails(board) {
  return '<details id="streets"><summary>'+icon('road')+'Street list &amp; green departures</summary><ul class="street-list">'+board.edges.map(e=>
    '<li><span>'+esc(e.src)+' → '+esc(e.dst)+'</span><b>'+e.cost+' ticks</b>'+(e.windows.length?'<small>Green at ticks '+esc(windowsText(e))+'</small>':'')+'</li>'
  ).join('')+'</ul></details>'
}
