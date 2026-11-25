// Server-only. The dated catalog supplies street motifs and known remix edits;
// a new daily changes the actual roads, contracts and departure windows and
// receives fresh route certificates before either slot can be published.
import {createHash, createHmac} from 'node:crypto';
import {validateBoard} from '../game/rules.js';
import {boardId, editedBoard} from './board-certificate.js';
import {mechanicalKey} from './mechanical-key.js';
import {analyzeBoard, editedRouteValue} from './route-analysis.js';
import sample from './season.json' with {type:'json'};

const rotation = ['regular','entry','regular','entry','challenge','regular','entry']; // UTC Sunday first
const payouts = [[55,70,85,100],[60,75,90,105,135,160,190,215],[65,80,95,110,125],
  [65,80,95,110,125],[55,75,95,115],[45,65,85]];
const compare = (a,b) => a < b ? -1 : a > b ? 1 : 0;
function random(seed,day,role) {
  const key = createHmac('sha256',Buffer.from(seed,'hex')).update('crosstown/daily/v1/'+day+'/'+role).digest();
  let bytes, offset=32, counter=0;
  return max => {
    if (offset===32) {bytes=createHash('sha256').update(key).update(String(counter++)).digest(); offset=0;}
    const n=bytes.readUInt32LE(offset); offset+=4;
    return Math.floor(n*max/4294967296);
  };
}
function shuffle(items,roll) {
  const out=items.slice();
  for(let n=out.length-1;n>0;n--) {
    const i=roll(n+1);
    [out[i],out[n]]=[out[n],out[i]];
  }
  return out;
}

function vary(source,roll) {
  const board=structuredClone(source.board);
  // A fork can end in two separate districts, or have a one-way street between
  // them. The latter lets a courier serve one branch and still reach the other.
  // Keep the timed crossing itself intact. Qualification checks the new route.
  if (roll(2)===0) {
    const connections=[];
    for (const left of board.edges) for (const right of board.edges) {
      if (left.src!==right.src || left.dst===right.dst || left.windows.length || right.windows.length) continue;
      if (board.edges.some(e=>e.src===left.dst && e.dst===right.dst)) continue;
      connections.push({src:left.dst,dst:right.dst,cost:Math.max(2,Math.round((left.cost+right.cost)/2)),windows:[]});
    }
    if(connections.length) board.edges.push(connections[roll(connections.length)]);
  }
  // Connect two districts via a new direct street, or remove a bypass whose
  // two existing legs still lead to its destination. These operations preserve
  // the parent street graph's reachability, but can change delivery order.
  if (roll(3)!==0) {
    const pairs=new Map();
    for (const a of board.edges) for (const b of board.edges) {
      if (a.dst!==b.src || a.src===b.dst || a.windows.length || b.windows.length) continue;
      const k=a.src+'|'+b.dst;
      if (!pairs.has(k) || pairs.get(k).cost>a.cost+b.cost) pairs.set(k,{src:a.src,dst:b.dst,cost:a.cost+b.cost});
    }
    const bypasses=[...pairs.values()].filter(leg=>!board.edges.some(e=>e.src===leg.src && e.dst===leg.dst && e.windows.length));
    if(bypasses.length) {
      const leg=bypasses[roll(bypasses.length)];
      const index=board.edges.findIndex(e=>e.src===leg.src && e.dst===leg.dst);
      if(index>=0) board.edges.splice(index,1);
      else board.edges.push({src:leg.src,dst:leg.dst,cost:Math.max(1,leg.cost-1-roll(4)),windows:[]});
    }
  }
  const edges=shuffle(board.edges,roll);
  for (const road of edges.slice(0,1+roll(Math.min(4,edges.length)))) {
    road.cost=Math.max(1,road.cost+[-2,-1,1,2][roll(4)]);
  }
  for (const road of board.edges.filter(e=>e.windows.length)) {
    const delta=Math.max(-road.windows[0][0],roll(5)-2);
    road.windows=road.windows.map(([a,b])=>[a+delta,b+delta]);
  }
  for(const [i,p] of board.parcels.entries()) {
    if(roll(3)!==0) p.value=payouts[i][roll(payouts[i].length)];
    if(p.recovery) p.partial=Math.round(p.value*(25+roll(31))/100);
  }
  return board;
}

function editOptions(board,roll) {
  const options=[];
  for (const [i,road] of board.edges.entries()) {
    for(const delta of [-1,1]) if(road.cost+delta>0) options.push({kind:'road',i,delta});
    for(const [j,[a,b]] of road.windows.entries()) for(const delta of [-2,-1,1,2]) {
      if(a+delta<0 || road.windows.some(([lo,hi],k)=>k!==j && Math.max(a+delta,lo)<Math.min(b+delta,hi))) continue;
      options.push({kind:'green',i,j,delta});
    }
  }
  for(let i=1;i<board.parcels.length;i++) for(let j=i+1;j<board.parcels.length;j++) {
    if(board.parcels[i].origin!==board.parcels[j].origin) options.push({kind:'origins',i,j});
  }
  return shuffle(options,roll);
}

function editBoard(parent,{kind,i,j,delta}) {
  const board=structuredClone(parent);
  let label;
  if(kind==='origins') {
    const a=board.parcels[i], b=board.parcels[j];
    [a.origin,b.origin]=[b.origin,a.origin];
    label='Swap the pickup stops for packages '+a.id+' and '+b.id;
  } else {
    const road=board.edges[i], name=road.src+' → '+road.dst;
    if(kind==='road') {
      label=name+' · '+road.cost+' to '+(road.cost+delta)+' travel ticks';
      road.cost+=delta;
    } else {
      const [lo,hi]=road.windows[j];
      road.windows[j]=[lo+delta,hi+delta];
      road.windows.sort(([a],[b])=>a-b);
      label=name+' · green '+lo+'–'+(hi-1)+' to '+(lo+delta)+'–'+(hi+delta-1);
    }
  }
  return {board,label};
}

function certify(board,tier,roll,excludedKeys,excludedProfiles,previousMeasurement) {
  validateBoard(board);
  const measured=previousMeasurement??analyzeBoard(board,tier);
  if(!measured || excludedProfiles.has(JSON.stringify(measured.profile))) return null;
  const key=mechanicalKey(board);
  if(excludedKeys.has(key)) return null;
  const edits=[],seen=new Set([key]);
  for(const option of editOptions(board,roll)) {
    const child=editBoard(board,option);
    const check=analyzeBoard(child.board);
    if(!check) continue;
    const retained=editedRouteValue(child.board,measured.route);
    if(retained!==null && retained>=check.optimum) continue;
    const childKey=mechanicalKey(child.board);
    if (seen.has(childKey)) continue;
    seen.add(childKey);
    edits.push({...child,id:boardId(child.board)});
  }
  if(!edits.length) return null;
  return {id:boardId(board),board,difficulty:tier,edits,history:{key,profile:measured.profile}};
}

const vettedMotifs=new WeakMap();
function usableMotif(entry) {
  if (vettedMotifs.has(entry)) return vettedMotifs.get(entry);
  let valid=false;
  try {
    const board=validateBoard(entry.board);
    valid=board.nodes.length<=14 && board.parcels.length>=3 && board.parcels.length<=payouts.length &&
      board.edges.length<=32 && [42,48,54,60].includes(board.H) && boardId(board)===entry.id &&
      mechanicalKey(board)===entry.key;
  } catch {
    // A damaged dated slot can be dropped independently. New days still
    // have the complete checked-in street grammar available to them.
  }
  vettedMotifs.set(entry,valid);
  return valid;
}

function templateEntries(catalog,tier) {
  const byId=new Map();
  // Also use the public street grammar in short private launch calendars that
  // haven't yet covered a complete week. No dated public board is issued as a variant.
  for(const source of [catalog,sample]) {
    for(const pair of Object.values(source.days)) for(const entry of Object.values(pair)) {
      if(entry?.difficulty===tier && !byId.has(entry.id) && usableMotif(entry)) byId.set(entry.id,entry);
    }
    if(byId.size>=12)break;
  }
  return [...byId.values()].sort((a,b)=>compare(a.id,b.id));
}

// Reserve one certified behavioral profile per slot in a fortnight. An ordinary
// candidate must leave the next week's safety slots available. That makes the
// reserve independent of the success rate of search, even after a quiet week.
const publicTemplates=Object.values(sample.days).flatMap(pair=>Object.values(pair).filter(Boolean));
const publicKeys=new Set(publicTemplates.flatMap(entry=>[entry.key,
  ...entry.edits.map(child=>mechanicalKey(editedBoard(entry.board,child.edit))) ]));
const reservePlans=new WeakMap();
function reservePlan(catalog,seed) {
  const cached=reservePlans.get(catalog);
  if(cached?.seed===seed) return cached.slots;
  const ordered=shuffle(publicTemplates,random(seed,'safety','profiles'));
  const last=Object.keys(catalog.days).sort().at(-1);
  const excluded=Array.from({length:14},()=>new Set());
  if(last) {
    const cutoff=Date.parse(last)/86400000;
    for(let offset=1;offset<=7;offset++) for(let age=offset;age<=7;age++) {
      const previous=new Date((cutoff+offset-age)*86400000).toISOString().slice(0,10);
      for(const entry of Object.values(catalog.days[previous]??{}).filter(Boolean)) {
        excluded[slotOf(cutoff+offset)].add(JSON.stringify(entry.profile));
      }
    }
  }
  const slots=[],owners=new Map();
  function assign(slot,seen) {
    const tier=rotation[(slot+4)%7]; // Unix day zero was Thursday
    for(const entry of ordered) {
      const profile=JSON.stringify(entry.profile);
      if(entry.difficulty!==tier || seen.has(profile) || excluded[slot].has(profile)) continue;
      seen.add(profile);
      if(owners.has(profile) && !assign(owners.get(profile),seen)) continue;
      owners.set(profile,slot); slots[slot]=entry;
      return true;
    }
    return false;
  }
  const match=()=>Array.from({length:14},(_,i)=>i).every(slot=>assign(slot,new Set()));
  if (!match()) {
    // A replacement catalog may have a different distribution of past tiers.
    // Allocate our regular protection plan and handle actual conflicts per day.
    owners.clear();
    for (const group of excluded) group.clear();
    if (!match()) throw new Error('Insufficient certified profiles for the daily reserve');
  }
  reservePlans.set(catalog,{seed,slots});
  return slots;
}
const slotOf=ordinal=>(ordinal%14+14)%14;

function safetyVariant(template,roll,keys,profiles) {
  const tier=template.difficulty, signature=JSON.stringify(template.profile);
  if(profiles.has(signature)) return null;
  // Every trip out of the depot gains the same private offset. Downstream
  // signal windows and the horizon move together, so every scoring strategy
  // and certified remix remains feasible with exactly the same payoff. Five
  // offsets give distinct horizons outside the normal multiples of six: a
  // slot repeats at most twice in the preceding 30 days. Prefer independently
  // repriced recovery contracts when they pass all the same gates.
  for(const offset of shuffle([1,2,3,4,5],roll)) {
    const board=structuredClone(template.board);
    board.H+=offset;
    for(const e of board.edges) {
      if(e.src===board.start)e.cost+=offset;
      else e.windows=e.windows.map(([a,b])=>[a+offset,b+offset]);
    }
    for(const reprice of [true,false]) {
      const candidate=structuredClone(board);
      if(reprice)for(const p of candidate.parcels) {
        if(p.recovery)p.partial=Math.round(p.value*(25+roll(31))/100);
      }
      const measured=analyzeBoard(candidate,tier);
      if(!measured || JSON.stringify(measured.profile)!==signature)continue;
      const selected=certify(candidate,tier,roll,keys,profiles,measured);
      if(selected)return selected;
    }
  }
  return null;
}

export function generateDay(catalog,day,seed,history=[],candidateLimit=128) {
  if (!/^[0-9a-f]{64}$/.test(seed)) throw new Error('Invalid installation map seed');
  if (!Number.isInteger(candidateLimit) || candidateLimit<0 || candidateLimit>128) throw new Error('Invalid daily search bound');
  const dayTime=Date.parse(day+'T00:00:00Z');
  const tier=rotation[new Date(dayTime).getUTCDay()];
  const templates=templateEntries(catalog,tier);
  const ordinal=dayTime/86400000;
  const reserve=reservePlan(catalog,seed);
  const keys=new Set(templates.map(entry=>entry.key)),profiles=new Set();
  for (const key of publicKeys) keys.add(key);
  for(let age=1;age<=30;age++) {
    const previous=new Date(dayTime-age*86400000).toISOString().slice(0,10);
    // A pinned installation may already have published this date before a
    // new catalog was bundled. Its recorded selection is authoritative.
    const selection=history[age-1]?.selection??Object.values(catalog.days[previous]??{}).filter(Boolean);
    for(const entry of selection) {
      keys.add(entry.key);
      if(age<=7)profiles.add(JSON.stringify(entry.profile));
    }
  }
  const pair={};
  const protectedProfiles=new Set(profiles);
  for(let i=0;i<=7;i++)protectedProfiles.add(JSON.stringify(reserve[slotOf(ordinal+i)].profile));
  for(const role of ['primary','reserve']) {
    const roll=random(seed,day,role), deck=shuffle(templates,roll);
    let selected=null;
    // Fixed work bound and candidate order. A failed primary leaves a separately
    // seeded reserve eligible; a candidate without a valid remix cannot launch.
    for(let i=0;i<candidateLimit && !selected;i++) {
      const board=vary(deck[i%deck.length],roll);
      selected=certify(board,tier,roll,keys,protectedProfiles);
    }
    pair[role]=selected;
    if(selected) {
      keys.add(selected.history.key);
      protectedProfiles.add(JSON.stringify(selected.history.profile));
      profiles.add(JSON.stringify(selected.history.profile));
    }
  }
  if (!pair.reserve) {
    const roll=random(seed,day,'safety');
    pair.reserve=safetyVariant(reserve[slotOf(ordinal)],roll,keys,profiles);
    if (!pair.reserve) {
      // After a catalog upgrade a previously published day can occupy the
      // newly assigned safety profile. Draw a different certified profile;
      // prefer leaving next week's reservations free where possible.
      const alternatives=shuffle(publicTemplates.filter(e=>e.difficulty===tier),roll);
      const future=new Set(Array.from({length:7},(_,d)=>JSON.stringify(reserve[slotOf(ordinal+d+1)].profile)));
      const rank=e=>Number(future.has(JSON.stringify(e.profile)));
      alternatives.sort((a,b)=>rank(a)-rank(b));
      for (const template of alternatives) {
        pair.reserve=safetyVariant(template,roll,keys,profiles);
        if (pair.reserve) break;
      }
    }
  }
  return pair;
}
