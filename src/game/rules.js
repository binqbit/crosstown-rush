export const RULES_VERSION = 1;

// The order of parcel statuses is the order on the map. Each package pays once.
export const WAITING = 0;
export const CARRIED = 1;
export const DELIVERED = 2;
export const RECOVERED = 3;

export function validateBoard(board) {
  if (!board || !Array.isArray(board.nodes) || board.nodes.length === 0 ||
      !Array.isArray(board.edges) || !Array.isArray(board.parcels) || !board.parcels.length ||
      !Number.isSafeInteger(board.H) || board.H <= 0) {
    throw new Error('Invalid shift map');
  }
  const nodes = new Set(board.nodes);
  if (nodes.size !== board.nodes.length || !nodes.has(board.start) ||
      board.nodes.some(node => typeof node !== 'string' || !node)) {
    throw new Error('Invalid city stops');
  }
  if (board.fuel !== undefined) {
    const fuel = board.fuel;
    if (!fuel || !Number.isSafeInteger(fuel.initial) || fuel.initial < 1 || fuel.initial >= board.H ||
        !Number.isSafeInteger(fuel.price) || fuel.price <= 0 ||
        !Array.isArray(fuel.stations) || !fuel.stations.length ||
        fuel.stations.length !== new Set(fuel.stations).size || fuel.stations.some(node => !nodes.has(node))) {
      throw new Error('Invalid fuel supply');
    }
  }
  const roads = new Set();
  for (const {src, dst, cost, windows} of board.edges) {
    const key = JSON.stringify([src, dst]);
    if (roads.has(key) || !nodes.has(src) || !nodes.has(dst) || !Number.isSafeInteger(cost) ||
        cost <= 0 || !Array.isArray(windows)) {
      throw new Error('Invalid road');
    }
    roads.add(key);
    let lastClose = 0;
    for (const window of windows) {
      if (!Array.isArray(window) || window.length !== 2 || !window.every(Number.isSafeInteger) ||
          window[0] < lastClose || window[1] <= window[0]) {
        throw new Error('Invalid green departure window');
      }
      lastClose = window[1];
    }
  }
  const ids = new Set();
  for (const {id, origin, drop, value, recovery, partial} of board.parcels) {
    if (!id || typeof id !== 'string' || ids.has(id) || !nodes.has(origin) || !nodes.has(drop) ||
        !Number.isSafeInteger(value) || value <= 0 || !Number.isSafeInteger(partial) ||
        (recovery === null ? partial !== 0 :
          !nodes.has(recovery) || recovery === drop || partial <= 0 || partial >= value)) {
      throw new Error('Invalid package contract');
    }
    ids.add(id);
  }
  if (board.parcels[0].origin !== board.start) throw new Error('Starter package must begin at the van');
  return board;
}

export function initialState(board) {
  const state = {node: board.start, t: 0, status: board.parcels.map((_, i) => i === 0 ? CARRIED : WAITING), terminal: false};
  if (board.fuel) state.bought = 0;
  return state;
}

export function fuelLeft(board, state) {
  return (board.fuel ? board.fuel.initial + state.bought : board.H) - state.t;
}

export function maxRouteLength(board) {
  return board.H + (board.fuel ? board.H - board.fuel.initial : 0) + 1;
}

export function score(board, state) {
  return board.parcels.reduce((points, parcel, i) => {
    if (state.status[i] === DELIVERED) return points + parcel.value;
    if (state.status[i] === RECOVERED) return points + parcel.partial;
    return points;
  }, board.fuel && state.bought ? -state.bought * board.fuel.price : 0);
}

export function affordableFuel(board, state) {
  if (!board.fuel || state.terminal) return 0;
  return Math.min(board.H - board.fuel.initial - state.bought, Math.floor(score(board,state) / board.fuel.price));
}

export function fuelOffer(board, state) {
  return board.fuel?.stations.includes(state.node) ? affordableFuel(board,state) : 0;
}

export function legalActions(board, state) {
  if (state.terminal) return [];
  const cargo = state.status.filter(phase => phase === CARRIED).length;
  const accepted = [];
  const actions = [];
  const fuel = fuelLeft(board,state);
  for (const [i, parcel] of board.parcels.entries()) {
    if (fuel < 1) break;
    if (state.status[i] === CARRIED && (state.node === parcel.drop || state.node === parcel.recovery)) {
      accepted.push(parcel.id);
    } else if (state.status[i] === WAITING && state.node === parcel.origin && cargo < 2) {
      actions.push(['pick', parcel.id]);
    }
  }
  accepted.sort();
  // Two slots yield at most three unloading choices: both together or either alone.
  if (accepted.length === 2) actions.push(['drop', ...accepted]);
  for (const id of accepted) actions.push(['drop', id]);
  for (const road of board.edges) {
    if (road.src !== state.node || road.cost > fuel) continue;
    if (!road.windows.length || road.windows.some(([open, close]) => open <= state.t && state.t < close)) {
      actions.push(['move', road.dst]);
    }
  }
  if (fuel > 0) actions.push(['wait']);
  const offer = fuelOffer(board,state);
  for (let gallons = 1; gallons <= offer; gallons++) actions.push(['refuel',String(gallons)]);
  actions.push(['finish']);
  return actions;
}

export function applyAction(board, state, action) {
  if (!Array.isArray(action) || action.length < 1 || action.length > 3 ||
      !action.every(part => typeof part === 'string')) {
    throw new Error('Invalid action');
  }
  const [kind, ...args] = action;
  if (kind === 'drop') args.sort();
  const chosen = [kind, ...args];
  const legal = legalActions(board, state).some(option =>
    option.length === chosen.length && option.every((part, i) => part === chosen[i]));
  if (!legal) throw new Error('That action is unavailable from this stop');

  if (kind === 'finish') return {...state, terminal: true};
  if (kind === 'refuel') return {...state, bought: state.bought + Number(args[0])};
  let node = state.node;
  let t = state.t + 1;
  let status = state.status;
  if (kind === 'move') {
    const road = board.edges.find(edge => edge.src === node && edge.dst === args[0]);
    node = road.dst;
    t = state.t + road.cost;
  } else if (kind === 'pick' || kind === 'drop') {
    status = board.parcels.map((parcel, i) => {
      if (!args.includes(parcel.id)) return state.status[i];
      if (kind === 'pick') return CARRIED;
      return node === parcel.drop ? DELIVERED : RECOVERED;
    });
  }
  const after = {...state, node, t, status, terminal: t === board.H};
  if (board.fuel && fuelLeft(board,after) === 0 && !fuelOffer(board,after)) after.terminal = true;
  return after;
}

export function replay(board, actions) {
  if (!Array.isArray(actions) || actions.length > maxRouteLength(board)) throw new Error('Invalid route length');
  return actions.reduce((state, action) => applyAction(board, state, action), initialState(board));
}
