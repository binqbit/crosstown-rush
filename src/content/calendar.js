// Server-only: this catalog includes unreleased routes and remix certificates.
import {RULES_VERSION, replay, score, validateBoard} from '../game/rules.js';
import {generateDay} from './daily-generator.js';
import {boardId, editedBoard, followsPlayerTurns} from './board-certificate.js';
import season from './season.json' with {type: 'json'};

export {RULES_VERSION};

function checkedBoard(board, certificate) {
  validateBoard(board);
  const id = boardId(board);
  if (id !== certificate.id) throw new Error('Prepared map fingerprint mismatch');
  const result = replay(board, certificate.route);
  if (!result.terminal || score(board, result) !== certificate.optimum) throw new Error('Invalid delivery certificate');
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
    if (!followsPlayerTurns(board,entry.route)) throw new Error('Scoring route requires a skipped handover');
    const edits = entry.edits.flatMap(choice => {
      const child = checkedBoard(editedBoard(board, choice.edit), choice);
      return followsPlayerTurns(child,choice.route) ? [{id:choice.id,label:choice.label,board:child}] : [];
    });
    if (!edits.length) throw new Error('Missing certified remix');
    return freeze({id: entry.id, board, difficulty: entry.difficulty, edits, history:{key:entry.key,profile:entry.profile}});
  } catch (error) {
    console.error(`Invalid ${role} map for ${day}: ${error.message}`);
    return null;
  }
}

export function loadCalendar(catalog) {
  const loaded = new Map();
  const last = Object.keys(catalog.days).sort().at(-1);
  function afterPreparedDates(day) {
    if (catalog.version!==RULES_VERSION || !/^\d{4}-\d{2}-\d{2}$/.test(day) || (last && day<=last)) return false;
    const date = new Date(day+'T00:00:00Z');
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10)===day;
  }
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
    afterPreparedDates,
    generate: (day,seed,history) => afterPreparedDates(day) ? generateDay(catalog,day,seed,history) : null,
    getPreparedDays: () => Object.keys(catalog.days).filter(day => catalog.days[day].primary || catalog.days[day].reserve).sort(),
  };
}

export const {getPrepared, getPreparedDays, afterPreparedDates, generate} = loadCalendar(season);
