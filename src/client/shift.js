import {CARRIED, DELIVERED, RECOVERED, WAITING, legalActions, score} from '../game/rules.js'
import {btn, dateLabel, difficultyName, esc, icon, link} from './view.js'
import {streetMap, roadDetails} from './map.js'
import {firstGreen, streetNavigator} from '../game/streets.js'
import {nextClosedCrossing, resolveTurn, settleTurn} from '../game/player-turn.js'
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

export function turnChoices(board, state) {
  const choices = legalActions(board,state)
  if (state.terminal) return choices
  const wait = choices.findIndex(a => a[0] === 'wait')
  if (nextClosedCrossing(board,state)) choices[wait] = ['wait-green']
  else choices.splice(wait,1)
  return choices
}

function lesson(board, state, actions) {
  const {node, status} = state
  const has = (kind, id) => actions.some(a => a[0] === kind && a[1] === id)
  if (node === 'Depot') return ['Take A to Exchange', 'Drive to Market first. When you reach Exchange, your van delivers A automatically for 100 points.']
  if (node === 'Market') {
    return has('pick','B')
      ? ['One free slot', 'Pick up B if you want to visit Library, or leave room for the parcels at Exchange.']
      : ['Next stop is Exchange', 'Drive there to deliver A and collect 100 points.']
  }
  if (node === 'Exchange') {
    if (status[1] === CARRIED && has('move','Library')) {
      const loadedForHarbor = status[2] === CARRIED || status[3] === CARRIED
      return ['Choose your branch', loadedForHarbor ? 'Library pays for B. Bridge puts your Harbor parcel on the road to its address.' :
        'Library pays for B. To earn on the Bridge route, pick up a Harbor parcel here first.']
    }
    if (status[2] === CARRIED || status[3] === CARRIED) return ['Head for the crossing', 'Drive to Bridge to see whether you can reach Harbor or take the smaller payment at Shelter.']
    if (has('pick','C') || has('pick','D')) return ['Choose your next cargo', 'C and D both pay at Harbor. You choose how much to load before driving to Bridge.']
  }
  if (node === 'Bridge') {
    if (has('move','Harbor')) return ['Choose a final stop', 'Compare the payments on the roads below. The van delivers and your shift ends when you arrive.']
    if (has('move','Shelter')) return ['Shelter is the last stop', 'Your van hands over any parcel Shelter accepts, then ends the shift.']
  }
  return null
}

export function describe(board, state, action) {
  const [type, ...items] = action
  switch (type) {
    case 'move': return ['Drove to ' + items[0], ticks(roadTo(board, state.node, items[0]).cost), 'pin']
    case 'pick': return ['Loaded ' + items[0] + ' for ' + parcelById(board, items[0]).drop, '1 tick', 'box']
    case 'drop': return ['Delivered ' + items.join(' + ') + ' at ' + state.node, '+' + deliveryGain(board, state.node, items) + ' pts · 1 tick', 'check']
    case 'wait-green': {
      const crossing = nextClosedCrossing(board,state)
      return ['Waited for green at ' + state.node, ticks(crossing.opens - state.t), 'signal']
    }
    case 'wait': return ['Stayed at ' + state.node, '1 tick', 'pause']
    case 'finish': return ['Finish shift', 'Keep score', 'flag']
  }
}

// Trace this parcel, including the time spent handing over other parcels on the way.
function parcelJourney(board, start, parcel, address, roads) {
  const index = board.parcels.indexOf(parcel)
  if (start.node === address) return {end:start.t, paidAt:start.t+1, actions:[], automatic:false}
  const pending = [{state:start, actions:[]}]
  const key = s => JSON.stringify([s.node,s.status])
  const earliest = new Map([[key(start),start.t]])
  let best
  while (pending.length) {
    pending.sort((a,b) => b.state.t - a.state.t)
    const {state, actions} = pending.pop()
    if (state.t !== earliest.get(key(state)) || (best && state.t >= best.paidAt)) continue
    for (const edge of roads.get(state.node)) {
      const depart = firstGreen(edge,state.t)
      const arrive = depart + edge.cost
      if (arrive >= board.H || (best && arrive >= best.paidAt)) continue
      let ready = state
      const steps = []
      while (!ready.terminal && ready.t < depart && nextClosedCrossing(board,ready)) {
        const wait = resolveTurn(board,ready,['wait-green'])
        ready = wait.state
        steps.push(...wait.actions)
      }
      if (ready.terminal || ready.t !== depart) continue
      const turn = resolveTurn(board,ready,['move',edge.dst])
      const next = turn.state
      const route = [...actions,...steps,...turn.actions]
      if (next.node === address) {
        const automatic = next.status[index] === (address === parcel.drop ? DELIVERED : RECOVERED)
        if (!automatic && (next.terminal || next.status[index] !== CARRIED)) continue
        const paidAt = next.t + (automatic ? 0 : 1)
        if (!best || paidAt < best.paidAt) best = {end:arrive, paidAt, actions:route, automatic}
      } else if (!next.terminal && next.status[index] === CARRIED && next.t < (earliest.get(key(next)) ?? Infinity)) {
        earliest.set(key(next),next.t)
        pending.push({state:next, actions:route})
      }
    }
  }
  return best
}

function deliveryGuide(run, cargo) {
  if (run.state.terminal || !run.guide) return null
  const parcel = cargo.find(p => p.id === run.guide.id)
  const address = parcel?.[run.guide.kind]
  if (!address) return null
  const {roads} = streetNavigator(run.board)
  const journey = parcelJourney(run.board,run.state,parcel,address,roads)
  let blockedReason
  if (!journey) {
    const connected = new Set([run.state.node])
    for (const stop of connected) for (const edge of roads.get(stop)) connected.add(edge.dst)
    blockedReason = connected.has(address) ? 'No route can deliver this parcel here before the shift ends.' :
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
    if (kind !== 'move') continue
    if (waits) { stops.push('Wait ' + ticks(waits)); waits = 0 }
    stops.push(to)
  }
  const arrived = state.node === address
  const detail = !journey ? guide.blockedReason : arrived
    ? 'You can accept ' + payout(parcel,address) + ' points here for ' + parcel.id + '.'
    : ticks(journey.end - state.t) + ' to arrive · ' + (journey.automatic ? 'auto-delivery' : 'optional handoff') + ' at tick ' + journey.paidAt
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
      icon(alt ? 'reset' : 'flag') + '<span><small>' + (alt ? 'Alternate drop' : 'Auto-deliver at') +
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
    '<div class="trip-van' + (last === 'pick' || gain > 0 ? ' cargo-updated' : '') +
    '"><small>' + icon('van') + ' In your van <span>' + cargo.length + '/2 parcels</span></small><div class="trip-slots">' +
    (cargo.length ? cargo.map(p => cargoTicket(p,run.guide)).join('') : '<p class="trip-van-empty">' + emptyVanMessage() + '</p>') + '</div></div>' +
    '<div class="trip-meter time' + (timeLeft <= 5 ? ' low' : '') + '"><small>' + icon('clock') + 'Ticks left</small><strong data-ticks-left="' +
    timeLeft + '">' + timeLeft + ' <em>/ ' + board.H + '</em></strong><span class="trip-time-track" aria-hidden="true"><i style="width:' +
    (100 * timeLeft / board.H) + '%"></i></span></div><div class="trip-meter score"><small>' + icon('trophy') +
    'Score</small><strong data-score="' + score(board,state) + '">' + score(board,state) + ' <em>pts</em></strong>' +
    (gain ? '<span class="trip-gain">+' + gain + '</span>' : '') + '</div></div>' + guidePreview(state,guide) + '</div>'
}

function lastHandoff(run, feedback) {
  if (feedback?.actions) return feedback.actions.filter(a => a[0] === 'drop').flatMap(a => a.slice(1))
  let last = run.actions.length - 1
  if (run.actions[last]?.[0] === 'finish') {
    if (run.actions[last - 1]?.[0] !== 'drop') return []
    // An explicit finish and an automatic finish share one log entry. The
    // finish itself changes only the terminal flag, so restore the paid state
    // to check whether this payment forced the shift to end.
    const afterPayment = settleTurn(run.board,{...run.state,terminal:false})
    if (afterPayment.actions[0]?.[0] !== 'finish') return []
    last--
  }
  return run.actions[last]?.[0] === 'drop' ? run.actions[last].slice(1) : []
}

function lastPayment(run, feedback) {
  const ids = lastHandoff(run,feedback)
  if (!ids.length) return ''
  return 'Delivered ' + ids.join(' + ') + ' at ' + run.state.node + ' · +' + deliveryGain(run.board,run.state.node,ids) + ' pts'
}

function feedbackText(feedback, run, paid) {
  if (paid || !feedback) return paid
  const [kind, id] = feedback.action
  if (kind === 'pick') return 'Picked up ' + id + ' for ' + parcelById(run.board,id).drop
  if (kind === 'wait' || kind === 'wait-green') return 'Waited ' + ticks(feedback.to.t-feedback.from.t) + ' at ' + feedback.to.node
  return ''
}

function arrivalNotes(board, turn) {
  const {state, actions} = turn
  const notes = []
  const handed = actions.filter(a => a[0] === 'drop').flatMap(a => a.slice(1))
  if (handed.length) notes.push('Auto-deliver ' + handed.join(' + ') + ' · +' + deliveryGain(board,state.node,handed) + ' pts')
  if (state.terminal) {
    const lastStop = !board.edges.some(e => e.src === state.node)
    const ending = lastStop ? 'Last stop · shift ends' : state.t === board.H ? 'Time runs out' : 'Shift ends'
    notes.push(ending + (handed.length ? '' : ' · no delivery'))
    return notes
  }
  const next = legalActions(board,state)
  const offer = next.find(a => a[0] === 'drop')
  if (offer) notes.push('Optional handoff · ' + deliveryGain(board,state.node,offer.slice(1)) + ' pts')
  const pickups = next.filter(a => a[0] === 'pick').map(a => a[1])
  if (pickups.length) notes.push('Optional pickup · ' + pickups.join(' or ') + (pickups.length === 1 ? ' for ' + parcelById(board,pickups[0]).drop : ''))
  if (notes.length) return notes

  const signal = board.edges.find(e => e.src === state.node && e.windows.length)
  if (!signal) return notes
  const window = usableWindow(signal,state.t,board.H)
  if (!window) return ['No more trips to ' + signal.dst]
  if (window[0] > state.t) return [signal.dst + ' opens at tick ' + window[0]]
  return [signal.dst + ' open through tick ' + Math.min(board.H - signal.cost, window[1] - 1)]
}

function destinationButton(board, state, action, index, busy, guide) {
  const stay = action[0] === 'wait-green'
  const node = stay ? state.node : action[1]
  const turn = resolveTurn(board,state,action)
  const total = turn.state.t - state.t
  const travel = stay ? total : roadTo(board,state.node,node).cost
  let notes
  if (stay) {
    const {edge, opens} = nextClosedCrossing(board,state)
    notes = ['Road to ' + edge.dst + ' opens at tick ' + opens]
  } else {
    notes = arrivalNotes(board,turn)
  }
  const nextLeg = guide?.journey?.actions[0]
  if (!stay && nextLeg && nextLeg[0] === 'move' && nextLeg[1] === node) notes.unshift('On your route to ' + guide.address)
  const terminalStyle = turn.state.terminal && turn.actions.every(a => a[0] !== 'drop') ? ' is-empty-ending' : ''
  const note = notes.length ? '<small class="trip-place-note">' + notes.map(esc).join('<br>') + '</small>' : ''
  return '<button type="button" class="trip-action trip-place is-' + (stay ? 'wait trip-hold' : action[0]) + terminalStyle + '" data-action="' + index + '"' + (busy ? ' disabled' : '') + '>' +
    '<span class="trip-place-name">' + icon(stay ? 'signal' : 'pin') + '<b>' + (stay ? 'Wait for green' : 'Drive to ' + esc(node)) + '</b></span>' +
    '<span class="trip-place-time"><b>' + ticks(total) + '</b>' +
    (total > travel ? '<span>' + travel + ' drive + ' + (total-travel) + ' unload</span>' : '') + '</span>' + note +
    (stay ? '' : '<span class="trip-place-arrow">' + icon('arrow') + '</span>') + '</button>'
}

function command(board, state, action, index, busy, compact = false) {
  const [kind, ...ids] = action
  let name, detail, cost, symbol
  if (kind === 'pick') {
    const p = parcelById(board, ids[0])
    name = 'Pick up ' + p.id
    detail = compact ? '' : pickupTerms(p)
    cost = '1 tick'
    symbol = 'box'
  } else if (kind === 'drop') {
    name = 'Hand over ' + ids.join(' + ')
    detail = 'Take ' + deliveryGain(board, state.node, ids) + ' pts here'
    cost = '1 tick'
    symbol = 'flag'
  } else {
    name = 'Finish early'
    symbol = 'flag'
  }
  if (cost && resolveTurn(board,state,action).state.terminal) detail = detail ? detail + ' · shift ends' : 'Shift ends'
  return '<button type="button" class="trip-action is-' + kind + '" data-action="' + index + '"' + (busy ? ' disabled' : '') + '>' +
    '<span class="trip-action-icon">' + icon(symbol) + '</span><span class="trip-action-label"><b>' + esc(name) + '</b>' +
    (detail ? '<small>' + esc(detail) + '</small>' : '') + '</span>' + (cost ? '<span class="trip-cost">' + esc(cost) + '</span>' : '') + '</button>'
}

function pickupTerms(p) {
  return p.drop + ' pays ' + p.value + ' pts' + (p.recovery ? ' · ' + p.recovery + ' pays ' + p.partial : '')
}

function pickupOffers(board, state, rows, busy) {
  const groups = new Map()
  for (const row of rows) {
    const p = parcelById(board,row.action[1])
    const key = JSON.stringify([p.drop,p.value,p.recovery,p.partial])
    if (!groups.has(key)) groups.set(key,[])
    groups.get(key).push(row)
  }
  return [...groups.values()].map(group => {
    const shared = group.length > 1
    const buttons = group.map(({action,index}) => command(board,state,action,index,busy,shared)).join('')
    if (!shared) return buttons
    const terms = pickupTerms(parcelById(board,group[0].action[1]))
    return '<div class="trip-matching-offer" role="group" aria-label="' + esc(terms) + '"><strong>' +
      esc(terms) + '</strong><div>' + buttons + '</div></div>'
  }).join('')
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
  const wait = ofKind('wait-green')[0]
  const blockedPickup = cargo.length === 2 && board.parcels.some((p, i) => p.origin === state.node && state.status[i] === WAITING)
  const paid = lastPayment(run,options.feedback)
  const feedback = feedbackText(options.feedback,run,paid)
  const blocked = unavailableRoads(board, state, actions)
  const instruction = mode === 'tutorial' ? lesson(board, state, actions) : null
  const canPlayDaily = mode === 'tutorial' && score(board, state) > 0
  return '<section class="trip-controls" aria-label="Your turn"><header class="trip-stop"><span class="trip-stop-pin">' + icon('van') + '</span><div><span class="trip-kicker">You are at</span><h2>' + esc(state.node) +
    '</h2></div><span class="trip-now">Tick <b>' + state.t + '</b></span></header>' +
    (feedback ? '<div class="trip-notification' + (paid ? ' is-paid' : '') + '">' + icon(paid ? 'flag' : 'check') + '<strong>' + esc(feedback) + '</strong></div>' : '') +
    (instruction ? '<aside class="trip-lesson">' + icon('book') + '<div><strong>' + esc(instruction[0]) + '</strong><p>' + esc(instruction[1]) + '</p></div></aside>' : '') +
    '<div class="command-list trip-commands">' +
    (drops.length || picks.length || blockedPickup ? '<div class="trip-command-group trip-local">' +
      (drops.length ? '<div class="trip-service trip-deliveries"><h3>Take the smaller payment here?</h3><p>Drive on to keep the parcel aboard.</p>' + buttons(drops) + '</div>' : '') +
      (picks.length || blockedPickup ? '<div class="trip-service trip-pickups"><h3>Optional pickups</h3>' + pickupOffers(board,state,picks,options.busy) +
      (blockedPickup ? '<p class="trip-closed">' + icon('box') + 'Your van is full.</p>' : '') + '</div>' : '') + '</div>' : '') +
    '<div class="trip-destinations" role="group" aria-labelledby="destination-title"><h3 id="destination-title">Where next?</h3><div class="trip-places">' +
    drives.map(({action, index}) => destinationButton(board, state, action, index, options.busy, guide)).join('') + '</div>' +
    blocked +
    (wait ? destinationButton(board, state, wait.action, wait.index, options.busy, guide) : '') + '</div></div>' +
    '<div class="trip-minor">' + buttons(ofKind('finish')) +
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
  return board.edges.filter(e => e.src === state.node && e.windows.length).map(e => {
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

function finishReason(run) {
  const {board,state} = run
  if (state.t >= board.H) return 'Your time ran out at ' + state.node + '.'
  if (!board.edges.some(e => e.src === state.node)) return state.node + ' is the end of the road.'
  if (state.status.every(s => s === DELIVERED || s === RECOVERED)) return 'Every parcel has been delivered.'
  if (settleTurn(board,{...state,terminal:false}).state.terminal) return 'No more deliveries can be reached from ' + state.node + ' in the time left.'
  return 'You ended your shift at ' + state.node + '.'
}

export function finishBanner(run, phase, feedback) {
  const {board,state} = run
  const driving = phase === 'driving'
  const handed = driving ? [] : lastHandoff(run,feedback)
  const paid = handed.length > 0
  const title = driving ? 'Driving to ' + state.node : paid ? 'Delivered to ' + state.node + '!' : 'Shift complete'
  const detail = driving ? (feedback?.from ? 'From ' + feedback.from.node : '') : paid ?
    '+' + deliveryGain(board,state.node,handed) + ' pts for ' + (handed.length === 1 ? 'parcel ' : 'parcels ') + handed.join(' and ') : finishReason(run)
  return '<section class="trip-finish-banner' + (paid ? ' is-paid' : '') + '" data-phase="' + phase +
    '" aria-labelledby="finish-heading" tabindex="-1"><div class="trip-finish-message"><span class="trip-finish-mark">' +
    icon(driving ? 'van' : paid ? 'check' : 'flag') + '</span><div><h2 id="finish-heading">' + esc(title) +
    '</h2>' + (detail ? '<p>' + esc(detail) + '</p>' : '') + '</div></div>' +
    (driving ? '' : '<div class="trip-finish-total"><span>Shift total</span><strong>' + score(board,state) +
      ' <small>pts</small></strong></div>' + btn('view-results','View results','button primary','arrow')) + '</section>'
}

function finishStage(run, options, traveled) {
  const {board,state,day} = run
  // The banner describes the trip while the van is moving. This same
  // read-only map stays mounted when the arrival message replaces it.
  return '<div class="trip-finish-stage"><div class="trip-board" aria-hidden="true">' +
    streetMap(board,state,[],true,options.finishPhase === 'driving' ? options.feedback : null,traveled,day || 'tutorial') + '</div>' +
    finishBanner(run,options.finishPhase,options.feedback) + '</div>'
}

function receipt(run, points, feedback) {
  const {board, state, day, mode} = run
  const delivered = board.parcels.filter((_, i) => state.status[i] === DELIVERED || state.status[i] === RECOVERED)
  const onboard = board.parcels.filter((_, i) => state.status[i] === CARRIED)
  const reason = finishReason(run)
  const payment = lastPayment(run,feedback)
  const note = {
    ranked:'Your official score is recorded in the daily standings.',
    tutorial:points ? 'Training complete. You can take on today’s city or replay this route.' :
      'Drive A to Exchange to earn your first 100 points.',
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
    '<p class="trip-result-reason">' + esc(reason) + '</p>' +
    (payment ? '<p class="trip-result-paid">' + icon('flag') + esc(payment) + '</p>' : '') +
    '<p>' + note + '</p><div class="receipt-links">' + buttons + '</div></div><div class="trip-stub"><h3>Delivery receipt</h3><div class="trip-stub-meta"><span>' + esc(state.node) + '</span><span>Tick ' + state.t + ' / ' + board.H + '</span></div>' +
    (delivered.length ? '<ul>' + delivered.map(p => {
      const recovered = state.status[board.parcels.indexOf(p)] === RECOVERED
      return '<li><b>' + esc(p.id) + '</b><span>' + esc(recovered ? p.recovery : p.drop) + (recovered ? ' · recovery' : '') + '</span><strong>+' + (recovered ? p.partial : p.value) + '</strong></li>'
    }).join('') + '</ul>' : '<p>No packages delivered.</p>') +
    (onboard.length ? '<p class="trip-unpaid">Still aboard · ' + onboard.map(p => esc(p.id) + ' for ' + esc(p.drop)).join(', ') + ' · 0 pts</p>' : '') +
    '<div class="trip-stub-total"><span>' + delivered.length + ' of ' + board.parcels.length + ' delivered</span><b>' + points + ' pts</b></div></div></section>'
}

export function shiftView(run, options = {}) {
  const {board, state, mode, day} = run
  const actions = turnChoices(board,state)
  const traveled = drivenRoads(board.start, run.actions)
  const cargo = board.parcels.filter((_, i) => state.status[i] === CARRIED)
  const guide = deliveryGuide(run,cargo)
  const log = run.log.length ? '<details class="trip-document" id="route-log"><summary>' + icon('road') + 'Recent moves</summary><ol class="trip-log" start="' + (run.log.length - Math.min(8, run.log.length) + 1) + '">' +
    run.log.slice(-8).map(entry => '<li>' + esc(entry) + '</li>').join('') + '</ol></details>' : ''
  const documents = '<div class="trip-documents">' + manifest(board, state) + roadDetails(board, traveled) + log + '</div>'
  const showArrival = state.terminal && (options.finishPhase === 'driving' || options.finishPhase === 'arrived')
  return '<div class="page shift-page trip"><header class="trip-title"><h1>' + esc(modes[mode]) + '</h1><div>' +
    (day ? '<span class="trip-date"><time datetime="' + esc(day) + '">' + esc(dateLabel(day, true)) + '</time>' +
      (run.difficulty ? ' · ' + esc(difficultyName(run.difficulty)) : '') + '</span>' : '') +
    (mode === 'ranked' ? '<span class="trip-ranked">Official attempt</span>' : mode === 'tutorial' ? '<span class="trip-practice">Practice shift</span>' : '') + '</div></header>' +
    (mode === 'bonus' || mode === 'author' ? '<div class="edit-note">' + icon('layers') + '<div>' + esc(run.editLabel) + (mode === 'bonus' ? '<small>By ' + esc(run.author) + ' · Remix ID <code>' + esc(run.editId) + '</code></small>' : '') + '</div></div>' : '') +
    (options.notice ? '<div class="notice" role="alert">' + esc(options.notice) + '</div>' : '') +
    (showArrival ? finishStage(run,options,traveled) : state.terminal ? receipt(run, score(board, state), options.feedback) + '<details class="trip-review" id="route-review"><summary>' + icon('road') + 'Review your final map</summary>' + mapPanel(run, actions, {...options,feedback:null}, traveled, guide) + '</details>' + documents :
      '<div class="trip-playfield"><div class="trip-driver">' + instruments(run, cargo, options.feedback, guide) + controls(run, actions, cargo, options, guide) +
      '</div><div class="trip-map-column">' + mapPanel(run, actions, options, traveled, guide) + documents + '</div></div>') + '</div>'
}
