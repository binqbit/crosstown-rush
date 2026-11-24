import {CARRIED, DELIVERED, RECOVERED, WAITING, legalActions, score} from '../game/rules.js'
import {btn, dateLabel, difficultyName, esc, icon, link} from './view.js'
import {streetMap, roadDetails} from './map.js'
import './cockpit.css'

const modes = {ranked:'Ranked shift', tutorial:'Tutorial', practice:'Practice shift', bonus:'Bonus remix', author:'Remix workshop'}
const statuses = ['At pickup', 'In the van', 'Delivered', 'Recovered']
const ticks = n => n === 1 ? '1 tick' : n + ' ticks'
const roadTo = (board, src, dst) => board.edges.find(e => e.src === src && e.dst === dst)
const parcelById = (board, id) => board.parcels.find(p => p.id === id)
const payout = (parcel, node) => parcel.drop === node ? parcel.value : parcel.partial
const deliveryGain = (board, node, ids) => ids.reduce((sum, id) => sum + payout(parcelById(board, id), node), 0)
const usableWindow = (road, tick, horizon) => road.windows.find(([start, end]) =>
  tick < end && Math.max(start, tick) + road.cost <= horizon)

function lesson(board, state, actions) {
  const {node, status, t} = state
  if (actions.some(a => a[0] === 'drop')) return node === 'Exchange' && status[0] === CARRIED
    ? 'Deliver A here for 100 points. Unloading takes one tick and frees its slot.'
    : 'You have cargo for this stop. Choose a delivery to collect its payment. Unloading two together costs just one tick.'
  const roads = actions.filter(a => a[0] === 'move').map(a => roadTo(board, node, a[1]))
  if (!roads.length) return 'There is no reachable next stop on this tick. Stay here to advance the clock by one tick, or finish with your current score.'
  if (roads.every(e => t + e.cost === board.H)) return 'Driving now uses your last ticks. Arriving on the final tick leaves no time to unload.'
  if (node === 'Depot') return 'A is aboard for the Exchange. Choose Market to set off, or choose your van on the map to stay one tick.'
  if (node === 'Market') {
    if (status[1] === WAITING && t + roadTo(board, node, 'Exchange').cost + 1 === board.H) return 'Driving straight to the Exchange leaves one tick to deliver A. Picking up or waiting here would use that tick.'
    return status[1] === WAITING ? 'B pays at the Library. Load it here or save your spare slot for the Exchange. Every road is one-way.'
      : 'B is aboard. The Exchange takes A, and the Library takes B. Each delivery needs a tick after arrival.'
  }
  if (node === 'Exchange') {
    if (status[1] === CARRIED) return 'B pays at the Library. The bridge packages go the other way, so check your cargo before driving.'
    if (status[2] === CARRIED && status[3] === CARRIED) return 'Both bridge packages are aboard. Compare the arrival tick at the Bridge with its green departures.'
    return 'C and D share a destination. Loading costs one tick per package. Unloading both together costs one tick.'
  }
  if (node === 'Bridge') return roads.some(e => e.dst === 'Harbor')
    ? 'The Harbor crossing admits departures through tick 26. Once you enter on green, you can finish the crossing.'
    : 'The Harbor crossing is closed. The Shelter accepts each bridge package for 40 points.'
  return 'Compare the arrival ticks before you drive. You need one more tick at the destination to collect a payment.'
}

export function describe(board, state, action) {
  const [type, ...items] = action
  switch (type) {
    case 'move': return ['Drove to ' + items[0], ticks(roadTo(board, state.node, items[0]).cost), 'pin']
    case 'pick': return ['Load ' + items[0] + ' for ' + parcelById(board, items[0]).drop, '1 tick', 'box']
    case 'drop': return ['Deliver ' + items.join(' + '), '+' + deliveryGain(board, state.node, items) + ' pts · 1 tick', 'check']
    case 'wait': return ['Stayed at ' + state.node, '1 tick', 'pause']
    case 'finish': return ['Finish shift', 'Keep score', 'flag']
  }
}

function instruments(board, state, cargo, feedback) {
  const timeLeft = board.H - state.t
  const last = feedback?.action?.[0]
  const gain = feedback?.gain || 0
  const slots = cargo.map(p => '<span class="trip-slot occupied"><b>' + esc(p.id) + '</b><span>' + esc(p.drop) +
    '<small>' + p.value + ' pts</small>' + (p.recovery ? '<small class="trip-slot-alt"><span aria-hidden="true">↩ </span><span class="sr">Recovery at </span>' + esc(p.recovery) + ' · ' + p.partial + ' pts</small>' : '') + '</span></span>')
  while (slots.length < 2) slots.push('<span class="trip-slot empty"><i aria-hidden="true">+</i><span>Empty slot</span></span>')
  return '<div class="trip-status-wrap"><span class="shift-sync" hidden role="status">Saving move…</span><div class="instruments trip-hud" aria-label="Shift status">' +
    '<div class="trip-meter time' + (timeLeft <= 5 ? ' low' : '') + '"><small>' + icon('clock') + 'Ticks left</small><strong data-ticks-left="' + timeLeft + '">' + timeLeft + ' <em>/ ' + board.H + '</em></strong><span class="trip-time-track" aria-hidden="true"><i style="width:' + (100 * timeLeft / board.H) + '%"></i></span></div>' +
    '<div class="trip-meter"><small>' + icon('flag') + 'Score</small><strong data-score="' + score(board, state) + '">' + score(board, state) + ' <em>pts</em></strong>' +
    (gain ? '<span class="trip-gain">+' + gain + '</span>' : '') + '</div>' +
    '<div class="trip-van' + (last === 'pick' || last === 'drop' ? ' cargo-updated' : '') + '"><small>' + icon('box') + 'Cargo <span>' + cargo.length + '/2</span></small><div class="trip-slots">' + slots.join('') + '</div></div></div></div>'
}

function feedbackText(feedback, board) {
  if (!feedback) return ''
  const [kind, ...ids] = feedback.action
  switch (kind) {
    case 'move': {
      const from = feedback.from.node
      const hasReturnRoad = board.edges.some(e => e.src === feedback.to.node && e.dst === from)
      return (hasReturnRoad ? 'Arrived from ' : 'One-way from ') + from
    }
    case 'pick': return 'Loaded package ' + ids[0]
    case 'drop': return 'Delivered ' + ids.join(' + ') + ' · +' + feedback.gain + ' pts'
    case 'wait': return 'Stayed at ' + feedback.to.node + ' for one tick'
    default: return ''
  }
}

function arrivalNotes(board, state, target, arrival, nextActions) {
  const jobs = []
  const delivery = nextActions.find(a => a[0] === 'drop')
  if (delivery) {
    const ids = delivery.slice(1)
    jobs.push('Then deliver ' + ids.join(' + ') + ' for ' + deliveryGain(board, target, ids) + ' pts')
  }
  const pickups = nextActions.filter(a => a[0] === 'pick').map(a => a[1])
  if (pickups.length) jobs.push('Pickup ' + pickups.join(' or '))
  else if (!delivery && board.parcels.some((p, i) => p.origin === target && state.status[i] === WAITING)) jobs.push('Pickup · van full')
  if (jobs.length) return jobs

  const signal = board.edges.find(e => e.src === target && e.windows.length)
  if (!signal) return []
  const window = usableWindow(signal, arrival, board.H)
  if (!window) return ['No ' + signal.dst + ' trip left']
  if (window[0] > arrival) return [signal.dst + ' opens at tick ' + window[0]]
  return [signal.dst + ' open through tick ' + Math.min(board.H - signal.cost, window[1] - 1)]
}

function waitNotes(actions, nextActions) {
  const destinations = list => list.filter(a => a[0] === 'move').map(a => a[1])
  const now = destinations(actions)
  const next = destinations(nextActions)
  const opening = next.filter(name => !now.includes(name)).map(name => name + ' opens')
  const closing = now.filter(name => !next.includes(name)).map(name => name + ' unavailable next tick')
  return opening.concat(closing)
}

function destinationButton(board, state, action, index, busy, actions) {
  const stay = action[0] === 'wait'
  const node = stay ? state.node : action[1]
  const cost = stay ? 1 : roadTo(board, state.node, node).cost
  const arrival = state.t + cost
  let notes = ['Shift ends']
  if (arrival < board.H) {
    const nextActions = legalActions(board, {...state, node, t:arrival})
    notes = stay ? waitNotes(actions, nextActions) : arrivalNotes(board, state, node, arrival, nextActions)
  }
  return '<button type="button" class="trip-action trip-place is-' + action[0] + '" data-action="' + index + '"' + (busy ? ' disabled' : '') + '>' +
    '<span class="trip-place-name">' + icon(stay ? 'pause' : 'pin') + '<b>' + esc(stay ? 'Stay here' : node) + '</b></span>' +
    '<span class="trip-place-time"><b>' + ticks(cost) + '</b><span>' + (stay ? 'Until tick ' : 'Arrive at tick ') + arrival + '</span></span>' +
    (notes.length ? '<small class="trip-place-note">' + esc(notes.join(' · ')) + '</small>' : '') + '</button>'
}

function command(board, state, action, index, busy) {
  const [kind, ...ids] = action
  let name, detail, cost, symbol
  if (kind === 'pick') {
    const p = parcelById(board, ids[0])
    name = 'Load ' + p.id
    detail = p.drop + ' · ' + p.value + ' pts'
    if (p.recovery) detail += ' / ' + p.recovery + ' · ' + p.partial + ' pts'
    cost = '1 tick'
    symbol = 'box'
  } else if (kind === 'drop') {
    name = 'Deliver ' + ids.join(' + ')
    detail = '+' + deliveryGain(board, state.node, ids) + ' pts'
    if (ids.some(id => parcelById(board, id).recovery === state.node)) detail += ' · recovery'
    cost = '1 tick'
    symbol = 'check'
  } else {
    name = 'Finish shift'
    symbol = 'flag'
  }
  if ((kind === 'pick' || kind === 'drop') && state.t + 1 === board.H) detail += ' · shift ends'
  return '<button type="button" class="trip-action is-' + kind + '" data-action="' + index + '"' + (busy ? ' disabled' : '') + '>' +
    '<span class="trip-action-icon">' + icon(symbol) + '</span><span class="trip-action-label"><b>' + esc(name) + '</b>' +
    (detail ? '<small>' + esc(detail) + '</small>' : '') + '</span>' + (cost ? '<span class="trip-cost">' + esc(cost) + '</span>' : '') + '</button>'
}

function unavailableRoads(board, state, actions) {
  return board.edges.filter(e => e.src === state.node && !actions.some(a => a[0] === 'move' && a[1] === e.dst)).map(e => {
    let why
    if (state.t + e.cost > board.H) why = 'needs ' + ticks(e.cost) + ' to drive'
    else {
      const next = usableWindow(e, state.t, board.H)
      why = next ? 'opens at tick ' + next[0] : 'no green departures left'
    }
    return '<p class="trip-closed">' + icon('road') + '<span>' + esc(e.dst) + ' · ' + esc(why) + '</span></p>'
  }).join('')
}

function controls(run, actions, cargo, options) {
  const {board, state, mode} = run
  const indexed = actions.map((a, i) => ({action:a, index:i}))
  const local = indexed.filter(({action}) => action[0] === 'pick' || action[0] === 'drop')
  // Group unloading is listed first, followed by the single-package alternatives.
  local.sort((a, b) => Number(b.action[0] === 'drop') - Number(a.action[0] === 'drop') || b.action.length - a.action.length)
  const choices = indexed.filter(({action}) => action[0] === 'move' || action[0] === 'wait')
  const buttons = rows => rows.map(({action, index}) => command(board, state, action, index, options.busy)).join('')
  const blockedPickup = cargo.length === 2 && board.parcels.some((p, i) => p.origin === state.node && state.status[i] === WAITING)
  const feedback = feedbackText(options.feedback, board)
  const blocked = unavailableRoads(board, state, actions)
  const endOfRoad = choices.length === 1 && !local.length && !blocked
  return '<section class="trip-controls" aria-label="Your turn"><header class="trip-stop"><span class="trip-stop-pin">' + icon('van') + '</span><div><span class="trip-kicker">Current stop</span><h2>' + esc(state.node) +
    '</h2></div><span class="trip-now">Tick <b>' + state.t + '</b></span></header>' +
    '<div class="command-list trip-commands">' +
    (local.length || blockedPickup ? '<div class="trip-command-group trip-local"><h3>Packages at ' + esc(state.node) + '</h3>' + buttons(local) +
      (blockedPickup ? '<p class="trip-closed">' + icon('box') + 'Both slots are occupied.</p>' : '') + '</div>' : '') +
    '<div class="trip-destinations" role="group" aria-labelledby="destination-title"><h3 id="destination-title">Where next?</h3><div class="trip-places">' +
    choices.map(({action, index}) => destinationButton(board, state, action, index, options.busy, actions)).join('') + '</div>' +
    blocked + (endOfRoad ? '<p class="trip-closed">Last stop. Finish your shift to see your delivery receipt.</p>' : '') + '</div></div>' +
    '<div class="trip-minor">' + buttons(indexed.filter(({action}) => action[0] === 'finish')) +
    (feedback ? '<span class="trip-feedback">' + icon('check') + esc(feedback) + '</span>' : '') + '</div>' +
    (options.confirm ? '<div class="trip-confirm" role="group" aria-label="Confirm finish"><p>Finish with <b>' + score(board, state) + ' points</b>?</p>' +
      btn('confirm-finish', 'Finish now', 'button primary') + btn('cancel-finish', 'Keep driving', 'button outline') + '</div>' : '') +
    (mode === 'tutorial' ? '<aside class="trip-lesson">' + icon('book') + '<p>' + esc(lesson(board, state, actions)) + '</p></aside>' : '') +
    '</section>'
}

function manifest(board, state) {
  return '<details class="trip-document" id="parcel-manifest"><summary>' + icon('box') + 'Package manifest <span>' + board.parcels.length + ' jobs</span></summary>' +
    '<ul class="trip-contracts">' + board.parcels.map((p, i) => {
      const status = state.status[i]
      return '<li><b class="trip-id">' + esc(p.id) + '</b><div><small class="trip-status s' + status + '">' + statuses[status] + '</small><b>' + esc(p.origin) + ' → ' + esc(p.drop) +
        '</b>' + (p.recovery ? '<span>Recovery at ' + esc(p.recovery) + ' · ' + p.partial + ' pts</span>' : '') + '</div><strong>' + p.value + ' <small>pts</small></strong></li>'
    }).join('') + '</ul></details>'
}

function signals(board, state) {
  return board.edges.filter(e => e.windows.length).map(e => {
    const green = e.windows.find(([a, b]) => a <= state.t && state.t < b)
    const next = e.windows.find(([a]) => a > state.t)
    const text = green ? 'Green through tick ' + (green[1] - 1) : next ? 'Red until tick ' + next[0] : 'Green window closed'
    return '<div class="trip-signal"><i class="' + (green ? 'green' : 'red') + '" aria-hidden="true"></i><b>' + esc(e.src) + ' → ' + esc(e.dst) + '</b><span>' + text + '</span></div>'
  }).join('')
}

function drivenRoads(start, actions) {
  const roads = []
  let from = start
  for (const [kind, to] of actions) {
    if (kind !== 'move') continue
    if (!roads.some(([a, b]) => a === from && b === to)) roads.push([from, to])
    from = to
  }
  return roads
}

function mapPanel(run, actions, options, traveled) {
  const {board, state, day} = run
  const zoomLabel = options.zoom ? 'Fit map' : 'Enlarge map'
  return '<section class="trip-board" aria-label="City map"><div class="trip-board-head"><h2>' + icon('road') + 'City map</h2>' +
    '<span class="trip-stop-count">' + board.nodes.length + ' stops</span><button type="button" class="trip-zoom" data-do="zoom" aria-label="' + zoomLabel + '" title="' + zoomLabel + '" aria-pressed="' + !!options.zoom + '">' +
    icon(options.zoom ? 'minus' : 'plus') + '</button></div><div class="map-wrap' + (options.zoom ? ' enlarged' : '') + '">' +
    streetMap(board, state, actions, options.busy, options.feedback, traveled, day || 'tutorial') + '</div>' +
    '<div class="trip-key"><span class="key-van">' + icon('van') + (state.terminal ? 'Your van' : 'Stay here · 1 tick') + '</span>' +
    (state.terminal ? '' : '<span><i class="key-open"></i>Available stop</span>') +
    '<span>' + icon('arrow') + 'Travel direction</span>' +
    (traveled.length ? '<span><i class="key-driven" aria-hidden="true"></i>Already driven</span>' : '') +
    '<span>' + icon('box') + 'Pickup</span><span>' + icon('flag') + 'Delivery</span>' +
    (board.parcels.some(p => p.recovery) ? '<span>' + icon('reset') + 'Recovery</span>' : '') + '</div>' +
    (state.terminal ? '' : signals(board, state)) + '</section>'
}

function receipt(run, points) {
  const {board, state, day, mode} = run
  const delivered = board.parcels.filter((_, i) => state.status[i] === DELIVERED || state.status[i] === RECOVERED)
  const note = {
    ranked:'Your official score is recorded in the daily standings.',
    tutorial:'Tutorial scores stay out of the daily standings.',
    bonus:'This score counts for this remix run only.',
    author: points ? 'Publish the remix with this route as your demonstration.' : 'Complete a delivery to publish your remix.',
    practice:'Your official standing stays the same.'
  }[mode]
  let buttons
  if (mode === 'ranked') buttons = link('#practice/' + day, 'Try another route', 'button primary', 'reset') + link('#standings/' + day, 'Standings', 'button outline', 'trophy')
  else if (mode === 'author') buttons = (points ? btn('publish', 'Publish remix', 'button primary', 'check') : '') + btn('restart', 'Drive again', 'button outline', 'reset')
  else buttons = btn('restart', mode === 'tutorial' ? 'Replay tutorial' : 'Try another route', 'button primary', 'reset') + (mode === 'tutorial' ? link('#daily', 'Daily dispatch', 'button outline', 'arrow') : link('#archive', 'Archive', 'button outline', 'archive'))
  return '<section class="receipt trip-receipt" aria-label="Shift receipt"><div class="trip-result"><span class="trip-kicker">' + icon('flag') + 'Shift complete</span><h2>' + points + ' <span>points</span></h2>' +
    '<p>' + note + '</p><div class="receipt-links">' + buttons + '</div></div><div class="trip-stub"><h3>Delivery receipt</h3><div class="trip-stub-meta"><span>' + esc(state.node) + '</span><span>Tick ' + state.t + ' / ' + board.H + '</span></div>' +
    (delivered.length ? '<ul>' + delivered.map(p => {
      const recovered = state.status[board.parcels.indexOf(p)] === RECOVERED
      return '<li><b>' + esc(p.id) + '</b><span>' + esc(recovered ? p.recovery : p.drop) + (recovered ? ' · recovery' : '') + '</span><strong>+' + (recovered ? p.partial : p.value) + '</strong></li>'
    }).join('') + '</ul>' : '<p>No packages delivered.</p>') +
    '<div class="trip-stub-total"><span>' + delivered.length + ' of ' + board.parcels.length + ' delivered</span><b>' + points + ' pts</b></div></div></section>'
}

export function shiftView(run, options = {}) {
  const {board, state, mode, day} = run
  const actions = state.terminal ? [] : legalActions(board, state)
  const traveled = drivenRoads(board.start, run.actions)
  const cargo = board.parcels.filter((_, i) => state.status[i] === CARRIED)
  const log = run.log.length ? '<details class="trip-document" id="route-log"><summary>' + icon('road') + 'Recent moves</summary><ol class="trip-log" start="' + ((run.sequence ?? run.log.length) - Math.min(8, run.log.length) + 1) + '">' +
    run.log.slice(-8).map(entry => '<li>' + esc(entry) + '</li>').join('') + '</ol></details>' : ''
  return '<div class="page shift-page trip"><header class="trip-title"><h1>' + esc(modes[mode]) + '</h1><div>' +
    (day ? '<span class="trip-date"><time datetime="' + esc(day) + '">' + esc(dateLabel(day, true)) + '</time>' +
      (run.difficulty ? ' · ' + esc(difficultyName(run.difficulty)) : '') + '</span>' : '') +
    (mode === 'ranked' ? '<span class="trip-ranked">Official attempt</span>' : '') + '</div></header>' +
    (mode === 'bonus' || mode === 'author' ? '<div class="edit-note">' + icon('layers') + '<div>' + esc(run.editLabel) + (mode === 'bonus' ? '<small>By ' + esc(run.author) + ' · Remix ID <code>' + esc(run.editId) + '</code></small>' : '') + '</div></div>' : '') +
    (options.notice ? '<div class="notice" role="alert">' + esc(options.notice) + '</div>' : '') +
    (state.terminal ? receipt(run, score(board, state)) + '<details class="trip-review" id="route-review"><summary>' + icon('road') + 'Review your final map</summary>' + mapPanel(run, actions, options, traveled) + '</details>' :
      instruments(board, state, cargo, options.feedback) + '<div class="trip-playfield">' + controls(run, actions, cargo, options) + mapPanel(run, actions, options, traveled) + '</div>') +
    '<div class="trip-documents">' + manifest(board, state) + roadDetails(board, traveled) + log + '</div></div>'
}
