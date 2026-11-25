import {createHash} from 'node:crypto';
import {RULES_VERSION} from '../game/rules.js';
import {replayTurns} from '../game/player-turn.js';

// Older certificates can legally skip a handover to save a tick. Only offer
// puzzles whose scoring route can still be driven with automatic deliveries.
export function followsPlayerTurns(board, route) {
  try { return replayTurns(board,route).terminal; }
  catch { return false; }
}

export function boardId(board) {
  const alphabetical = (_, item) => item && typeof item === 'object' && !Array.isArray(item)
    ? Object.fromEntries(Object.keys(item).sort().map(k=>[k,item[k]])) : item;
  return createHash('sha256').update(JSON.stringify([RULES_VERSION,board],alphabetical)).digest('hex');
}

export function editedBoard(parent, change) {
  const board = structuredClone(parent);
  if (change.kind === 'origins') {
    const [a, b] = change.parcels.map(id => board.parcels.find(p => p.id === id));
    [a.origin, b.origin] = [b.origin, a.origin];
  } else {
    const road = board.edges.find(edge => edge.src === change.road[0] && edge.dst === change.road[1]);
    if (change.kind === 'road') {
      road.cost = change.after;
    } else if (change.kind === 'green') {
      const i = road.windows.findIndex(([a,b]) => a === change.before[0] && b === change.before[1]);
      if (i < 0) throw new Error('Unknown departure window');
      road.windows[i] = [...change.after];
      road.windows.sort(([a], [b]) => a - b);
    } else {
      throw new Error('Unknown map edit');
    }
  }
  return board;
}
