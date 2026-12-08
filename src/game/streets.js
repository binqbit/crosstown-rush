// Earliest arrivals that leave one tick to load or deliver. A van may wait
// at any stop for a later green departure.
const compare = (a,b) => a < b ? -1 : a > b ? 1 : 0;
export function firstGreen(edge,t) {
  if (!edge.windows.length) return t;
  const open = edge.windows.find(([,end]) => end > t);
  return open ? Math.max(t,open[0]) : Infinity;
}

export function streetNavigator(board) {
  const roads = new Map(board.nodes.map(n => [n,[]]));
  for (const edge of board.edges) roads.get(edge.src).push(edge);
  for (const exits of roads.values()) exits.sort((a,b) => compare(a.dst,b.dst));
  const journeys = new Map();
  function travel(node,t,lastArrival = board.H - 1) {
    const key = node+'|'+t+'|'+lastArrival;
    if (journeys.has(key)) return journeys.get(key);
    const paths = new Map();
    const pending = [];
    if (t <= lastArrival) {
      paths.set(node,{end:t,actions:[]});
      pending.push([node,t]);
    }
    while (pending.length) {
      pending.sort((a,b) => b[1]-a[1] || compare(b[0],a[0]));
      const [source,when] = pending.pop();
      if (paths.get(source).end !== when) continue;
      for (const edge of roads.get(source)) {
        const start = firstGreen(edge,when), end = start+edge.cost;
        if (end > lastArrival || end >= (paths.get(edge.dst)?.end ?? Infinity)) continue;
        const waits = Array.from({length:start-when},() => ['wait']);
        paths.set(edge.dst,{end,actions:[...paths.get(source).actions,...waits,['move',edge.dst]]});
        pending.push([edge.dst,end]);
      }
    }
    journeys.set(key,paths);
    return paths;
  }
  return {roads,travel};
}
