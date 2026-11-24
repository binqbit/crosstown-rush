// Reusable, locally drawn pieces. Each drawing fits a 48 × 38 lot; the
// placement pass reserves room for its roof, frontage and cast shadow.
const pieces = {
  cottage: `
    <path fill="#b6b398" d="m3 24 17-8 23 10-18 9z"/>
    <path fill="#f6dfb4" d="m6 15 15 6v13L6 27z"/><path fill="#cfb594" d="m21 21 16-7v13l-16 7z"/>
    <path fill="var(--roof)" d="m3 16 7-10 15 6-5 11z"/><path fill="var(--ridge)" d="m10 6 15-5 15 12-15 6z"/>
    <path fill="var(--roof)" d="m20 23 5-11 15 1-16 8z"/>
    <path fill="var(--window)" d="m9 21 4 1v4l-4-1zm6 3 3 1v5l-3-1zm10-2 4-2v5l-4 2zm7-3 3-1v4l-3 1z"/>
    <path fill="#e7cca1" d="M27 7V2l3-1v5z"/>`,
  terrace: `
    <path fill="#b6b398" d="m2 24 13-8 30 10-15 10z"/>
    <path fill="#f1d7b0" d="m4 15 25 9v11L4 26z"/><path fill="#c6ac88" d="m29 24 12-8v12l-12 7z"/>
    <path fill="var(--ridge)" d="m3 15 5-8 25 9-4 9z"/><path fill="var(--roof)" d="m8 7 12-6 23 13-10 3z"/>
    <path fill="none" stroke="var(--roof)" stroke-width="1.2" d="m13 11-4 7m12-4-4 8m12-5-4 8"/>
    <path fill="var(--window)" d="m7 19 3 1v4l-3-1zm5 4 3 1v6l-3-1zm7 0 3 1v4l-3-1zm5 4 3 1v6l-3-1zm8-4 3-2v5l-3 2zm5-3 2-1v4l-2 2z"/>
    <path fill="#9d8065" d="M13 9V4l3-1v5zm12 5V8l3-1v6z"/>`,
  shop: `
    <path fill="#b6b398" d="m2 25 18-8 25 10-16 9z"/>
    <path fill="#f5dfb4" d="m5 12 22 8v14L5 26z"/><path fill="#cfb189" d="m27 20 14-7v14l-14 7z"/>
    <path fill="var(--roof)" d="m4 12 15-8 24 8-16 9z"/><path fill="var(--ridge)" d="m8 12 12-6 18 6-11 6z"/>
    <path fill="var(--window)" d="m8 20 6 2v6l-6-2zm9 3 7 3v6l-7-3zm13-2 6-3v6l-6 3z"/>
    <path fill="#f5d995" d="m5 16 23 9-3 5-23-9z"/><path fill="var(--accent)" d="m6 16 4 2-3 5-4-2zm8 3 4 2-3 5-4-2zm8 3 4 2-3 5-4-2z"/>
    <path fill="#bea272" d="m3 27 7 3v3l-7-3z"/>`,
  shed: `
    <path fill="#b6b398" d="m1 25 18-9 27 11-18 9z"/>
    <path fill="#e8c89e" d="m3 15 25 10v9L3 24z"/><path fill="#bf9e7e" d="m28 25 14-9v11l-14 7z"/>
    <path fill="var(--roof)" d="m2 15 4-7 8 4 4-6 8 4 3-5 15 10-16 11z"/>
    <path fill="var(--ridge)" d="m6 8 12-6 8 3-12 7zm12-2 10-5 10 4-12 5z"/>
    <path fill="var(--window)" d="m7 19 6 2v7l-6-2zm10 4 7 3v6l-7-2zm14 1 9-5v6l-9 5z"/>
    <path fill="#dbb86d" d="m2 26 5-2 5 2-5 3zm0 1 5 2v4l-5-2z"/>`,
  hall: `
    <path fill="#b6b398" d="m2 26 18-8 24 9-18 9z"/>
    <path fill="#e8d2aa" d="m5 13 23 9v12L5 26z"/><path fill="#c3ad8c" d="m28 22 13-7v13l-13 6z"/>
    <path fill="var(--roof)" d="m3 14 9-10 17 7-2 12z"/><path fill="var(--ridge)" d="m12 4 12-4 19 14-16 8 2-11z"/>
    <path fill="var(--window)" d="m9 17 14 5v8l-14-5zm22 5 3-2v5l-3 2zm6-3 3-1v5l-3 1z"/>
    <path fill="#f2dbac" d="m10 17 2 1v9l-2-1zm5 2 2 1v9l-2-1zm5 2 2 1v9l-2-1z"/>
    <path fill="#ded2ad" d="m4 28 21 8 5-2-22-8z"/>`,
  tower: `
    <path fill="#b6b398" d="m4 26 13-8 26 8-17 9z"/>
    <path fill="#e7c89d" d="m5 20 21 7v8L5 28z"/><path fill="#c0a88a" d="m26 27 12-6v9l-12 5z"/>
    <path fill="var(--roof)" d="m3 20 12-6 25 6-14 8z"/>
    <path fill="#f5d9a7" d="m15 9 9 3v16l-9-4z"/><path fill="#c6a77e" d="m24 12 7-4v16l-7 4z"/>
    <path fill="var(--ridge)" d="m13 9 8-9 3 12z"/><path fill="var(--roof)" d="m21 0 12 8-9 5z"/>
    <circle cx="20" cy="16.5" r="2.5" fill="#fff3cd"/><path stroke="#78765e" fill="none" d="m20 15 .2 1.7 1 .6"/>
    <path fill="var(--window)" d="m8 23 4 2v4l-4-2zm9 3 4 1v4l-4-1zm12-1 5-2v4l-5 2z"/>`,
  wharf: `
    <path fill="#aad0c1" d="m1 21 12-8 13-2 19 9-1 9-18 7-22-8z"/>
    <path fill="#d6b584" d="m6 18 17-8 17 7-19 10z"/><path fill="#a98d69" d="m6 18 15 7v4L6 22zm15 7 19-8v4l-19 8z"/>
    <path fill="#d2a16b" d="M23 20V4l3-1v17z"/><path fill="none" stroke="#8a8269" stroke-width="1.3" d="M25 5 38 10 25 2zm11 5v7"/>
    <path fill="#e6c27d" d="m10 17 5-3 5 2-5 3z"/><path fill="#b58e61" d="m10 17 5 2v4l-5-3zm5 2 5-3v4l-5 3z"/>
    <path fill="#eff1d7" d="m25 31 7-3 6 1-7 3z"/><path fill="none" stroke="#d1e7d6" d="m5 26 6 2m24-4 5-2"/>`,
  garden: `
    <path fill="#c3cd9c" d="m1 22 16-12 16 1 12 8-13 12-17 2z"/>
    <path fill="#e6d9b0" d="m2 22 19-3 14-8 3 1-15 9-18 4z"/>
    <path fill="#b0bd8b" d="m8 25 7-4 7 2-7 5zm20-8 8-3 4 2-8 4z"/>
    <path stroke="#927d5e" stroke-width="1.4" d="m19 29 6-3m-5 1 .5 3m3-5 .5 3"/>
    <path fill="#788e70" d="M9 22V11h2v11zm21-7V6h2v9z"/>
    <path fill="#9caf81" d="M3 14 8 5l6 1 3 7-4 5-7-1zm22-5 4-8 6 2 3 6-4 5-6-1z"/>
    <path fill="#b7c899" d="m5 12 3-6 5 1 1 3-4 3zm22-4 3-6 4 2-1 3z"/>`,
  tree: `
    <ellipse cx="25" cy="31" rx="12" ry="4" fill="#bdbe94"/>
    <path fill="#8f8669" d="m20 17 3-1 1 16-3 1z"/>
    <path fill="#849d74" d="m9 19 1-9 7-7 9-1 9 5 2 8-4 8-9 4-9-2z"/>
    <path fill="#a9bc8c" d="m10 16 3-8 7-5 8 1 5 5-4 7-9 5-6-1z"/>
    <path fill="#c0cb9c" d="m15 10 4-5 6-1 3 3-6 1-3 4z"/>`
}

const palettes = [
  ['#b67f67','#cf9b79','#6f806e','#ac6c50'],
  ['#83978b','#afbf9f','#667e76','#9a674e'],
  ['#b59568','#d2b282','#758269','#9c6553'],
  ['#839795','#a7b4a3','#677b79','#ad7355'],
  ['#ba8b77','#d1ad91','#797f70','#68938a']
]

const landmarks = {
  Depot:'shed', Market:'shop', Library:'tower', Exchange:'hall', Station:'shed',
  Foundry:'shed', Harbor:'wharf', Park:'garden', Shelter:'cottage', Square:'hall'
}

function randomStream(seed) {
  let value=seed>>>0
  return ()=>{
    value=(Math.imul(value,1664525)+1013904223)>>>0
    return value/4294967296
  }
}

const number=n=>Math.round(n*10)/10

function streetSamples(roads) {
  const result=[]
  for(const road of roads) {
    const start=road.sample(0), middle=road.sample(.5), end=road.sample(1)
    const length=Math.hypot(start[0]-middle[0],start[1]-middle[1])+Math.hypot(end[0]-middle[0],end[1]-middle[1])
    const steps=Math.max(6,Math.ceil(length/4))
    for(let i=0;i<=steps;i++)result.push(road.sample(i/steps))
  }
  return result
}

// Grow the waterfront inward from the map edge nearest the harbor. Measure
// against the actual streets before smoothing the bank toward the open water.
function shore(plan,samples,random) {
  const {width,height,points}=plan, harbor=points.Harbor
  if(!harbor)return null
  const [hx,hy]=harbor
  const sides=[hx,width-hx,hy,height-hy]
  const side=sides.indexOf(Math.min(...sides))
  const along=side<2?height:width, across=side<2?width:height
  const center=side<2?hy:hx
  const radius=along*(.35+random()*.16), depth=Math.min(60,across*.15)
  const pts=[]
  const edgePoint=(t,d)=>side===0?[d,t]:side===1?[width-d,t]:side===2?[t,d]:[t,height-d]
  const nearest=samples.map(([x,y])=>[side<2?y:x,side===0?x:side===1?width-x:side===2?y:height-y])
  const phase=random()*7, n=Math.ceil(along/6)
  for(let i=0;i<=n;i++){
    const t=along*i/n
    let d=Math.max(0,1-Math.pow(Math.abs(t-center)/radius,2))*depth*(.83+.17*Math.sin(phase+t/31))
    for(const [position,distance] of nearest)if(Math.abs(position-t)<13)d=Math.min(d,distance-12)
    pts.push([t,Math.max(0,d)])
  }
  for(let i=1;i<=n;i++)pts[i][1]=Math.min(pts[i][1],pts[i-1][1]+3.6)
  for(let i=n-1;i>=0;i--)pts[i][1]=Math.min(pts[i][1],pts[i+1][1]+3.6)
  const bank=pts.map(([t,d])=>edgePoint(t,d).map(number).join(',')).join(' ')
  const water=bank+' '+[edgePoint(along,0),edgePoint(0,0)].map(p=>p.join(',')).join(' ')
  return {water,bank,rects:pts.map(([t,d])=>{
    const [x,y]=edgePoint(t,d)
    if(side===0)return [0,y-3,d+2,6]
    if(side===1)return [x-2,y-3,d+2,6]
    if(side===2)return [x-3,0,6,d+2]
    return [x-3,y-2,6,d+2]
  })}
}

// A small occupancy grid keeps entire lots, including rooftop overhangs, out
// of the street reserve. Sign positions reserve their largest possible size.
function freeLand({width,height,points,roads,labels},samples,coast) {
  const step=4, cols=Math.ceil(width/step), rows=Math.ceil(height/step)
  const occupied=new Uint8Array(cols*rows)
  function cells(x,y,w,h,check) {
    const left=Math.max(0,Math.floor(x/step)), right=Math.min(cols,Math.ceil((x+w)/step))
    const top=Math.max(0,Math.floor(y/step)), bottom=Math.min(rows,Math.ceil((y+h)/step))
    for(let j=top;j<bottom;j++)for(let i=left;i<right;i++) {
      if(check && occupied[j*cols+i])return false
      if(!check)occupied[j*cols+i]=1
    }
    return true
  }
  function mark(x,y,w,h){cells(x,y,w,h,false)}
  for(const [x,y] of Object.values(points))mark(x-14,y-15,28,25)
  for(const {rect} of Object.values(labels))mark(rect.x,rect.y,rect.w,rect.h)
  for(const [x,y] of samples)mark(x-7,y-7,14,14)
  for(const {tag} of roads)if(tag)mark(tag.x-tag.w/2,tag.y-8,tag.w,16)
  for(const rect of coast?.rects??[])mark(...rect)
  return {
    fit(x,y,w,h){
      const left=x-w/2, top=y-h/2
      if(left<0 || top<0 || left+w>width || top+h>height || !cells(left,top,w,h,true))return false
      mark(left,top,w,h)
      return true
    }
  }
}

const blocks={
  courtyard:[['terrace',31,2,36],['terrace',52,11,36],['shop',5,16,37],['cottage',29,24,33]],
  square:[['hall',23,0,46],['tree',64,17,17],['shop',49,15,37],['tree',18,26,17]],
  market:[['shop',31,0,40],['terrace',54,10,34],['shop',8,13,39],['shop',32,23,32]],
  works:[['shed',32,3,44],['shed',48,16,39],['shed',7,16,38]],
  close:[['tower',32,0,44],['cottage',55,16,31],['terrace',7,18,39],['tree',39,31,18]],
  common:[['garden',12,8,60],['tree',61,10,22],['tree',48,26,23],['tree',30,29,21]],
  quay:[['shed',30,0,41],['wharf',44,15,46],['shop',7,17,36]]
}
const specialBlock={Depot:'works',Market:'market',Library:'close',Exchange:'square',Station:'works',Foundry:'works',Harbor:'quay',Park:'common',Square:'square'}

function cityLots(plan,samples,coast,random) {
  const {board,points,roads,width,height}=plan
  const land=freeLand(plan,samples,coast)
  const lots=[]
  function place(piece,x,y,w) {
    const h=blocks[piece]?w*.62:w*38/48
    if(!land.fit(x,y,w,h))return false
    lots.push({piece,x:number(x-w/2),y:number(y-h/2),w:number(w),h:number(h),tone:Math.floor(random()*palettes.length)})
    return true
  }

  // Try a shared city block with its main building near each named stop.
  // Dense junctions can still fit a single landmark on a smaller lot.
  for(const node of [...board.nodes].sort()) {
    if(!Object.hasOwn(landmarks,node))continue
    const piece=landmarks[node]
    const [x,y]=points[node], angle=random()*Math.PI*2
    let placed=false
    for(const [kind,w] of [[specialBlock[node]||'courtyard',80],[piece,46],[piece,33]]){
      for(const radius of [32,46,62,75]){
        for(let i=0;i<12;i++){
          const theta=angle+i*Math.PI/6
          placed=place(kind,x+Math.cos(theta)*radius,y+Math.sin(theta)*radius,w)
          if(placed)break
        }
        if(placed)break
      }
      if(placed)break
    }
  }

  // Lay down connected terraces with a common paving slab and courtyard.
  // Adjacent districts keep a deliberately quiet grass or stone ground.
  const neighbourhoods=['courtyard','market','courtyard','works','close','common','square']
  const blockAttempts=Math.ceil(width*height/270)
  for(let i=0;i<blockAttempts;i++){
    const w=58+random()*35
    const kind=neighbourhoods[Math.floor(random()*neighbourhoods.length)]
    place(kind,random()*width,random()*height,w)
  }

  const housing=['cottage','terrace','terrace','shop','shed','garden']
  // Alternating frontages follow the actual tangent of a street. A missing
  // lot is simply left as open ground at a junction or tightly packed sign.
  for(const road of roads){
    const [x,y]=road.sample(0), [u,v]=road.sample(1)
    const n=Math.max(1,Math.floor(Math.hypot(u-x,v-y)/30))
    for(let i=0;i<n;i++){
      const t=(i+.5)/n, [cx,cy]=road.sample(t)
      const [ax,ay]=road.sample(t-.015), [bx,by]=road.sample(t+.015)
      const length=Math.hypot(bx-ax,by-ay)||1
      for(const side of [-1,1]){
        const d=side*(24+random()*11)
        const piece=housing[Math.floor(random()*housing.length)]
        place(piece,cx-(by-ay)/length*d,cy+(bx-ax)/length*d,24+random()*12)
      }
    }
  }
  // Infill closes the blocks behind the frontages. Trees occupy the smaller
  // pockets left between lots, junctions and the map's edge.
  for(const isTree of [false,true]){
    const pitch=isTree?22:33
    const phase=random()*pitch
    for(let row=0;row*pitch<height+pitch/2;row++){
      const y=(row+.5)*pitch
      for(let col=-1;col*pitch<width;col++){
        const x=(col+.45+row%2*.5)*pitch+phase
        const w=isTree?10+random()*10:21+random()*14
        const kind=isTree?'tree':housing[Math.floor(random()*housing.length)]
        place(kind,x+(random()-.5)*pitch*.6,y+(random()-.5)*pitch*.6,w)
      }
    }
  }
  return lots
}

// Broad fields of paving and grass beneath the lots. These polygons have no
// outlines: only the graph's streets receive curbs and lane markings.
function districtGround(width,height,random) {
  const colors=['#dbd6b4','#e5d9b9','#e8dabc','#d5d4b0','#e2d8b7','#ced3ac']
  const sites=[]
  const cols=Math.ceil(width/105), rows=Math.ceil(height/100)
  for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
    sites.push({x:(i+.2+.6*random())*width/cols,y:(j+.2+.6*random())*height/rows,color:colors[Math.floor(random()*colors.length)]})
  }
  return sites.map(site=>{
    let polygon=[[0,0],[width,0],[width,height],[0,height]]
    for(const neighbor of sites){
      if(neighbor===site)continue
      const nx=neighbor.x-site.x,ny=neighbor.y-site.y
      const mid=(neighbor.x**2+neighbor.y**2-site.x**2-site.y**2)/2
      const cut=[]
      for(let i=0;i<polygon.length;i++){
        const a=polygon[i], b=polygon[(i+1)%polygon.length]
        const from=a[0]*nx+a[1]*ny-mid, to=b[0]*nx+b[1]*ny-mid
        if(from<=0)cut.push(a)
        if((from<=0)!==(to<=0)){
          const t=from/(from-to)
          cut.push([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t])
        }
      }
      polygon=cut
    }
    return `<polygon fill="${site.color}" points="${polygon.map(p=>p.map(number).join(',')).join(' ')}"/>`
  }).join('')
}

function blockSymbol(kind,id) {
  const park=kind==='common', stone=kind==='works'||kind==='quay'
  const surface=park?'#bfca9f':stone?'#d1c4a3':'#e5d1aa'
  const curb=park?'#a9b68e':stone?'#baae91':'#c2ae8b'
  const buildings=blocks[kind].map(([piece,x,y,w],index)=>
    `<use href="#${id}-${piece}" x="${x}" y="${y}" width="${w}" height="${number(w*38/48)}"${index===1?' style="--roof:#879991;--ridge:#adb7a0"':''}/>`).join('')
  return `<symbol id="${id}-${kind}" viewBox="0 0 91 56">
    <path fill="${curb}" d="M1 26 40 7 89 25v5L49 55 1 33z"/>
    <path fill="${surface}" d="M1 26 41 6 90 25 49 52z"/>
    <path d="m5 26 36-17 44 16-37 23z" fill="none" stroke="${park?'#dce0b7':'#f3e0b9'}" stroke-width="1.2"/>
    ${buildings}</symbol>`
}

export function cityScenery(plan) {
  const {width,height,roads,narrow,seed}=plan
  const id='city-'+(seed>>>0).toString(36)+(narrow?'-n':'-w')
  const random=randomStream((seed>>>0)^0x62bead07)
  const samples=streetSamples(roads), coast=shore(plan,samples,random)
  const lots=cityLots(plan,samples,coast,random)
  const kinds=[...new Set(lots.map(lot=>lot.piece))]
  const primitives=new Set(kinds.flatMap(kind=>blocks[kind]?blocks[kind].map(([piece])=>piece):[kind]))
  const symbols=[...primitives].map(kind=>`<symbol id="${id}-${kind}" viewBox="0 0 48 38">${pieces[kind]}</symbol>`).join('')+
    kinds.filter(kind=>blocks[kind]).map(kind=>blockSymbol(kind,id)).join('')
  const tones=palettes.map(([roof,ridge,window,accent])=>`--roof:${roof};--ridge:${ridge};--window:${window};--accent:${accent}`)
  const ink=id+'-ink'
  const streets=roads.map(road=>road.path).join(' ')
  // The same street paths carve the paving and carry the playable lanes.
  const paving=`<path d="${streets}" fill="none" stroke="#c9b998" stroke-width="19"/><path d="${streets}" fill="none" stroke="#f2e4bd" stroke-width="17"/>`
  const waterfront=coast?`<g class="city-waterfront"><polygon points="${coast.water}" fill="#a5cbbf"/><polyline points="${coast.bank}" fill="none" stroke="#afac86" stroke-width="2.1"/><polygon points="${coast.water}" fill="url(#${id}-waves)"/></g>`:''
  const frontage=tones.map((style,tone)=>`<g style="${style}">${lots.filter(lot=>lot.tone===tone).map(({piece,x,y,w,h})=>
    `<use class="city-lot city-${piece}" href="#${id}-${piece}" x="${x}" y="${y}" width="${w}" height="${h}"/>`).join('')}</g>`).join('')
  return `<g class="world-scenery" aria-hidden="true" pointer-events="none"><defs>${symbols}<pattern id="${ink}" patternUnits="userSpaceOnUse" width="27" height="23"><path d="m4 3 2-.5m12 9 2-.5m-9 7 1 .2" stroke="#ab9d79" stroke-width=".8" opacity=".45"/></pattern>
    <pattern id="${id}-waves" patternUnits="userSpaceOnUse" width="27" height="21"><path d="m3 6 7-1m5 10 5-1" fill="none" stroke="#d1e2cd" stroke-width="1.2"/></pattern></defs>
    <rect width="${width}" height="${height}" fill="#e6dabb"/>${districtGround(width,height,random)}<rect width="${width}" height="${height}" fill="url(#${ink})"/>
    ${waterfront}${paving}${frontage}</g>`
}
