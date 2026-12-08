import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { RULES_VERSION, initialState, applyAction, replay, score, maxRouteLength } from '../game/rules.js';
import { resolveTurn, settleTurn, replayTurns } from '../game/player-turn.js';

const prefix = 'courier:v1:';
const opened = prefix + 'opened';
const accounts = prefix + 'accounts';
const unsettledDays = prefix + 'unsettled-days';
const receipts = (day) => prefix + 'receipts:' + day;
const receiptKey = (day, id) => prefix + 'receipt:' + day + ':' + id;
const dayKey = (day) => prefix + 'day:' + day;
const infoKey = (day) => prefix + 'info:' + day;
const sealKey = (day) => prefix + 'seal:' + day;
const scoreboard = (day) => prefix + 'scores:' + day;
const bonuses = (day) => prefix + 'bonuses:' + day;
const bonusKey = (day, id) => prefix + 'bonus:' + day + ':' + id;
const userDays = (id) => prefix + 'played:' + id;
const purgeKey = (id) => prefix + 'purging:' + id;
const logKey = (day, id) => prefix + 'log:' + day + ':' + id;
const resultKey = (day, id) => prefix + 'result:' + day + ':' + id;
const claimKey = (day, id) => prefix + 'claim:' + day + ':' + id;

function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}
function dayOf(time) {
  return new Date(time).toISOString().slice(0, 10);
}
function checkDay(day) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(Date.parse(day)) || dayOf(day) !== day) {
    fail(400, 'Invalid daily date.');
  }
}
function checkBody(object, fields) {
  if (!object || typeof object !== 'object' || Array.isArray(object)
      || Object.keys(object).length !== fields.length || !fields.every(k => Object.hasOwn(object, k))) {
    fail(400, 'Unexpected request fields.');
  }
}
function account(identity) {
  if (typeof identity?.userId !== 'string' || !identity.userId.length || identity.userId.length > 160) {
    fail(401, 'Sign in to use your daily attempt.');
  }
  return identity.userId;
}
function displayName(identity) {
  return typeof identity?.username === 'string' && identity.username.trim()
    ? identity.username.trim().slice(0, 80) : 'Courier';
}
function acceptedAction(input) {
  if (!Array.isArray(input) || input.length < 1 || input.length > 3
      || !input.every(x => typeof x === 'string' && x.length > 0 && x.length <= 100)) fail(400, 'Invalid action.');
  const [op, ...args] = input;
  if (op === 'drop' && args.length > 0 && new Set(args).size === args.length) return [op, ...args.sort()];
  if ((op === 'move' || op === 'pick') && args.length === 1) return [op, ...args];
  if (op === 'refuel' && args.length === 1 && /^[1-9]\d*$/.test(args[0])) return [op, args[0]];
  if ((op === 'wait' || op === 'wait-green' || op === 'finish') && !args.length) return [op];
  fail(400, 'Invalid action.');
}
function alive(marker) {
  if (marker) fail(403, 'Account data is being removed.');
}
function playedState(board, actions) {
  try { return replay(board, actions); }
  catch { fail(422, 'This route contains an unavailable action.'); }
}
function publicEntry(pack, day) {
  return { day, board: pack.board, difficulty: pack.difficulty };
}
function attemptView(pack, day, log, sequence = log.actions.length) {
  const actions = log.actions.slice(0, sequence);
  const state = sequence === log.actions.length ? log.state : replay(pack.board, actions);
  return { ...publicEntry(pack, day), sequence, actions, state, points: score(pack.board, state) };
}
// Legacy logs recorded one request per primitive action. For newer turns only
// the initiating action is a request boundary. A retry returns its whole batch.
function confirmedTurn(log, sequence) {
  if (sequence < (log.legacyLength ?? log.actions.length)) return {end:sequence+1,action:log.actions[sequence]};
  return log.turns?.[sequence];
}

function appendTurn(day, id, pack, current, turn, name, received, intent, legacy = false) {
  const actions = current.actions.concat(turn.actions);
  const updated = {...current,actions,state:turn.state};
  if (!legacy || current.turns) {
    updated.legacyLength = current.legacyLength ?? current.actions.length;
    updated.turns = {...current.turns};
    if (intent) updated.turns[current.actions.length] = {end:actions.length, action:intent};
  }
  const update = { set:[[logKey(day,id),updated]], result:{log:updated} };
  if (turn.state.terminal) {
    const verified = playedState(pack.board,actions);
    if (!verified.terminal || JSON.stringify(verified) !== JSON.stringify(turn.state)) fail(503, 'The route could not be verified.');
    const points = score(pack.board,verified);
    updated.received = received;
    update.set.push([resultKey(day,id),{name,points}]);
    update.add = [[scoreboard(day),id,-points]];
    update.adjust = [[scoreboard(day),points,1]];
  }
  return update;
}
function publicBonus(record) {
  return { id: record.id, label: record.label, author: record.author };
}
function parseOffset(search) {
  const value = search.get('offset') ?? '0';
  if (!/^\d{1,9}$/.test(value)) fail(400, 'Invalid page offset.');
  return Number(value);
}
function batchLimit(n) {
  if (!Number.isSafeInteger(n) || n < 1 || n > 100) fail(400, 'Invalid batch size.');
  return n;
}

async function bundledDay(day,store) {
  const [calendar,{qualifyFuelDay}] = await Promise.all([import('../content/calendar.js'),import('../content/fuel-pack.js')]);
  if (!calendar.afterPreparedDates(day)) {
    const prepared = calendar.getPrepared(day);
    return qualifyFuelDay(prepared) ?? prepared;
  }
  const seedKey = prefix+'generation-seed:v1';
  const seed = await store.get(seedKey) ?? await store.atomic([seedKey], ([existing]) => {
    if (existing) return {result:existing};
    const value = randomBytes(32).toString('hex');
    return {set:[[seedKey,value]],result:value};
  });
  const midnight = Date.parse(day);
  const previous = Array.from({length:30},(_,i) => infoKey(dayOf(midnight-(i+1)*86400000)));
  const history = await store.many(previous);
  const prepared = calendar.generate(day,seed,history);
  const fueled = qualifyFuelDay(prepared);
  if (fueled) return fueled;
  // A seed's original pair can lose its strategic fork or change difficulty
  // after fuel pricing. Try one fresh pair, then use the already certified
  // single-tank map to keep dispatch available with its scheduled difficulty.
  const retrySeed = createHash('sha256').update(seed + ':fuel-v1:' + day).digest('hex');
  try {
    const retry = qualifyFuelDay(calendar.generate(day,retrySeed,history));
    if (retry) return retry;
  } catch (error) {
    console.warn('Could not build the second fuel candidate pair for '+day+': '+error.message);
  }
  if (prepared) console.warn('Publishing the certified single-tank fallback for '+day);
  return prepared;
}

export function createService(store, { getPrepared = bundledDay, now = Date.now } = {}) {
  let preparing;
  async function dayRecord(day, today) {
    const key = dayKey(day);
    const existing = await store.get(key);
    if (existing || today !== day) return existing;
    // Share the computation among requests arriving on one worker. The store
    // still decides which immutable artifact wins across workers or restarts.
    if (preparing?.day !== day) {
      const request = Promise.resolve().then(() => getPrepared(day,store)).then(pack=>publishDay(day,key,pack));
      preparing = {day,request};
    }
    const active = preparing;
    try {
      return await active.request;
    } finally {
      if (preparing===active) preparing=undefined;
    }
  }
  async function publishDay(day,key,prepared) {
    const selected = prepared?.primary ?? prepared?.reserve;
    if (!selected) return null;
    const {history,...map} = selected;
    const artifact = { ...map, rulesVersion: RULES_VERSION };
    const info = {difficulty:artifact.difficulty};
    if (history) info.selection = Object.values(prepared).filter(Boolean).map(pack=>pack.history);
    return store.atomic([key], ([current]) => {
      if (current) return { result: current };
      if (day !== dayOf(now())) return { result: null };
      return { set: [[key, artifact], [infoKey(day), info]], add: [[opened, day, -Date.parse(day)]], result: artifact };
    });
  }
  async function requireDay(day, today) {
    const pack = await dayRecord(day, today);
    if (!pack || day > today) fail(404, 'There is no published map for that day.');
    if (pack.rulesVersion !== RULES_VERSION) fail(503, 'The rules for this day are unavailable.');
    return pack;
  }
  async function finalize(day) {
    const key = sealKey(day);
    let seal = await store.get(key);
    if (seal?.final) return seal;
    if (!seal) {
      seal = await store.atomic([key], ([current]) => current ? { result: current }
        : { set: [[key, { final: false }]], result: { final: false } });
    }
    if (seal.final) return seal;
    // After the intake barrier, the outstanding queue can only shrink. Any
    // server instance can complete already received actions using the frozen map.
    const pending = await store.page(receipts(day), 0, 24);
    if (pending.length) {
      const pack = await requireDay(day, dayOf(now()));
      for (let i = 0; i < pending.length; i += 4) {
        await Promise.all(pending.slice(i, i + 4).map(row => settle(day, row.member, pack)));
      }
      if (await store.count(receipts(day))) return { final: false, cutoff: null };
    }
    const top = await store.page(scoreboard(day), 0, 3);
    const frozen = { final: true, cutoff: top.length ? -top.at(-1).score : null };
    return store.atomic([key], ([current]) => current?.final ? { result: current }
      : { set: [[key, frozen]], rem: [[unsettledDays, day]], result: frozen });
  }
  async function start(day, today, identity, pack) {
    const id = account(identity);
    if (day !== today) fail(410, 'This daily has closed.');
    const key = logKey(day, id);
    const intake = receiptKey(day,id);
    for (;;) {
      const result = await store.atomic([key, sealKey(day), purgeKey(id), intake], ([existing, seal, purging, pending]) => {
        alive(purging);
        const received = Number(new Date(now()));
        if (seal || day !== dayOf(received)) fail(410, 'This daily has closed.');
        if (pending) return {result:{pending:true}};
        if (existing && (existing.state.terminal || existing.turns)) return {result:{log:existing}};
        const current = existing ?? {actions:[],state:initialState(pack.board),mapId:pack.id};
        // Resuming a pre-upgrade position may itself hand over cargo or close
        // a dead end. Keep every earlier canonical action and score intact.
        const turn = settleTurn(pack.board,current.state);
        const update = appendTurn(day,id,pack,current,turn,displayName(identity),received,false);
        if (!existing) (update.add ??= []).push([userDays(id),day,Date.parse(day)],[accounts,id,0]);
        return update;
      });
      if (!result.pending) return attemptView(pack,day,result.log);
      // An interrupted request owns its turn. Settle it before reading or
      // normalizing the saved position, even if another worker also resumes.
      await settle(day,id,pack);
    }
  }
  async function settle(day, id, pack) {
    const log = logKey(day, id);
    const key = receiptKey(day, id);
    return store.atomic([log, key], ([current, receipt]) => {
      if (!receipt) return { result: { log: current } };
      if (!current || current.mapId !== pack.id || current.actions.length !== receipt.sequence) {
        fail(503, 'The stored route and action receipt could not be reconciled.');
      }
      const clear = {del:[key], rem:[[receipts(day),id]]};
      let turn;
      try {
        if (!receipt.automatic) {
          // A durable receipt accepted by an earlier build used primitive rules.
          turn = {state:applyAction(pack.board,current.state,receipt.action),actions:[receipt.action]};
        } else {
          if (!current.turns && settleTurn(pack.board,current.state).actions.length) {
            return {...clear,result:{log:current,invalid:true}};
          }
          // Older clients send 'wait'. A new request gets the same complete
          // countdown offered in the current client; durable legacy receipts
          // above retain their original one-tick meaning.
          const intent = receipt.action[0] === 'wait' ? ['wait-green'] : receipt.action;
          turn = resolveTurn(pack.board,current.state,intent);
        }
      } catch { return {...clear,result:{log:current,invalid:true}}; }
      const update = appendTurn(day,id,pack,current,turn,receipt.name,receipt.received,receipt.action,!receipt.automatic);
      return {...clear,...update};
    });
  }
  async function act(day, identity, body, received) {
    const id = account(identity);
    checkBody(body, ['sequence', 'action']);
    const { sequence } = body;
    if (!Number.isSafeInteger(sequence) || sequence < 0) fail(400, 'Invalid action number.');
    const action = acceptedAction(body.action);
    const key = receiptKey(day, id);
    // The first storage operation after receiving the complete authenticated
    // request registers it. Reading the map and replaying the route happen later.
    const admission = await store.atomic([logKey(day,id), key, sealKey(day), purgeKey(id)], ([current, pending, seal, purging]) => {
      alive(purging);
      if (!current) fail(409, 'Start this daily before taking an action.');
      if (sequence < current.actions.length) {
        const turn = confirmedTurn(current,sequence);
        if (!turn || JSON.stringify(turn.action) !== JSON.stringify(action)) fail(409, 'Another action is already confirmed. Resume your shift.');
        return { result: { confirmed: current } };
      }
      if (pending) {
        if (pending.sequence !== sequence || JSON.stringify(pending.action) !== JSON.stringify(action)) {
          fail(409, 'A different action is being confirmed. Resume your shift.');
        }
        return { result: {} };
      }
      if (seal || dayOf(received) !== day) fail(410, 'This daily has closed.');
      if (sequence !== current.actions.length || current.state.terminal) fail(409, 'This shift has moved on. Resume to see the confirmed route.');
      const receipt = { sequence, action, received, name: displayName(identity), automatic:true };
      return { set: [[key, receipt]], add: [[receipts(day), id, received], [unsettledDays, day, Date.parse(day)]], result: {} };
    });
    const pack = await requireDay(day, dayOf(now()));
    if (admission.confirmed) return attemptView(pack, day, admission.confirmed, confirmedTurn(admission.confirmed,sequence).end);
    const result = await settle(day, id, pack);
    const turn = result.log && confirmedTurn(result.log,sequence);
    if (!turn || JSON.stringify(turn.action) !== JSON.stringify(action)) {
      fail(422, 'That action is unavailable at your current stop. Check the fuel gauge and open roads.');
    }
    return attemptView(pack, day, result.log,turn.end);
  }
  async function standings(day, id, offset) {
    const index = scoreboard(day);
    const [page, bins, own] = await Promise.all([
      store.page(index, offset, 25), store.distribution(index), id ? store.get(resultKey(day, id)) : null,
    ]);
    // All displayed places come from one score distribution, including ties
    // that begin on an earlier page. The number of bins is bounded by the map.
    let total = 0;
    const places = new Map();
    for (const bin of bins.sort((a, b) => b.points - a.points)) {
      places.set(bin.points, total + 1);
      total += bin.count;
    }
    const data = await store.many(page.map(row => resultKey(day, row.member)));
    const rows = data.flatMap(record => record && places.has(record.points)
      ? [{ ...record, rank: places.get(record.points) }] : []);
    const mine = own && places.has(own.points) ? { ...own, rank: places.get(own.points) } : null;
    return { day, offset, total, rows, mine };
  }
  async function archive(today, offset) {
    const [current, n] = await Promise.all([store.get(dayKey(today)), store.count(opened)]);
    const skip = current ? 1 : 0;
    const list = await store.page(opened, offset + skip, 20);
    const details = await store.many(list.map(row => infoKey(row.member)));
    const days = list.flatMap((row, i) => row.member < today && details[i]
      ? [{ day: row.member, difficulty: details[i].difficulty }] : []);
    return { days, total: Math.max(0, n - skip), offset };
  }
  async function award(day, id, seal) {
    if (!id || seal.cutoff == null) return false;
    const own = await store.get(resultKey(day, id));
    return !!own && own.points >= seal.cutoff;
  }
  async function remixList(day, pack, id, seal, offset) {
    const [page, total, qualified, existing] = await Promise.all([
      store.page(bonuses(day), offset, 25), store.count(bonuses(day)),
      award(day, id, seal), id ? store.get(claimKey(day, id)) : null,
    ]);
    const rows = await store.many(page.map(row => bonusKey(day, row.member)));
    const eligible = qualified && !existing;
    const edits = eligible ? pack.edits.map(({ id, label, board }) => ({ id, label, board })) : [];
    return { day, offset, total, final: seal.final, items: rows.filter(Boolean).map(publicBonus), eligible, edits };
  }
  async function publish(day, pack, identity, body, seal) {
    const id = account(identity);
    checkBody(body, ['editId', 'actions']);
    const edit = pack.edits.find(item => item.id === body.editId);
    if (!edit) fail(422, 'Choose a verified change for this map.');
    if (!Array.isArray(body.actions) || body.actions.length < 1 || body.actions.length > maxRouteLength(edit.board)) fail(422, 'Provide a complete demonstration route.');
    const actions = body.actions.map(acceptedAction);
    const claim = claimKey(day, id);
    const bonus = { id: randomUUID(), userId: id, author: displayName(identity), label: edit.label, editId: edit.id, actions };
    return store.atomic([claim, resultKey(day, id), purgeKey(id)], ([existing, result, purging]) => {
      alive(purging);
      if (existing) {
        if (!existing.removed && existing.editId === edit.id && JSON.stringify(existing.actions) === JSON.stringify(actions)) {
          return { result: publicBonus(existing) };
        }
        fail(409, 'Your remix for this day has already been used.');
      }
      if (!result || seal.cutoff == null || result.points < seal.cutoff) fail(403, 'This editing reward belongs to the top three places.');
      let state;
      try { state = replayTurns(edit.board,actions); }
      catch { fail(422, 'This route contains an unavailable action or skips a handover.'); }
      if (!state.terminal || score(edit.board,state) <= 0) fail(422, 'Finish a route with a delivery on your edited map.');
      return { set: [[claim, bonus], [bonusKey(day, bonus.id), bonus]],
        add: [[bonuses(day), bonus.id, -Number(new Date(now()))]], result: publicBonus(bonus) };
    });
  }
  async function handle(method, pathname, body, identity) {
    const url = new URL(pathname, 'http://courier.local');
    const path = url.pathname;
    const received = Number(new Date(now()));
    const today = dayOf(received);
    const id = identity?.userId || null;
    if (method === 'GET' && path === '/api/today') {
      const pack = await dayRecord(today, today);
      const log = pack && id ? await store.get(logKey(today, id)) : null;
      return { day: today, open: !!pack, authenticated: !!id, username: id ? displayName(identity) : null,
        difficulty: pack?.difficulty ?? null,
        attempt: log ? { sequence: log.actions.length, terminal: log.state.terminal, points: score(pack.board, log.state) } : null };
    }
    if (method === 'GET' && path === '/api/archive') return archive(today, parseOffset(url.searchParams));
    const route = /^\/api\/days\/([^/]+)\/(start|action|practice|standings|remixes)(?:\/([\w-]+))?$/.exec(path);
    if (!route || (route[3] && route[2] !== 'remixes')) fail(404, 'Unknown game route.');
    const [, day, operation, child] = route;
    checkDay(day);
    if (operation === 'action' && method === 'POST') return act(day, identity, body, received);
    const pack = await requireDay(day, today);
    const closed = day < today;
    if (operation === 'start' && method === 'POST') {
      checkBody(body ?? {}, []);
      return start(day, today, identity, pack);
    }
    if (operation === 'practice' && method === 'GET') {
      if (!closed) {
        if (!id || !(await store.get(logKey(day, id)))?.state.terminal) fail(403, 'Finish your ranked shift to practice today’s city.');
      }
      return publicEntry(pack, day);
    }
    if (operation === 'standings' && method === 'GET') {
      const final = closed ? (await finalize(day)).final : false;
      return { ...await standings(day, id, parseOffset(url.searchParams)), final };
    }
    if (operation === 'remixes') {
      if (!closed) fail(403, 'Remixes unlock after the official day closes.');
      const seal = await finalize(day);
      if (!seal.final && method === 'POST') fail(409, 'The last on-time receipts are being verified.');
      if (method === 'GET' && child) {
        const record = await store.get(bonusKey(day, child));
        if (!record) fail(404, 'This remix is unavailable.');
        const edit = pack.edits.find(choice => choice.id === record.editId);
        if (!edit) fail(503, 'The archived remix is unavailable.');
        return { ...publicBonus(record), day, board: edit.board };
      }
      if (method === 'GET') return remixList(day, pack, id, seal, parseOffset(url.searchParams));
      if (method === 'POST' && !child) return publish(day, pack, identity, body, seal);
    }
    fail(405, 'This method is unavailable for this game route.');
  }

  async function removeRemix(day, id) {
    checkDay(day);
    const key = bonusKey(day, id);
    const record = await store.get(key);
    if (!record) return { removed: false };
    const claim = claimKey(day, record.userId);
    return store.atomic([key, claim], ([current, grant]) => {
      if (!current) return { result: { removed: false } };
      const retainedClaim = grant ? [[claim, { id, removed: true }]] : [];
      return { set: retainedClaim, del: [key], rem: [[bonuses(day), id]], result: { removed: true } };
    });
  }
  async function listAccounts(cursor = null, limit = 25) {
    const count = batchLimit(limit);
    const page = await store.after(accounts, cursor, count + 1);
    const userIds = page.slice(0, count);
    return { userIds, nextCursor: page.length > count ? userIds.at(-1) : null };
  }
  async function removeAccount(id, limit = 25) {
    account({ userId: id });
    const size = batchLimit(limit);
    const marker = purgeKey(id);
    await store.atomic([marker], ([active]) => active ? {} : { set: [[marker, true]] });
    const played = userDays(id);
    const days = await store.page(played, 0, size + 1);
    let removedDays = 0;
    for (const { member: day } of days.slice(0, size)) {
      const log = logKey(day, id);
      const result = resultKey(day, id);
      const claim = claimKey(day, id);
      // If the deletion coincides with UTC rollover, settle original awards
      // before removing the score, even if no one has opened the archive yet.
      for (;;) {
        if (day < dayOf(now()) && !(await finalize(day)).final) {
          return { done: false, removed: removedDays };
        }
        const removed = await store.atomic([claim, marker, sealKey(day), result], ([bonus, active, seal, previous]) => {
          if (!active) return { result: true };
          if (day < dayOf(now()) && !seal?.final) return { result: false };
          const del = [log, result, claim, receiptKey(day,id)];
          const rem = [[scoreboard(day), id], [played, day], [receipts(day), id]];
          if (bonus) {
            del.push(bonusKey(day, bonus.id));
            rem.push([bonuses(day), bonus.id]);
          }
          const adjust = previous ? [[scoreboard(day), previous.points, -1]] : [];
          return { del, rem, adjust, result: true };
        });
        if (removed) break;
      }
      removedDays++;
    }
    const done = days.length <= size;
    if (done) await store.atomic([marker], ([active]) => active
      ? { del: [marker], rem: [[accounts, id]] } : {});
    return { done, removed: removedDays };
  }
  async function settleClosedDays(limit = 3) {
    const days = await store.page(unsettledDays, 0, batchLimit(limit));
    const today = dayOf(now());
    for (const { member: day } of days) if (day < today) await finalize(day);
  }
  return { handle, removeRemix, listAccounts, removeAccount, settleClosedDays };
}
