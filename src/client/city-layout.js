// Use public city identity only. A price change or a remix keeps the same streets.
function citySeed(board, day) {
  const connections = board.edges.map(({src, dst}) => JSON.stringify([src, dst])).sort()
  const key = JSON.stringify([day, board.start, [...board.nodes].sort(), connections])
  let hash = 2166136261
  for (let i = 0; i < key.length; i++) hash = Math.imul(hash ^ key.charCodeAt(i), 16777619)
  return hash >>> 0
}

function randomStream(seed) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return seed / 4294967296
  }
}

const distance = (a,b) => Math.hypot(b[0]-a[0],b[1]-a[1])
const orient = (a,b,c) => (b[0]-a[0])*(c[1]-a[1]) - (b[1]-a[1])*(c[0]-a[0])

function segmentDistance(point,a,b) {
  const dx=b[0]-a[0], dy=b[1]-a[1]
  const t=Math.max(0,Math.min(1,((point[0]-a[0])*dx+(point[1]-a[1])*dy)/(dx*dx+dy*dy||1)))
  return Math.hypot(point[0]-a[0]-t*dx,point[1]-a[1]-t*dy)
}

// Compare placements on a staggered grid. Bad crossings and streets that run
// through another junction cost more than a slightly longer block.
function placeStops(board,slots,random,narrow) {
  const count=slots.length, names=[...board.nodes].sort()
  const links = []
  for (const edge of board.edges) {
    const a = names.indexOf(edge.src), b = names.indexOf(edge.dst)
    links.push([Math.min(a,b), Math.max(a,b)])
  }
  links.sort(([a,b],[c,d]) => a-c || b-d)
  const streets=[], ids=Array.from({length:count},()=>new Int16Array(count))
  for(let a=0;a<count;a++)for(let b=a;b<count;b++){
    ids[a][b]=ids[b][a]=streets.length
    streets.push({a,b,length:distance(slots[a],slots[b]),clearance:slots.map((p,i)=>{
      if(i===a || i===b)return 0
      const deficit=Math.max(0,30-segmentDistance(p,slots[a],slots[b]))
      return deficit*deficit*.33
    })})
  }
  const conflicts=streets.map(({a,b})=>streets.map(({a:c,b:d})=>{
    const A=slots[a], B=slots[b], C=slots[c], D=slots[d]
    if(a===c || a===d || b===c || b===d)return 0
    return orient(A,B,C)*orient(A,B,D)<0 && orient(C,D,A)*orient(C,D,B)<0 ? 300 : 0
  }))
  const start=names.indexOf(board.start)
  const side=random()>.5
  const cost=order=>{
    const [x,y]=slots[order[start]]
    let total=narrow ? y*.06 : (side?x:-x)*.04
    const used=[]
    for(const [a,b] of links){
      const id=ids[order[a]][order[b]], street=streets[id]
      total+=street.length*street.length/3500
      for(let n=0;n<names.length;n++)total+=street.clearance[order[n]]
      for(const previous of used)total+=conflicts[id][previous]
      used.push(id)
    }
    return total
  }
  // Include unused lots in swaps so a narrow city can leave a courtyard.
  let best = Infinity, arrangement
  const iterations = 135 * count
  const attempts = links.length > 15 ? 3 : 1
  for (let attempt = 0; attempt < attempts; attempt++) {
    const order = slots.map((_, i) => i)
    for (let i = count - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1))
      const temp = order[i]
      order[i] = order[j]
      order[j] = temp
    }
    let current = cost(order)
    if (current < best) { best = current; arrangement = order.slice() }
    for (let i = 0; i < iterations; i++) {
      const a = Math.floor(random() * names.length), b = Math.floor(random() * count)
      if (a === b) continue
      const slot = order[a]
      order[a] = order[b]
      order[b] = slot
      const next = cost(order)
      const temperature = 160 * (1 - i / iterations) ** 2 + .05
      if (next < current || random() < Math.exp((current - next) / temperature)) {
        current = next
        if (next < best) { best = next; arrangement = order.slice() }
      } else {
        order[b] = order[a]
        order[a] = slot
      }
    }
  }
  return Object.fromEntries(names.map((node,i)=>[node,slots[arrangement[i]]]))
}

function streetCurve(edge,points,bend) {
  const [x,y]=points[edge.src], [endX,endY]=points[edge.dst]
  const dx=endX-x, dy=endY-y, length=Math.hypot(dx,dy)||1
  const cx=(x+endX)/2-dy/length*bend, cy=(y+endY)/2+dx/length*bend
  const sample=t=>[(1-t)**2*x+2*(1-t)*t*cx+t*t*endX,(1-t)**2*y+2*(1-t)*t*cy+t*t*endY]
  return {edge,x,y,cx,cy,endX,endY,sample,path:`M${x} ${y}Q${cx.toFixed(2)} ${cy.toFixed(2)} ${endX} ${endY}`}
}

function routeStreet(edge,board,points,width,height,random) {
  const opposite=board.edges.some(e=>e.src===edge.dst && e.dst===edge.src)
  const other=board.nodes.filter(n=>n!==edge.src && n!==edge.dst).map(n=>points[n])
  const sign=opposite || random()>.5 ? 1 : -1
  const initial=opposite ? 38 : (4+random()*10)
  let best, bestPenalty=Infinity
  for(const bend of [initial,-initial,30,-30,54,-54,86,-86,120,-120,162,-162,210,-210]){
    if(opposite && bend<0)continue  // Each direction keeps its own side.
    const road=streetCurve(edge,points,bend*sign)
    let clearance=1000, outside=0
    for(let i=1;i<20;i++){
      const p=road.sample(i/20)
      for(const q of other)clearance=Math.min(clearance,distance(p,q))
      outside=Math.max(outside,12-p[0],12-p[1],p[0]+12-width,p[1]+12-height)
    }
    const penalty=Math.max(0,27-clearance)**2+outside**2+Math.abs(bend)*.015
    if(penalty<bestPenalty){best=road;bestPenalty=penalty}
    if(clearance>=27 && !outside)break
  }
  return best
}

// Crossings without a stop are overpasses. Mark the upper road in a stable
// paint order, so the bridge does not flip when the van changes streets.
function markOverpasses(roads) {
  const samples = 14
  const segments = roads.map(road => Array.from({length:samples + 1}, (_, i) => road.sample(i / samples)))
  for (const [i, road] of roads.entries()) {
    road.bridges = []
    for (let j = 0; j < i; j++) {
      for (let a = 0; a < samples; a++) for (let b = 0; b < samples; b++) {
        const p = segments[i][a], q = segments[i][a + 1], r = segments[j][b], s = segments[j][b + 1]
        if (orient(p,q,r) * orient(p,q,s) >= 0 || orient(r,s,p) * orient(r,s,q) >= 0) continue
        const u = orient(r,s,p) / (orient(r,s,p) - orient(r,s,q))
        const t = (a + u) / samples, center = road.sample(t)
        if ([segments[i][0], segments[i][samples], segments[j][0], segments[j][samples]].some(node => distance(center,node) < 18)) continue
        const ahead = road.sample(t + .001)
        const along = .011 / (distance(center,ahead) || 1)
        const [x,y] = road.sample(Math.max(0,t - along))
        const [endX,endY] = road.sample(Math.min(1,t + along))
        road.bridges.push({center,path:`M${x.toFixed(1)} ${y.toFixed(1)}L${endX.toFixed(1)} ${endY.toFixed(1)}`})
      }
    }
  }
}

export function cityStreets(board,narrow,day='') {
  const seed=citySeed(board,day), random=randomStream(seed)
  const count=board.nodes.length, width=narrow?360:710
  const columns=Math.min(count,narrow?3:count>10?5:4), rows=Math.ceil(count/columns)
  const height=narrow ? Math.max(240,rows*99+24) : Math.max(300,rows*110+38)
  const slots=[]
  // Offset the inner junctions along avenues or across alternating blocks.
  // Keep the perimeter inset so every endpoint still has room for its sign.
  const avenues=seed%3
  const bend=(random()>.5?1:-1)*(narrow?20:45)
  for(let row=0;row<rows;row++)for(let column=0;column<columns;column++){
    const u=columns>1?column/(columns-1):.5, v=rows>1?row/(rows-1):.5
    const offsetX=avenues===0 ? 2*v-1 : avenues===1 ? (row%2?1:-1) : Math.sin(v*Math.PI)
    const offsetY=avenues===0 ? 1-2*u : avenues===1 ? Math.sin(u*Math.PI) : (column%2?1:-1)
    const x=47+u*(width-94)+Math.sin(u*Math.PI)*offsetX*bend
    const y=49+v*(height-98)+Math.sin(v*Math.PI)*offsetY*bend*.55
    slots.push([Math.round(x+(random()-.5)*22),Math.round(y+(random()-.5)*22)])
  }
  // A curved bypass can introduce extra crossings even when its straight line
  // scores well. Try another placement on busy blocks and keep the clearest.
  const edges=[...board.edges].sort((a,b)=>a.src<b.src?-1:a.src>b.src?1:a.dst<b.dst?-1:a.dst>b.dst?1:0)
  let best, fewest=Infinity
  for(let attempt=0;attempt<3;attempt++){
    const points=placeStops(board,slots,random,narrow)
    const roads=edges.map(e=>routeStreet(e,board,points,width,height,random))
    markOverpasses(roads)
    const crossings=roads.reduce((n,road)=>n+road.bridges.length,0)
    if(crossings<fewest){best={board,narrow,seed,width,height,points,roads};fewest=crossings}
    if(fewest<=2)break
  }
  return best
}
