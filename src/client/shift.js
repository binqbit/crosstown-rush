import {CARRIED, DELIVERED, RECOVERED, WAITING, legalActions, score} from '../game/rules.js'
import {btn, dateLabel, difficultyName, esc, icon, link} from './view.js'
import {streetMap, roadDetails} from './map.js'
import {streetNavigator} from '../game/streets.js'
import './cockpit.css'

const modes = {ranked:'Ranked shift', tutorial:'Your first delivery', practice:'Practice shift', bonus:'Bonus remix', author:'Remix workshop'}
const statuses = ['At pickup', 'In the van', 'Delivered', 'Recovered']
const ticks = n => n === 1 ? '1 tick' : n + ' ticks'
const roadTo = (board, src, dst) => board.edges.find(e => e.src === src && e.dst === dst)
const parcelById = (board, id) => board.parcels.find(p => p.id === id)
const payout = (parcel, node) => parcel.drop === node ? parcel.value : parcel.partial
const deliveryGain = (board, node, ids) => ids.reduce((sum, id) => sum + payout(parcelById(board, id), node), 0)
const usableWindow = (road, tick, horizon) => road.windows.find(([start, end]) =>
  tick < end && Math.max(start, tick) + road.cost <= horizon)

function lesson(board, state, actions) {
  const {node, t, status} = state
  const drop = actions.find(a => a[0] === 'drop')
  if (drop) {
    const ids = drop.slice(1)
    const payment = deliveryGain(board, node, ids)
    return [ids.length > 1 ? 'Unload both together' : 'Collect your payment',
      'Choose Deliver ' + ids.join(' + ') + ' to earn ' + payment + ' points in one tick.']
  }

  const roads = actions.filter(a => a[0] === 'move').map(a => roadTo(board, node, a[1]))
  const canUnloadAfter = name => roads.some(e => e.dst === name && t + e.cost < board.H)
  const finish = ['End your shift here', 'Choose Finish shift to see your deliveries and score.']
  if (!roads.length) return actions.some(a => a[0] === 'pick')
    ? ['No time for another delivery', 'The packages here need another trip. Choose Finish shift to see your score.']
    : finish
  if (roads.every(e => t + e.cost === board.H)) {
    return ['One last drive?', 'Driving now uses your remaining time. You can also finish here.']
  }

  if (node === 'Depot' || node === 'Market') {
    const marketToExchange = roadTo(board, 'Market', 'Exchange').cost
    const atMarket = node === 'Depot' ? t + roadTo(board, node, 'Market').cost : t
    const atExchange = atMarket + marketToExchange
    if (atExchange >= board.H) return ['Time is running short', 'There is too little time left to drive to Exchange and unload. You can finish and try again.']
    if (node === 'Depot') return ['Make your first trip', 'Drive to Market first. From there you can reach Exchange.']
    const atLibraryWithB = atExchange + 1 + roadTo(board, 'Exchange', 'Library').cost
    if (status[1] === WAITING && atLibraryWithB < board.H) {
      return ['Choose what to carry', 'Pick up B for Library, or drive on with room for another package.']
    }
    return ['Take A to its address', 'Drive to Exchange, then unload A to collect its payment.']
  }
  if (node === 'Exchange') {
    if (status[1] === CARRIED && canUnloadAfter('Library')) {
      return ['Take B to Library', 'Choose Library, then deliver B when you arrive.']
    }
    const loaded = status[2] === CARRIED || status[3] === CARRIED
    const atBridge = t + (loaded ? 0 : 1) + roadTo(board, node, 'Bridge').cost
    const harbor = roadTo(board, 'Bridge', 'Harbor')
    const green = usableWindow(harbor, atBridge, board.H - 1)
    const canRecover = atBridge + roadTo(board, 'Bridge', 'Shelter').cost < board.H
    if (!green && !canRecover) {
      return ['Time is running short', 'There is too little time to reach another paying address. Finish to see your score.']
    }
    if (!green) {
      return ['Use the alternate drop', loaded ? 'Drive to Bridge, then Shelter for a partial payment.'
        : 'There is still time to pick up a package for a smaller payment at Shelter.']
    }
    if (loaded) {
      return ['Your next crossing', 'Bridge leads to Harbor and Shelter. Check the green departures before you drive.']
    }
    return ['Choose your next job', 'C and D both go to Harbor. Compare the road times before loading either package.']
  }
  if (node === 'Bridge') {
    const accepted = board.parcels.filter((p, i) => status[i] === CARRIED && p.drop === 'Harbor')
    if (accepted.length && canUnloadAfter('Harbor')) {
      return ['Cross on green', 'Drive to Harbor and unload there for the full payment.']
    }
    if (accepted.length && canUnloadAfter('Shelter')) {
      const payment = accepted.reduce((sum,p) => sum + p.partial, 0)
      return ['Use the alternate drop', 'Shelter will pay ' + payment + ' points for your bridge cargo. Drive there to deliver it.']
    }
    return ['Check your cargo', 'There are no more deliveries you can collect on this branch. You can finish here.']
  }
  return finish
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

function deliveryGuide(run, cargo) {
  if (run.state.terminal || !run.guide) return null
  const parcel = cargo.find(p => p.id === run.guide.id)
  const address = parcel?.[run.guide.kind]
  if (!address) return null
  const {roads, travel} = streetNavigator(run.board)
  const journey = travel(run.state.node, run.state.t).get(address)
  let blockedReason
  if (!journey) {
    const connected = new Set([run.state.node])
    for (const stop of connected) {
      for (const edge of roads.get(stop)) connected.add(edge.dst)
    }
    blockedReason = connected.has(address) ? 'No route reaches this address in time to unload.' :
      'The one-way streets from ' + run.state.node + ' do not lead to ' + address + '.'
  }
  return {parcel, address, journey, blockedReason, legs:drivenRoads(run.state.node, journey?.actions || [])}
}

function guidePreview(state, guide) {
  if (!guide) return ''
  const {address, parcel, journey} = guide
  const stops = [state.node]
  let waits = 0
  for (const [kind, to] of journey?.actions || []) {
    if (kind === 'wait') { waits++; continue }
    if (waits) { stops.push('Wait ' + ticks(waits)); waits = 0 }
    stops.push(to)
  }
  const arrived = state.node === address
  const detail = !journey ? guide.blockedReason : arrived
    ? 'Deliver ' + parcel.id + ' here for ' + payout(parcel,address) + ' points.'
    : ticks(journey.end - state.t) + ' to arrive · 1 tick to deliver'
  const path = journey && !arrived ? '<p class="trip-route-stops">' +
    stops.map(esc).join(' <span aria-hidden="true">→</span><span class="sr"> then </span> ') + '</p>' : ''
  const announcement = 'Route to ' + address + '. ' + (path ? stops.join(', then ') + '. ' : '') + detail
  return '<div class="trip-route-preview" id="trip-route" role="region" aria-label="Route preview" data-announcement="' + esc(announcement) + '"><div><b>' +
    icon('road') + ' Route to ' + esc(address) + '</b>' + path + '<small>' + esc(detail) + '</small></div>' +
    btn('close-guide','Close','trip-route-close') + '</div>'
}

function cargoTicket(parcel, selected) {
  function addressButton(kind) {
    const address = parcel[kind], alt = kind === 'recovery'
    const active = selected?.id === parcel.id && selected.kind === kind
    const label = (active ? 'Hide' : 'Show') + ' route to ' + address + ' for parcel ' + parcel.id +
      (alt ? ', alternate drop, ' : ', ') + payout(parcel,address) + ' points'
    return '<button type="button" class="' + (alt ? 'trip-alternate' : 'trip-address') +
      '" data-do="guide" data-parcel="' + esc(parcel.id) + '" data-kind="' + kind +
      '" aria-pressed="' + active + '" aria-label="' + esc(label) + '">' +
      icon(alt ? 'reset' : 'flag') + '<span><small>' + (alt ? 'Alternate drop' : 'Deliver to') +
      '</small><strong>' + esc(address) + '</strong></span><span class="trip-address-pay">' +
      payout(parcel,address) + ' pts</span><span class="trip-route-link">' + (active ? 'Hide route' : 'Route') + ' ' + icon('road') + '</span></button>'
  }
  return '<div class="trip-slot occupied"><span class="trip-parcel-id" aria-label="Parcel ' + esc(parcel.id) +
    '">' + esc(parcel.id) + '</span><div class="trip-addresses">' + addressButton('drop') +
    (parcel.recovery ? addressButton('recovery') : '') + '</div></div>'
}

function instruments(run, cargo, feedback, guide) {
  const {board,state} = run
  const timeLeft = board.H - state.t
  const last = feedback?.action?.[0]
  const gain = feedback?.gain || 0
  function emptyVanMessage() {
    const waiting = board.parcels.filter((p,i) => state.status[i] === WAITING)
    if (!waiting.length) return 'All parcels delivered.'
    if (waiting.some(p => p.origin === state.node)) return 'Pick up a parcel here.'
    const reachable = streetNavigator(board).travel(state.node,state.t)
    return waiting.some(p => reachable.has(p.origin)) ? 'Look for a pickup marked with a box.' : 'No pickups within reach. You can finish here.'
  }
  return '<div class="trip-status-wrap"><span class="shift-sync" hidden role="status">Saving move…</span><div class="instruments trip-hud" aria-label="Shift status">' +
    '<div class="trip-van' + (last === 'pick' || last === 'drop' ? ' cargo-updated' : '') +
    '"><small>' + icon('van') + ' In your van <span>' + cargo.length + '/2 parcels</span></small><div class="trip-slots">' +
    (cargo.length ? cargo.map(p => cargoTicket(p,run.guide)).join('') : '<p class="trip-van-empty">' + emptyVanMessage() + '</p>') + '</div></div>' +
    '<div class="trip-meter time' + (timeLeft <= 5 ? ' low' : '') + '"><small>' + icon('clock') + 'Ticks left</small><strong data-ticks-left="' +
    timeLeft + '">' + timeLeft + ' <em>/ ' + board.H + '</em></strong><span class="trip-time-track" aria-hidden="true"><i style="width:' +
    (100 * timeLeft / board.H) + '%"></i></span></div><div class="trip-meter score"><small>' + icon('trophy') +
    'Score</small><strong data-score="' + score(board,state) + '">' + score(board,state) + ' <em>pts</em></strong>' +
    (gain ? '<span class="trip-gain">+' + gain + '</span>' : '') + '</div></div>' + guidePreview(state,guide) + '</div>'
}

function feedbackText(feedback, board) {
  if (!feedback) return ''
  const [kind, ...ids] = feedback.action
  switch (kind) {
    case 'move': {
      const from = feedback.from.node
      const hasReturnRoad = board.edges.some(e => e.src === feedback.to.node && e.dst === from)
      return 'Arrived from ' + from + (hasReturnRoad ? '' : ' · one-way street')
    }
    case 'pick': return 'Package ' + ids[0] + ' is aboard'
    case 'drop': return 'Delivered ' + ids.join(' + ') + ' · +' + feedback.gain + ' pts'
    case 'wait': return 'Waited one tick at ' + feedback.to.node
    default: return ''
  }
}

function arrivalNotes(board, state, target, arrival, nextActions) {
  const notes = []
  const delivery = nextActions.find(a => a[0] === 'drop')
  if (delivery) {
    const ids = delivery.slice(1)
    notes.push('Then deliver ' + ids.join(' + ') + ' for ' + deliveryGain(board, target, ids) + ' pts')
  }
  const pickups = nextActions.filter(a => a[0] === 'pick').map(a => a[1])
  if (pickups.length) {
    notes.push('Optional pickup · ' + pickups.join(' or ') + (pickups.length === 1 ? ' for ' + parcelById(board, pickups[0]).drop : ''))
  } else if (!delivery && board.parcels.some((p, i) => p.origin === target && state.status[i] === WAITING)) {
    notes.push('Pickup available with a free slot')
  }
  if (notes.length) return notes

  const signal = board.edges.find(e => e.src === target && e.windows.length)
  if (!signal) return []
  const window = usableWindow(signal, arrival, board.H)
  if (!window) return ['No more trips to ' + signal.dst]
  if (window[0] > arrival) return [signal.dst + ' opens at tick ' + window[0]]
  return [signal.dst + ' open through tick ' + Math.min(board.H - signal.cost, window[1] - 1)]
}

function waitNotes(actions, nextActions) {
  const destinations = list => list.filter(a => a[0] === 'move').map(a => a[1])
  const now = destinations(actions)
  const next = destinations(nextActions)
  const opening = next.filter(name => !now.includes(name)).map(name => name + ' opens')
  const closing = now.filter(name => !next.includes(name)).map(name => name + ' becomes unavailable')
  return opening.concat(closing)
}

function destinationButton(board, state, action, index, busy, actions, guide) {
  const stay = action[0] === 'wait'
  const node = stay ? state.node : action[1]
  const cost = stay ? 1 : roadTo(board, state.node, node).cost
  const arrival = state.t + cost
  let notes = [stay ? 'Ends the shift' : 'Arriving ends your shift']
  if (arrival < board.H) {
    const nextActions = legalActions(board, {...state, node, t:arrival})
    notes = stay ? waitNotes(actions, nextActions) : arrivalNotes(board, state, node, arrival, nextActions)
  }

  const nextLeg = guide?.journey?.actions[0]
  if (nextLeg && nextLeg[0] === action[0] && nextLeg[1] === action[1]) {
    notes.unshift(stay ? 'Wait for green' : 'On your route to ' + guide.address)
  }
  const note = notes.length ? '<small class="trip-place-note">' + esc(notes.join(' · ')) + '</small>' : ''
  return '<button type="button" class="trip-action trip-place is-' + action[0] + (stay ? ' trip-hold' : '') + '" data-action="' + index + '"' + (busy ? ' disabled' : '') + '>' +
    '<span class="trip-place-name">' + icon(stay ? 'pause' : 'pin') + '<b>' + (stay ? 'Stay here' : 'Drive to ' + esc(node)) + '</b></span>' +
    '<span class="trip-place-time"><b>' + ticks(cost) + '</b>' +
    (stay ? '' : '<span>Arrive at tick ' + arrival + '</span>') + '</span>' + note +
    (stay ? '' : '<span class="trip-place-arrow">' + icon('arrow') + '</span>') + '</button>'
}

function command(board, state, action, index, busy) {
  const [kind, ...ids] = action
  let name, detail, cost, symbol
  if (kind === 'pick') {
    const p = parcelById(board, ids[0])
    name = 'Pick up ' + p.id
    detail = 'To ' + p.drop + ' · ' + p.value + ' pts'
    if (p.recovery) detail += ' / Alternate drop at ' + p.recovery + ' · ' + p.partial + ' pts'
    cost = '1 tick'
    symbol = 'box'
  } else if (kind === 'drop') {
    name = 'Deliver ' + ids.join(' + ')
    detail = '+' + deliveryGain(board, state.node, ids) + ' pts' +
      (ids.some(id => parcelById(board, id).recovery === state.node) ? ' · alternate drop' : '')
    cost = '1 tick'
    symbol = 'flag'
  } else {
    name = 'Finish shift'
    symbol = 'flag'
  }
  if (cost && state.t + 1 === board.H) detail += ' · shift ends'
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
      why = next ? 'opens at tick ' + next[0] : 'last green has passed'
    }
    return '<p class="trip-closed">' + icon('road') + '<span>' + esc(e.dst) + ' · ' + esc(why) + '</span></p>'
  }).join('')
}

function controls(run, actions, cargo, options, guide) {
  const {board, state, mode} = run
  const indexed = actions.map((action, index) => ({action, index}))
  const ofKind = kind => indexed.filter(({action}) => action[0] === kind)
  const buttons = rows => rows.map(({action, index}) => command(board, state, action, index, options.busy)).join('')
  const drives = ofKind('move')
  const drops = ofKind('drop')
  const picks = ofKind('pick')
  const wait = ofKind('wait')[0]
  const blockedPickup = cargo.length === 2 && board.parcels.some((p, i) => p.origin === state.node && state.status[i] === WAITING)
  const feedback = feedbackText(options.feedback, board)
  const blocked = unavailableRoads(board, state, actions)
  const instruction = mode === 'tutorial' ? lesson(board, state, actions) : null
  const canPlayDaily = mode === 'tutorial' && score(board, state) > 0
  const lastStop = !drives.length && !drops.length && !picks.length && !board.edges.some(e =>
    e.src === state.node && e.windows.length && usableWindow(e, state.t, board.H))
  return '<section class="trip-controls" aria-label="Your turn"><header class="trip-stop"><span class="trip-stop-pin">' + icon('van') + '</span><div><span class="trip-kicker">You are at</span><h2>' + esc(state.node) +
    '</h2></div><span class="trip-now">Tick <b>' + state.t + '</b></span></header>' +
    (instruction ? '<aside class="trip-lesson">' + icon('book') + '<div><strong>' + esc(instruction[0]) + '</strong><p>' + esc(instruction[1]) + '</p></div></aside>' : '') +
    '<div class="command-list trip-commands">' +
    (drops.length || picks.length || blockedPickup ? '<div class="trip-command-group trip-local">' +
      (drops.length ? '<div class="trip-service trip-deliveries"><h3>Deliver here</h3>' + buttons(drops) + '</div>' : '') +
      (picks.length || blockedPickup ? '<div class="trip-service trip-pickups"><h3>Pickups here</h3>' + buttons(picks) +
      (blockedPickup ? '<p class="trip-closed">' + icon('box') + 'Your van is full.</p>' : '') + '</div>' : '') + '</div>' : '') +
    '<div class="trip-destinations" role="group" aria-labelledby="destination-title"><h3 id="destination-title">Where next?</h3><div class="trip-places">' +
    drives.map(({action, index}) => destinationButton(board, state, action, index, options.busy, actions, guide)).join('') + '</div>' +
    blocked + (lastStop && !instruction ? '<p class="trip-closed">Last stop. Finish to keep your score.</p>' : '') +
    (wait ? destinationButton(board, state, wait.action, wait.index, options.busy, actions, guide) : '') + '</div></div>' +
    '<div class="trip-minor' + (lastStop ? ' is-last-stop' : '') + '">' + buttons(ofKind('finish')) +
    (feedback ? '<span class="trip-feedback">' + icon('check') + esc(feedback) + '</span>' : '') +
    (canPlayDaily ? link('#daily', 'Open daily dispatch', 'trip-graduate', 'arrow') : '') + '</div>' +
    (options.confirm ? '<div class="trip-confirm" role="group" aria-label="Confirm finish"><p>Finish with <b>' + score(board, state) + ' points</b>?</p>' +
      btn('confirm-finish', 'Finish now', 'button primary') + btn('cancel-finish', 'Keep driving', 'button outline') + '</div>' : '') +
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

function mapPanel(run, actions, options, traveled, guide) {
  const {board, state, day} = run
  const zoomLabel = options.zoom ? 'Fit map' : 'Enlarge map'
  return '<section class="trip-board" aria-label="City map"><div class="trip-board-head"><h2>' + icon('road') + 'City map</h2>' +
    '<span class="trip-stop-count">' + board.nodes.length + ' stops</span><button type="button" class="trip-zoom" data-do="zoom" aria-label="' + zoomLabel + '" title="' + zoomLabel + '" aria-pressed="' + !!options.zoom + '">' +
    icon(options.zoom ? 'minus' : 'plus') + '</button></div><div class="map-wrap' + (options.zoom ? ' enlarged' : '') + '">' +
    streetMap(board, state, actions, options.busy, options.feedback, traveled, day || 'tutorial', guide) + '</div>' +
    '<div class="trip-map-foot"><div class="trip-key">' +
    (state.terminal ? '' : '<span><i class="key-open"></i>Drive here</span>') +
    '<span class="key-drop">' + icon('flag') + 'Drop-off</span>' +
    (traveled.length ? '<span><i class="key-driven" aria-hidden="true"></i>Already driven</span>' : '') + '</div>' +
    '<details class="trip-map-guide" id="map-guide"><summary>Map key</summary><div class="trip-key-list">' +
    '<span>' + icon('road') + 'Road numbers show travel time in ticks.</span>' +
    '<span>' + icon('arrow') + 'Arrows show which way you can drive.</span>' +
    (guide?.legs.length ? '<span>' + icon('road') + 'Blue dashes mark your route to ' + esc(guide.address) + '.</span>' : '') +
    '<span>' + icon('box') + 'Pick up a parcel</span>' +
    (board.parcels.some(p => p.recovery) ? '<span>' + icon('reset') + 'Alternate drop for fewer points</span>' : '') +
    '</div></details></div>' + (state.terminal ? '' : signals(board, state)) + '</section>'
}

function receipt(run, points) {
  const {board, state, day, mode} = run
  const delivered = board.parcels.filter((_, i) => state.status[i] === DELIVERED || state.status[i] === RECOVERED)
  const note = {
    ranked:'Your official score is recorded in the daily standings.',
    tutorial:points ? 'Training complete. You can take on today’s city or replay this route.' :
      'You earn points by unloading at an address on the parcel. Try taking parcel A to Exchange.',
    bonus:'This score counts for this remix run only.',
    author: points ? 'Publish the remix with this route as your demonstration.' : 'Complete a delivery to publish your remix.',
    practice:'Your official standing stays the same.'
  }[mode]
  let buttons
  if (mode === 'ranked') buttons = link('#practice/' + day, 'Try another route', 'button primary', 'reset') + link('#standings/' + day, 'Standings', 'button outline', 'trophy')
  else if (mode === 'author') buttons = (points ? btn('publish', 'Publish remix', 'button primary', 'check') : '') + btn('restart', 'Drive again', 'button outline', 'reset')
  else if (mode === 'tutorial') {
    const replay = btn('restart', 'Replay tutorial', points ? 'button outline' : 'button primary', 'reset')
    const daily = link('#daily', 'Daily dispatch', points ? 'button primary' : 'button outline', 'arrow')
    buttons = points ? daily + replay : replay + daily
  } else buttons = btn('restart', 'Try another route', 'button primary', 'reset') + link('#archive', 'Archive', 'button outline', 'archive')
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
  const guide = deliveryGuide(run,cargo)
  const log = run.log.length ? '<details class="trip-document" id="route-log"><summary>' + icon('road') + 'Recent moves</summary><ol class="trip-log" start="' + ((run.sequence ?? run.log.length) - Math.min(8, run.log.length) + 1) + '">' +
    run.log.slice(-8).map(entry => '<li>' + esc(entry) + '</li>').join('') + '</ol></details>' : ''
  const documents = '<div class="trip-documents">' + manifest(board, state) + roadDetails(board, traveled) + log + '</div>'
  return '<div class="page shift-page trip"><header class="trip-title"><h1>' + esc(modes[mode]) + '</h1><div>' +
    (day ? '<span class="trip-date"><time datetime="' + esc(day) + '">' + esc(dateLabel(day, true)) + '</time>' +
      (run.difficulty ? ' · ' + esc(difficultyName(run.difficulty)) : '') + '</span>' : '') +
    (mode === 'ranked' ? '<span class="trip-ranked">Official attempt</span>' : mode === 'tutorial' ? '<span class="trip-practice">Practice shift</span>' : '') + '</div></header>' +
    (mode === 'bonus' || mode === 'author' ? '<div class="edit-note">' + icon('layers') + '<div>' + esc(run.editLabel) + (mode === 'bonus' ? '<small>By ' + esc(run.author) + ' · Remix ID <code>' + esc(run.editId) + '</code></small>' : '') + '</div></div>' : '') +
    (options.notice ? '<div class="notice" role="alert">' + esc(options.notice) + '</div>' : '') +
    (state.terminal ? receipt(run, score(board, state)) + '<details class="trip-review" id="route-review"><summary>' + icon('road') + 'Review your final map</summary>' + mapPanel(run, actions, options, traveled, guide) + '</details>' + documents :
      '<div class="trip-playfield"><div class="trip-driver">' + instruments(run, cargo, options.feedback, guide) + controls(run, actions, cargo, options, guide) +
      '</div><div class="trip-map-column">' + mapPanel(run, actions, options, traveled, guide) + documents + '</div></div>') + '</div>'
}
