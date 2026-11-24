import {esc, icon, windowsText} from './view.js'

const districts = {
  Depot:[64,195], Market:[193,112], Exchange:[340,182], Bridge:[512,122],
  Library:[355,45], Harbor:[676,55], Shelter:[666,248],
  Station:[200,294], Foundry:[338,300], Park:[477,333], Square:[531,235]
}

function positions(board) {
  const points = Object.fromEntries(board.nodes.filter(n=>districts[n]).map(n=>[n,districts[n]]))
  for (const node of board.nodes.filter(n=>!points[n])) {
    const incoming=board.edges.find(edge=>edge.dst===node)
    const through = {Bridge:'Shelter', Market:'Exchange', Exchange:'Bridge'}[incoming?.src]
    if (incoming && through && points[incoming.src] && points[through] && board.edges.some(e=>e.src===node && e.dst===through)) {
      const [x1,y1]=points[incoming.src], [x2,y2]=points[through]
      points[node]=[(x1+x2)/2,(y1+y2)/2 + (incoming.src==='Exchange' ? 16 : -14)]
    } else {
      const index=board.nodes.indexOf(node)
      points[node]=[65+145*(index%5),55+110*Math.floor(index/5)]
    }
  }
  return points
}

function routeLine(edge,p,active,clickable,index) {
  const [x,y]=p[edge.src], [x2,y2]=p[edge.dst]
  const dx=x2-x, dy=y2-y, len=Math.hypot(dx,dy)||1, ux=dx/len, uy=dy/len
  const mx=x+dx*.54,my=y+dy*.54
  const tx=mx-uy*11,ty=my+ux*11
  const angle=Math.atan2(dy,dx)*180/Math.PI
  const detail=edge.src+' to '+edge.dst+', '+edge.cost+' ticks'+(edge.windows.length?', green at '+windowsText(edge):'')
  const interactive=clickable?' role="button" tabindex="0" data-map-action="'+index+'" aria-label="Drive to '+esc(edge.dst)+' for '+edge.cost+' ticks"':''
  return '<g class="street '+(active?'near ':'')+(clickable?'drive ':'')+(edge.windows.length?'signal-road':'')+'"'+interactive+'><title>'+esc(detail)+'</title>'+
    '<path class="hit" d="M'+x+','+y+'L'+x2+','+y2+'"/><path class="track" d="M'+x+','+y+'L'+x2+','+y2+'"/>'+
    '<path class="direction" transform="translate('+mx+' '+my+') rotate('+angle+')" d="M-5 -4.5 4 0 -5 4.5 Z"/>'+
    '<text class="toll" x="'+tx+'" y="'+(ty+3)+'">'+(edge.windows.length?'◇ ':'')+edge.cost+'</text></g>'
}

export function streetMap(board,state,actions,busy=false) {
  const points=positions(board)
  const height=board.nodes.some(n=>['Foundry','Park','Square','Station'].includes(n))?385:307
  const streets=board.edges.map(e=>{
    const index=actions.findIndex(a=>a[0]==='move' && a[1]===e.dst && e.src===state.node)
    return routeLine(e,points,e.src===state.node,index>=0&&!busy,index)
  })
  const stops=board.nodes.map(node=>{
    const [x,y]=points[node], isHere=node===state.node
    const move=actions.findIndex(a=>a[0]==='move'&&a[1]===node)
    const target=move>=0&&!busy?' data-map-action="'+move+'" class="station destination"':' class="station'+(isHere?' here':'')+'"'
    const alongBridgeApproach=!districts[node]&&board.edges.some(e=>e.src==='Exchange'&&e.dst===node)
    const labelAbove=alongBridgeApproach||['Market','Library','Harbor','Bridge'].includes(node)
    const labelY=labelAbove ? -17 : 27
    return '<g'+target+' transform="translate('+x+' '+y+')">'+
      (isHere?'<circle r="15" class="halo"/>':'')+'<circle r="'+(isHere?8:5.5)+'" class="dot"/>'+
      (isHere?'<circle r="2.5" fill="white"/>':'')+'<text y="'+labelY+'" text-anchor="middle">'+esc(node)+'</text></g>'
  })
  return '<div class="map-scroller"><svg class="streetmap" viewBox="0 0 742 '+height+'" role="group" aria-label="City map showing one-way roads and travel costs. Current stop '+esc(state.node)+'.">'+
    '<defs><pattern id="blocks" width="70" height="50" patternUnits="userSpaceOnUse" patternTransform="rotate(-13)"><rect x="4" y="4" width="26" height="17" rx="1.5"/><rect x="35" y="4" width="26" height="17" rx="1.5"/><rect x="4" y="26" width="57" height="15" rx="1.5"/></pattern></defs>'+
    '<rect width="742" height="'+height+'" fill="url(#blocks)" class="city-blocks"/><path class="river" d="M582 -20 Q555 58 578 113 T594 214 Q622 290 585 400"/>'+
    streets.join('')+stops.join('')+'</svg></div>'
}

export function roadDetails(board) {
  return '<details id="streets"><summary>'+icon('road')+'Street list &amp; green departures</summary><ul class="street-list">'+board.edges.map(e=>
    '<li><span>'+esc(e.src)+' → '+esc(e.dst)+'</span><b>'+e.cost+' ticks</b>'+(e.windows.length?'<small>Green at ticks '+esc(windowsText(e))+'</small>':'')+'</li>'
  ).join('')+'</ul></details>'
}
