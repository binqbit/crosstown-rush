// Server-only: this catalog includes unreleased routes and remix certificates.
import {createHash} from 'node:crypto';
import {RULES_VERSION, replay, score, validateBoard} from '../game/rules.js';
import season from './season.json' with {type: 'json'};

export {RULES_VERSION};

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
}

function checkedBoard(board, certificate) {
  validateBoard(board);
  const bytes = JSON.stringify([RULES_VERSION, canonical(board)]);
  const id = createHash('sha256').update(bytes).digest('hex');
  if (id !== certificate.id) throw new Error('Prepared map fingerprint mismatch');
  const result = replay(board, certificate.route);
  if (!result.terminal || score(board, result) !== certificate.optimum) throw new Error('Invalid delivery certificate');
  return board;
}

function editedBoard(parent, change) {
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

function freeze(value) {
  for (const child of Object.values(value)) {
    if (child !== null && typeof child === 'object' && !Object.isFrozen(child)) freeze(child);
  }
  return Object.freeze(value);
}

function unpack(entry, day, role) {
  if (!entry) return null;
  try {
    const board = checkedBoard(entry.board, entry);
    const edits = entry.edits.map(choice => ({
      id: choice.id, label: choice.label, board: checkedBoard(editedBoard(board, choice.edit), choice),
    }));
    if (!edits.length) throw new Error('Missing certified remix');
    return freeze({id: entry.id, board, difficulty: entry.difficulty, edits});
  } catch (error) {
    console.error(`Invalid ${role} map for ${day}: ${error.message}`);
    return null;
  }
}

export function loadCalendar(catalog) {
  const loaded = new Map();
  function getPrepared(day) {
    if (catalog.version !== RULES_VERSION || !Object.hasOwn(catalog.days, day)) return null;
    if (!loaded.has(day)) {
      const entry = catalog.days[day];
      const primary = unpack(entry.primary, day, 'primary');
      const reserve = unpack(entry.reserve, day, 'reserve');
      loaded.set(day, primary || reserve ? Object.freeze({primary, reserve}) : null);
    }
    return loaded.get(day);
  }
  return {
    getPrepared,
    getPreparedDays: () => Object.keys(catalog.days).filter(day => catalog.days[day].primary || catalog.days[day].reserve).sort(),
  };
}

export const {getPrepared, getPreparedDays} = loadCalendar(season);
