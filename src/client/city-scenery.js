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
  // Larger address buildings use permanent silhouettes, so a market or a
  // station is recognizable even when tomorrow's street layout changes.
  depot: `
    <path fill="#bcaa8c" d="m1 26 18-11 28 10-16 12z"/>
    <path fill="#ce8653" d="m3 15 25 6v15L3 26z"/><path fill="#9a6046" d="m28 21 15-8v14l-15 9z"/>
    <path fill="#435f61" d="m1 14 15-9 29 7-17 11z"/><path fill="#739190" d="m5 13 12-6 21 5-12 7z"/>
    <path fill="#354f50" d="m6 18 6 2v8l-6-2zm9 3 7 2v9l-7-3z"/>
    <path fill="#ffc27c" d="m5 18 8 2v2l-8-2zm9 3 9 2v2l-9-2z"/><path fill="#f5dbae" d="m31 22 8-4v3l-8 5z"/>
    <path fill="#eaa94d" d="m1 28 5-2 6 2-6 3z"/><path fill="#b7783c" d="m1 28 5 3v4l-5-3zm5 3 6-3v4l-6 3z"/>`,
  bazaar: `
    <path fill="#c8af84" d="m1 23 18-10 28 10-16 13z"/>
    <path d="M5 17v10m22-4v10m14-18v10" fill="none" stroke="#835e42" stroke-width="2"/>
    <path fill="#bc493b" d="m2 17 7-11 16 4 16-3 5 9-17 10z"/>
    <path fill="#ffdc95" d="m9 6 4 1-6 12-4-2zm8 2 4 1-5 13-5-2zm8 2 4-1 5 13-5 3zm9-2 4-1 6 9-5 3z"/>
    <path fill="#864b38" d="m3 18 26 9 16-10v3l-16 10-26-9z"/>
    <path fill="#e6ae66" d="m5 25 19 6-4 4-18-7z"/><path fill="#e67c48" d="m8 23 6 2-3 2-6-2z"/><path fill="#6b8953" d="m16 26 6 2-3 2-6-2z"/>`,
  readingroom: `
    <path fill="#bbb292" d="m1 25 18-10 27 10-18 12z"/><path fill="#e4c498" d="m4 16 23 7v11L4 26z"/>
    <path fill="#b09277" d="m27 22 15-8v12l-15 9z"/><path fill="#396966" d="m1 16 11-11 14 6 17 2-17 12z"/>
    <path fill="#77a397" d="m12 5 13-4 18 12-17 9z"/><path fill="#f8ddb0" d="m2 17 9-8 14 14z"/>
    <path fill="#455d5b" d="m6 19 16 5v7l-16-5zm24 4 4-3v6l-4 2zm6-4 4-2v6l-4 2z"/>
    <path fill="#f9ddb2" d="m6 18 2 .7v9l-2-.7zm6 2 2 .7v10l-2-.7zm7 2 2 .7v10l-2-.7z"/>
    <path fill="#d2ac80" d="m2 27 24 8-3 2-23-8z"/>`,
  platform: `
    <path fill="#b7ae97" d="m1 27 18-10 28 7-18 12z"/><path fill="#806549" d="m3 28 25 7 17-10v2L29 37 3 30z"/>
    <path fill="#d9b478" d="m7 14 24 7v11L7 25z"/><path fill="#ab8767" d="m31 21 10-6v12l-10 5z"/>
    <path fill="#487a71" d="m3 15 5-7 21 6 11-5 6 6-15 10z"/><path fill="#8fb2a0" d="m8 8 12-6 20 7-11 5z"/>
    <path d="M5 18v10m25-5v11m13-17v8" stroke="#50645a" stroke-width="1.6"/>
    <path fill="#89604c" d="m16 10 5 1v14l-5-2z"/><circle cx="18.5" cy="11" r="4.2" fill="#fff0c6" stroke="#754e3a" stroke-width="1.5"/>
    <path d="M18.5 8.5V11l2 1" stroke="#344a44" fill="none"/>`,
  chimney: `
    <path fill="#bcaf95" d="m1 25 16-10 27 9-16 13z"/><path fill="#a25a45" d="m3 17 23 7v11L3 27z"/>
    <path fill="#864e40" d="m26 24 17-9v12l-17 8z"/><path fill="#526a69" d="m2 17 7-7 6 5 7-6 7 7 12-6 4 6-19 10z"/>
    <path fill="#bf694c" d="m30 2 5-1 2 19-8 4z"/><path fill="#efbb8a" d="m30 5 5-1 .4 3-5.6 1zm0 6 6-1 .2 2.5-6.5 1.6z"/>
    <path fill="#475c5a" d="m6 20 5 2v5l-5-1zm8 3 5 2v6l-5-2zm7 3 3 1v5l-3-1z"/>`,
  lighthouse: `
    <path fill="#88aba4" d="m1 26 16-9 28 6-14 12-20 1z"/><path fill="#d5c09a" d="m5 25 14-7 23 7-13 8z"/>
    <path fill="#f6deae" d="m20 9 6-2 5 22-8 3-7-2z"/><path fill="#b44f3f" d="m18 17 10-2 1 5-12 3zm2-8 6-2 1 4-8 2z"/>
    <path fill="#425d60" d="m17 8 1-5 5-3 6 4v3l-6 3z"/><path fill="#ffe39c" d="m20 4 3-1 3 1v3l-3 1-3-1z"/>
    <path fill="#839f96" d="m6 28 6 1 3 1-6 .5zm25 1 7-3-2 3z"/>`,
  shelter: `
    <path fill="#b5b495" d="m1 25 18-9 27 8-18 12z"/><path fill="#e9c88c" d="m4 16 24 7v11L4 26z"/>
    <path fill="#b69d72" d="m28 23 13-9v13l-13 7z"/><path fill="#476f5c" d="m1 17 10-13 14 5 17 5-15 11z"/>
    <path fill="#82a57b" d="m11 4 13-4 20 14-17 8z"/><path fill="#f7dda0" d="m3 17 8-9 13 15z"/>
    <path fill="#7f563d" d="m10 20 6 2v8l-6-2z"/><path fill="#5c816f" d="m20 24 5 1v5l-5-1zm10 0 6-3v5l-6 4z"/>
    <path fill="#e9ab59" d="m5 27 18 6-3 2-17-6z"/>`,
  arcade: `
    <path fill="#c6af8c" d="m1 25 18-10 27 9-17 13z"/><path fill="#d69c77" d="m3 15 26 8v12L3 26z"/>
    <path fill="#af765a" d="m29 23 14-8v12l-14 8z"/><path fill="#628d83" d="m2 15 2-5 11-7 28 8 3 5-17 10z"/>
    <path d="m5 11 24 8 12-7m-25-8 25 8" fill="none" stroke="#b4c8aa" stroke-width="1.8"/>
    <path fill="#785b4c" d="M6 26v-5q1-5 4 0v7zm7 3v-6q1-4 4 1v6zm7 2v-6q2-4 4 1v6zm12-6q1-4 3-4v7l-3 2zm5-3q1-4 3-4v7l-3 2z"/>`,
  fountain: `
    <path fill="#bbaf93" d="m1 25 18-11 27 9-18 14z"/><path fill="#e3cfa6" d="m2 23 19-10 24 9-17 12z"/>
    <ellipse cx="24" cy="24" rx="14" ry="6" fill="#918e77"/><ellipse cx="24" cy="22.5" rx="14" ry="6" fill="#90b8ac"/>
    <path fill="#c3c7a3" d="m21 8 5-1 1 16-6 2z"/><ellipse cx="24" cy="12" rx="7" ry="3" fill="#c4bca0"/>
    <path d="M23 12Q19 3 16 17m8-6q4-11 8 5" fill="none" stroke="#9ac6be" stroke-width="1.8"/>
    <circle cx="24" cy="6" r="2.7" fill="#739c91"/>`,
  glasshouse: `
    <path fill="#a6b38e" d="m1 23 17-9 27 8-16 13z"/><path fill="#96bba4" d="m4 16 13-10 22 7 4 13-14 8-25-8z"/>
    <path fill="#bad5b6" d="m4 16 7-9 11-6 17 12-12 9z"/><path d="m4 16 23 6 12-9m-12 9 2 10m-19-14 1-10 18 6 6-4m-17 10 1-9 9-6" fill="none" stroke="#618879" stroke-width="1.5"/>
    <path fill="#708e63" d="m5 26 22 6 1 2-23-6zm25 5 12-7v3l-12 7z"/>`,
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
  Depot:'depot', Market:'bazaar', Library:'readingroom', Exchange:'tower', Station:'platform',
  Foundry:'chimney', Harbor:'wharf', Park:'garden', Shelter:'shelter', Square:'fountain',
  Gardens:'glasshouse', Arcade:'arcade', Bridge:'hall', Quay:'lighthouse'
}

// The skyline, planting, roof materials and shoreline come from one local
// building tradition. Both screen layouts draw the same town character.
const quarters = [
  {
    name:'brick-port', feature:'freightYard', anchors:['Harbor','Quay','Foundry'], ground:['#c0c6b7','#ced0bc','#c6c9b8','#bdc4b6','#cfd0bb','#c5caaa'], water:'#76aeb2',
    districts:['works','quay','courtyard','works','close','market'], homes:['shed','terrace','shed','shop','terrace'],
    tones:[0,0,3,4], treePitch:29, grain:'m3 6h4m9 6h3m5 5h2'
  },
  {
    name:'garden-town', feature:'parkBasin', anchors:['Gardens','Park','Library'], ground:['#b9cda4','#d0d9b4','#c7d5ac','#c0cfa0','#d7ddbb','#b4c791'], water:'#9bc4b0',
    districts:['common','gardenCourt','courtyard','common','close','square'], homes:['cottage','garden','terrace','cottage','garden'],
    tones:[1,2,1,4], treePitch:18, grain:'m5 5 1 2 1-2m10 8 .8 1.5 1-2'
  },
  {
    name:'market-town', feature:'merchantCourt', anchors:['Market','Arcade','Exchange'], ground:['#efdbb4','#e4cfac','#e9d3b5','#dfcdb0','#ead8b8','#d3ccab'], water:'#97c2bc',
    districts:['market','courtyard','arcadeCourt','market','close','square'], homes:['shop','terrace','shop','cottage','terrace'],
    tones:[4,2,0,2], treePitch:26, grain:'m3 5 2-.5m12 8 2-.5m-8 6 1 .2'
  }
]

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
  const built=1, water=2
  function cells(x,y,w,h,mark,avoid=0) {
    const left=Math.max(0,Math.floor(x/step)), right=Math.min(cols,Math.ceil((x+w)/step))
    const top=Math.max(0,Math.floor(y/step)), bottom=Math.min(rows,Math.ceil((y+h)/step))
    for(let j=top;j<bottom;j++)for(let i=left;i<right;i++) {
      const index=j*cols+i
      if(occupied[index]&avoid)return false
      if(mark)occupied[index]|=mark
    }
    return true
  }
  function mark(x,y,w,h){cells(x,y,w,h,built)}
  for(const [x,y] of Object.values(points))mark(x-14,y-15,28,25)
  for(const {rect} of Object.values(labels))mark(rect.x,rect.y,rect.w,rect.h)
  for(const [x,y] of samples)mark(x-7,y-7,14,14)
  for(const {tag} of roads)if(tag)mark(tag.x-tag.w/2,tag.y-8,tag.w,16)
  for(const rect of coast?.rects??[])cells(...rect,water)
  return {
    fit(x,y,w,h,tidal){
      const left=x-w/2, top=y-h/2
      if(left<0 || top<0 || left+w>width || top+h>height || !cells(left,top,w,h,0,tidal?built:built|water))return false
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
  quay:[['shed',30,0,41],['shed',44,15,43],['shop',7,17,36]],
  gardenCourt:[['tree',31,2,24],['garden',49,8,38],['garden',8,18,40],['cottage',34,20,34]],
  arcadeCourt:[['terrace',30,0,43],['shop',6,16,38],['terrace',49,12,40],['shop',33,24,30]],
  freightYard:[['shed',38,1,42]],
  parkBasin:[['tree',9,5,20],['tree',22,0,24],['tree',65,9,24],['tree',62,27,17]],
  merchantCourt:[['terrace',28,0,40],['shop',50,9,38]]
}

function cityLots(plan,samples,coast,random,quarter) {
  const {board,points,roads,width,height}=plan
  const land=freeLand(plan,samples,coast)
  const lots=[]
  function place(piece,x,y,w,address) {
    const h=blocks[piece]?w*.62:w*38/48
    if(!land.fit(x,y,w,h,piece==='wharf'||piece==='lighthouse'))return false
    lots.push({piece,x:number(x-w/2),y:number(y-h/2),w:number(w),h:number(h),
      tone:quarter.tones[Math.floor(random()*quarter.tones.length)],address})
    return true
  }

  // A landmark belongs to the nearest named junction. Never attach one to a
  // neighbouring address just because its city block has a larger empty lot.
  for(const node of [...board.nodes].sort()) {
    if(!Object.hasOwn(landmarks,node))continue
    const piece=landmarks[node]
    const [x,y]=points[node], angle=random()*Math.PI*2
    let placed=false
    const nearThisStop=(px,py,dist)=>board.nodes.every(other=>other===node || Math.hypot(points[other][0]-px,points[other][1]-py)>=dist)
    for(const w of [58,47,37,28]){
      for(const radius of [25,32,40,48,56,64,73]){
        for(let i=0;i<16;i++){
          const theta=angle+i*Math.PI/8
          const px=x+Math.cos(theta)*radius, py=y+Math.sin(theta)*radius
          if(!nearThisStop(px,py,radius))continue
          placed=place(piece,px,py,w,node)
          if(placed)break
        }
        if(placed)break
      }
      if(placed)break
    }
    if(!placed) {
      const pockets=[]
      for(let py=Math.max(10,y-85);py<=Math.min(height-10,y+85);py+=4){
        for(let px=Math.max(11,x-85);px<=Math.min(width-11,x+85);px+=4){
          const d=Math.hypot(px-x,py-y)
          if(d<=85 && nearThisStop(px,py,d))pockets.push({px,py,d})
        }
      }
      pockets.sort((a,b)=>a.d-b.d)
      for(const w of [27,22,17]){
        if(pockets.some(({px,py})=>place(piece,px,py,w,node)))break
      }
    }
  }

  // Give the biggest open block near the relevant stop to a freight yard,
  // public garden or merchants' court. It must meet the same clearances.
  const anchor=quarter.anchors.find(node=>Object.hasOwn(points,node))
  if(anchor) {
    const [x,y]=points[anchor], phase=random()*2*Math.PI
    let placed=false
    for(const w of [118,96,76,61]){
      for(const radius of [55,74,93,112]){
        for(let i=0;i<16;i++){
          const a=phase+i*Math.PI/8
          placed=place(quarter.feature,x+Math.cos(a)*radius,y+Math.sin(a)*radius,w)
          if(placed)break
        }
        if(placed)break
      }
      if(placed)break
    }
  }

  // Lay down connected terraces with a common paving slab and courtyard.
  // Adjacent districts keep a deliberately quiet grass or stone ground.
  const neighbourhoods=quarter.districts
  const blockAttempts=Math.ceil(width*height/420)
  for(let i=0;i<blockAttempts;i++){
    const w=58+random()*35
    const kind=neighbourhoods[Math.floor(random()*neighbourhoods.length)]
    place(kind,random()*width,random()*height,w)
  }

  const housing=quarter.homes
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
    const pitch=isTree?quarter.treePitch:42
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
function districtGround(width,height,random,colors) {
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

const districtScenes={
  freightYard:`
    <path fill="#687b76" d="m4 27 33-14 41 15-29 17z"/>
    <path fill="#df9b57" d="m9 26 13-6 10 3-13 7z"/><path fill="#a96946" d="m9 26 10 4v6L9 32zm10 4 13-7v6l-13 7z"/>
    <path fill="#5b9790" d="m25 32 15-8 12 4-16 9z"/><path fill="#3f716b" d="m25 32 11 5v6l-11-5zm11 5 16-9v6l-16 9z"/>
    <path fill="#b45e41" d="m43 37 13-7 10 4-13 7z"/><path fill="#884b3c" d="m43 37 10 4v6l-10-4zm10 4 13-7v6l-13 7z"/>
    <path d="M16 31V14l2-1v16m0-15 22-9 6 3-25 12zM40 6v9" fill="none" stroke="#c28e48" stroke-width="2.3"/>`,
  parkBasin:`
    <path d="M8 26 39 10l43 14-32 22z" fill="#adbd8c" stroke="#dde0b3"/>
    <path fill="#dcd5a3" d="M16 29q7-5 16-8t24-3q11 1 15 7t-8 11q-19 10-38 2-12-5-9-9z"/>
    <path fill="#7caeab" d="M20 29q7-4 14-7 14-5 25-1t3 11q-12 11-31 5-13-3-11-8z"/>
    <path fill="none" stroke="#bad5b8" stroke-width="1.6" d="m27 29 12-4m10 7 9-3m-22 4 4 1"/>`,
  merchantCourt:`
    <path fill="#d0aa78" d="m4 27 30-14 45 14-30 19z"/>
    <path fill="#c66544" d="m9 20 9-6 15 4 3 6-10 6-17-5z"/><path fill="#ffe2a2" d="m13 18 4-2 3 10-4-1zm11-3 4 1 3 11-4 2z"/>
    <path fill="#946543" d="m10 24 16 5v5l-16-5zm16 5 9-5v5l-9 5z"/>
    <path fill="#638e7d" d="m34 32 9-6 14 4 3 6-10 6-16-5z"/><path fill="#f6d591" d="m39 29 4-2 2 12-4-2zm10-1 4 1 3 9-4 3z"/>
    <path fill="#896341" d="m35 37 15 4v4l-15-4zm15 4 10-6v5l-10 5z"/>`
}

function blockSymbol(kind,id) {
  const park=kind==='common'||kind==='parkBasin', stone=['works','quay','freightYard'].includes(kind)
  const surface=park?'#bfca9f':stone?'#d1c4a3':'#e5d1aa'
  const curb=park?'#a9b68e':stone?'#baae91':'#c2ae8b'
  const buildings=blocks[kind].map(([piece,x,y,w],index)=>
    `<use href="#${id}-${piece}" x="${x}" y="${y}" width="${w}" height="${number(w*38/48)}"${index===1?' style="--roof:#879991;--ridge:#adb7a0"':''}/>`).join('')
  return `<symbol id="${id}-${kind}" viewBox="0 0 91 56">
    <path fill="${curb}" d="M1 26 40 7 89 25v5L49 55 1 33z"/>
    <path fill="${surface}" d="M1 26 41 6 90 25 49 52z"/>
    <path d="m5 26 36-17 44 16-37 23z" fill="none" stroke="${park?'#dce0b7':'#f3e0b9'}" stroke-width="1.2"/>
    ${districtScenes[kind]||''}${buildings}</symbol>`
}

export function cityScenery(plan) {
  const {width,height,roads,narrow,seed}=plan
  const id='city-'+(seed>>>0).toString(36)+(narrow?'-n':'-w')
  const random=randomStream((seed>>>0)^0x62bead07)
  const samples=streetSamples(roads), coast=shore(plan,samples,random)
  const quarter=quarters[(seed>>>0)%quarters.length]
  const lots=cityLots(plan,samples,coast,random,quarter)
  const kinds=[...new Set(lots.map(lot=>lot.piece))]
  const primitives=new Set(kinds.flatMap(kind=>blocks[kind]?blocks[kind].map(([piece])=>piece):[kind]))
  const symbols=[...primitives].map(kind=>`<symbol id="${id}-${kind}" viewBox="0 0 48 38">${pieces[kind]}</symbol>`).join('')+
    kinds.filter(kind=>blocks[kind]).map(kind=>blockSymbol(kind,id)).join('')
  const tones=palettes.map(([roof,ridge,window,accent])=>`--roof:${roof};--ridge:${ridge};--window:${window};--accent:${accent}`)
  const ink=id+'-ink'
  const streets=roads.map(road=>road.path).join(' ')
  // The same street paths carve the paving and carry the playable lanes.
  const paving=`<path d="${streets}" fill="none" stroke="#c9b998" stroke-width="19"/><path d="${streets}" fill="none" stroke="#f2e4bd" stroke-width="17"/>`
  const waterfront=coast?`<g class="city-waterfront"><polygon points="${coast.water}" fill="${quarter.water}"/><polyline points="${coast.bank}" fill="none" stroke="#9fa994" stroke-width="2.1"/><polygon points="${coast.water}" fill="url(#${id}-waves)"/></g>`:''
  const frontage=tones.map((style,tone)=>`<g style="${style}">${lots.filter(lot=>lot.tone===tone).map(({piece,x,y,w,h,address})=>
    `<use class="city-lot city-${piece}${address?' city-landmark':''}" href="#${id}-${piece}" x="${x}" y="${y}" width="${w}" height="${h}"${address?' data-landmark="'+address+'"':''}/>`).join('')}</g>`).join('')
  const background=`<g class="world-scenery" data-quarter="${quarter.name}" aria-hidden="true" pointer-events="none"><defs>${symbols}<pattern id="${ink}" patternUnits="userSpaceOnUse" width="27" height="23"><path d="${quarter.grain}" stroke="#918d76" fill="none" stroke-width=".8" opacity=".45"/></pattern>
    <pattern id="${id}-waves" patternUnits="userSpaceOnUse" width="27" height="21"><path d="m3 6 7-1m5 10 5-1" fill="none" stroke="#d1e2cd" stroke-width="1.2"/></pattern></defs>
    <rect width="${width}" height="${height}" fill="${quarter.ground[0]}"/>${districtGround(width,height,random,quarter.ground)}<rect width="${width}" height="${height}" fill="url(#${ink})"/>
    ${waterfront}${paving}${frontage}</g>`
  const addresses=new Map(lots.filter(lot=>lot.address).map(lot=>[lot.address,lot]))
  return {background,addresses}
}
