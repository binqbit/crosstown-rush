// Match the offline compiler's courier-mechanics-v1 fingerprint. Street/parcel
// names and array order carry no weight, even on a city with symmetric stops.
import {createHash} from 'node:crypto';

function compareRows(a,b) {
  if (!Array.isArray(a)) return Number(a)-Number(b);
  for (let i=0;i<Math.min(a.length,b.length);i++) {
    const difference=compareRows(a[i],b[i]);
    if (difference) return difference;
  }
  return a.length-b.length;
}

export function mechanicalKey(board) {
  const ports=new Map(board.nodes.map(n=>[n,[]]));
  const contracts=new Map(board.nodes.map(n=>[n,[]]));
  for (const e of board.edges) {
    ports.get(e.src).push([0,e.dst,e.cost,e.windows]);
    ports.get(e.dst).push([1,e.src,e.cost,e.windows]);
  }
  for (const [i,p] of board.parcels.entries()) {
    for (const [role,n] of [p.origin,p.drop,p.recovery].entries()) {
      if (n!==null) contracts.get(n).push([role,i===0,p]);
    }
  }
  let colors=new Map(board.nodes.map(n=>[n,Number(n===board.start)]));
  let groups;
  while (true) {
    const rows=board.nodes.map(n=>{
      const roads=ports.get(n).map(([side,to,cost,windows])=>[side,colors.get(to),cost,windows]);
      const jobs=contracts.get(n).map(([role,starter,p])=>[role,starter,p.value,p.partial,
        colors.get(p.origin),colors.get(p.drop),colors.get(p.recovery)??-1]);
      return {n,shape:[colors.get(n),roads.sort(compareRows),jobs.sort(compareRows)]};
    }).sort((a,b)=>compareRows(a.shape,b.shape));
    groups=[];
    let previous;
    for (const {n,shape} of rows) {
      if (!previous || compareRows(previous,shape)!==0) groups.push([]);
      groups.at(-1).push(n);
      previous=shape;
    }
    const unchanged=groups.length===new Set(colors.values()).size;
    colors=new Map(groups.flatMap((group,i)=>group.map(n=>[n,i])));
    if (unchanged) break;
  }

  const ordered=groups.flat(), labels=new Map();
  let best,remaining=20_000;
  function encode() {
    if (--remaining<0) throw new Error('City exceeds the canonical street labeling bound');
    ordered.forEach((n,i)=>labels.set(n,i));
    const roads=board.edges.map(e=>[labels.get(e.src),labels.get(e.dst),e.cost,e.windows]);
    const jobs=board.parcels.map((p,i)=>[i===0,labels.get(p.origin),labels.get(p.drop),
      labels.get(p.recovery)??-1,p.value,p.partial]);
    const code=JSON.stringify(['courier-mechanics-v1',ordered.length,board.H,labels.get(board.start),
      roads.sort(compareRows),jobs.sort(compareRows)]);
    if (best===undefined || code<best) best=code;
  }
  function visit(group,start,index) {
    if (group===groups.length) {encode(); return;}
    const end=start+groups[group].length;
    if (index===end) {visit(group+1,end,end); return;}
    for(let i=index;i<end;i++) {
      [ordered[index],ordered[i]]=[ordered[i],ordered[index]];
      visit(group,start,index+1);
      [ordered[index],ordered[i]]=[ordered[i],ordered[index]];
    }
  }
  visit(0,0,0);
  return createHash('sha256').update(best).digest('hex');
}
