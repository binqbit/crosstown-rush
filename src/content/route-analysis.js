// Server-only qualification for daily puzzles. For a fixed cargo, an earlier
// arrival can always wait for a later departure. It is therefore sufficient to
// consider the earliest legal journey to each next pickup or delivery. Every
// service (including either single parcel of a possible grouped drop) is tried.
import {applyAction, initialState, legalActions, replay, score} from '../game/rules.js';

const compare = (a,b) => a < b ? -1 : a > b ? 1 : 0;
const firstGreen = (edge,t) => {
  if (!edge.windows.length) return t;
  const open = edge.windows.find(([,end]) => end > t);
  return open ? Math.max(t,open[0]) : Infinity;
};

function planner(board) {
  const roads = new Map(board.nodes.map(n => [n,[]]));
  for (const edge of board.edges) roads.get(edge.src).push(edge);
  for (const exits of roads.values()) exits.sort((a,b) => compare(a.dst,b.dst));
  const journeys = new Map(), solutions = new Map();
  function travel(node,t) {
    const key = node+'|'+t;
    if (journeys.has(key)) return journeys.get(key);
    const paths = new Map([[node,{end:t,actions:[]}]]);
    const pending = [[node,t]];
    while (pending.length) {
      pending.sort((a,b) => b[1]-a[1] || compare(b[0],a[0]));
      const [source,when] = pending.pop();
      if (paths.get(source).end !== when) continue;
      for (const edge of roads.get(source)) {
        const start = firstGreen(edge,when), end = start+edge.cost;
        if (end >= board.H || end >= (paths.get(edge.dst)?.end ?? Infinity)) continue;
        const waits = Array.from({length:start-when},() => ['wait']);
        paths.set(edge.dst,{end,actions:[...paths.get(source).actions,...waits,['move',edge.dst]]});
        pending.push([edge.dst,end]);
      }
    }
    journeys.set(key,paths);
    return paths;
  }

  function services(state) {
    const result = [];
    if (state.t >= board.H) return result;
    const paths = travel(state.node,state.t);
    const room = state.status.filter(p => p === 1).length < 2;
    const unload = new Map();
    function add(node, action, updates, gain) {
      const path = paths.get(node);
      const t = path.end+1;
      const status = state.status.slice();
      for (const [i,phase] of updates) status[i] = phase;
      result.push({next:{node,t,status,terminal:t===board.H},actions:[...path.actions,action],gain});
    }
    board.parcels.forEach((p,i) => {
      if (state.status[i] === 0 && room && paths.has(p.origin)) add(p.origin,['pick',p.id],[[i,1]],0);
      if (state.status[i] !== 1) return;
      for (const [node,phase] of [[p.drop,2],[p.recovery,3]]) {
        if (!paths.has(node)) continue;
        if (!unload.has(node)) unload.set(node,[]);
        unload.get(node).push([i,phase]);
      }
    });
    for (const [node,arr] of unload) {
      for (const group of arr.length === 2 ? [arr,[arr[0]],[arr[1]]] : [arr]) {
        const ids = group.map(([i]) => board.parcels[i].id).sort();
        const gain = group.reduce((n,[i,phase]) => n + (phase===2?board.parcels[i].value:board.parcels[i].partial),0);
        add(node,['drop',...ids],group,gain);
      }
    }
    return result;
  }
  function best(state) {
    const key = state.node+'|'+state.t+'|'+state.status.join('');
    if (solutions.has(key)) return solutions.get(key);
    let choice = {value:score(board,state),end:state.t};
    if (!state.terminal) {
      for (const leg of services(state)) {
        const after = best(leg.next);
        if (after.value > choice.value || (after.value === choice.value && after.end < choice.end)) {
          choice = after;
        }
      }
    }
    solutions.set(key,choice);
    return choice;
  }
  function optimalRoute(initial) {
    let state = initial;
    const actions = [];
    // Mirror the offline compiler's tie-break: earliest finish, then unload
    // together, unload singly, pick up, drive, wait. An equally fast route can
    // spend spare ticks before a green, so recover the witness one move at a time.
    const order = {drop:0,pick:1,move:2,wait:3};
    while (!state.terminal) {
      const desired = best(state);
      if (desired.end===state.t) {actions.push(['finish']); break;}
      const options = legalActions(board,state).filter(a=>a[0]!=='finish').sort((a,b)=>
        order[a[0]]-order[b[0]] || b.length-a.length || compare(a[1],b[1]));
      const chosen = options.find(action=>{
        const child=best(applyAction(board,state,action));
        return child.value===desired.value && child.end===desired.end;
      });
      if (!chosen) throw new Error('Daily solution could not be replayed');
      actions.push(chosen);
      state = applyAction(board,state,chosen);
    }
    return actions;
  }
  function nearest(initial) {
    let state = initial;
    const actions = [];
    while (!state.terminal) {
      const legs = services(state);
      const priority = l => (l.next.node===state.node?0:2)+(l.gain?0:1);
      legs.sort((a,b) => priority(a)-priority(b) || a.next.t-b.next.t || b.gain-a.gain ||
        compare(JSON.stringify(a.actions),JSON.stringify(b.actions)));
      const action = legs[0]?.actions[0] ?? ['finish'];
      actions.push(action);
      state = applyAction(board,state,action);
    }
    return {value:score(board,state),actions};
  }
  return {best,optimalRoute,nearest,travel,roads,services};
}

export function editedRouteValue(board,route) {
  let state = initialState(board);
  for (const action of route) {
    if (action[0]==='wait' || action[0]==='finish') continue;
    if (action[0]==='move') {
      const edge = board.edges.find(e => e.src===state.node && e.dst===action[1]);
      if (!edge) return null;
      const t = firstGreen(edge,state.t);
      if (t+edge.cost>board.H) return null;
      state = {...state,t};
    }
    if (state.terminal || !legalActions(board,state).some(a => JSON.stringify(a)===JSON.stringify(action))) return null;
    state=applyAction(board,state,action);
  }
  return score(board,state);
}

export function analyzeBoard(board,target=null) {
  const initial = initialState(board);
  const solver = planner(board);
  const optimum = solver.best(initial).value;
  if (!optimum) return null;
  const naive = solver.nearest(initial);
  const ratio = naive.value / optimum;
  const difficulty = ratio >= .85 ? 'entry' : ratio >= .60 ? 'regular' : 'challenge';
  if (ratio < .4 || (target && difficulty!==target)) return null;
  if (target==='entry' && (board.nodes.length>8 || board.parcels.length>4)) return null;
  if (target==='regular' && (board.nodes.length>11 || board.parcels.length>5)) return null;
  // Serve each full address individually from the actual start (starter aboard).
  for (const [i,p] of board.parcels.entries()) {
    const origin=solver.travel(board.start,0).get(p.origin);
    if (!origin) return null;
    const pickup=i===0 ? 0 : origin.end+1;
    if (pickup>=board.H || !solver.travel(p.origin,pickup).has(p.drop)) return null;
  }
  const route = solver.optimalRoute(initial);
  const terminal = replay(board,route);
  if (!terminal.terminal || score(board,terminal)!==optimum) throw new Error('Daily solution replay failed');
  const prefixes = [];
  const plan = [], roles = ['starter','market','cross','cross','station','district'];
  let state = initial, rescue = false, forks = 0, exits = 0, dead = 0, greens = 0, waits = false;
  for (const action of route) {
    prefixes.push(state);
    rescue ||= board.parcels.some((p,i) => state.status[i]===1 && p.recovery &&
      solver.travel(state.node,state.t).has(p.recovery) && state.t < board.H);
    const options = legalActions(board,state).filter(a => a[0]==='move' || a[0]==='pick');
    const [kind,...ids] = action;
    if (target && options.length > (target==='challenge'?5:4)) return null;
    if ((kind==='move' || kind==='pick') && options.length>1) {
      const banked = score(board,state);
      const values = options.filter(a => a[0]!==kind || a[1]!==ids[0])
        .map(a => solver.best(applyAction(board,state,a)).value);
      if (values.includes(0)) return null;
      if (values.some(v => v>banked && v>=.55*optimum && v<=.95*optimum)) forks++;
      dead += values.filter(v => v===banked).length;
      exits += values.length;
    }
    if (kind==='move' && solver.roads.get(state.node).find(e=>e.dst===ids[0]).windows.length) greens++;
    if (kind==='wait') waits = true;
    state = applyAction(board,state,action);
    if (kind==='pick' || kind==='drop') {
      const cargo = ids.map(id => {
        const i = board.parcels.findIndex(p=>p.id===id);
        return roles[i]+(state.status[i]===3?'~':'');
      }).sort();
      plan.push(kind+':'+cargo.join('+'));
    }
  }
  if (!rescue || !forks || (target && dead/Math.max(1,exits)>(target==='challenge'?.40:.30))) return null;
  // A signal must actually alter the best possible score from a reachable state.
  const unrestricted = planner({...board,edges:board.edges.map(e => ({...e,windows:[]}))});
  state = initial;
  for (const action of naive.actions) {
    prefixes.push(state); state = applyAction(board,state,action);
  }
  let affectsScore = prefixes.some(s => {
    for (let t=s.t;t<board.H && t<=s.t+2;t++) {
      const delayed = {...s,t};
      if (unrestricted.best(delayed).value>solver.best(delayed).value) return true;
    }
    return false;
  });
  if (!affectsScore) {
    // A player can pass the light with a load neither initial policy chose.
    // Check legally reachable cargo at its source, starting at its earliest
    // arrival. Any later tick is reachable by waiting with that same cargo.
    const gates=board.edges.filter(e=>e.windows.length);
    const explored=new Map(), checked=new Set();
    function signalFrom(s) {
      const key=s.node+'|'+s.status.join('');
      if(s.terminal || s.t >= (explored.get(key) ?? Infinity)) return false;
      explored.set(key,s.t);
      for(const edge of gates) {
        const arrival=solver.travel(s.node,s.t).get(edge.src)?.end;
        if(arrival===undefined) continue;
        for(let t=arrival;t+edge.cost<board.H;t++) {
          if(firstGreen(edge,t)===t) continue;
          const stamp=edge.src+'|'+t+'|'+s.status.join('');
          if(checked.has(stamp)) continue;
          checked.add(stamp);
          const crossing={...s,node:edge.src,t};
          if(unrestricted.best(crossing).value>solver.best(crossing).value) return true;
        }
      }
      return solver.services(s).some(leg=>signalFrom(leg.next));
    }
    affectsScore=signalFrom(initial);
  }
  if (!affectsScore) return null;
  return {difficulty,optimum,route,nearest:naive.value,profile:[plan.join('/'),Math.min(2,greens),Math.min(2,forks),waits,
    solver.best({...initial,t:2}).value<optimum]};
}
