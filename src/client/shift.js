import {CARRIED, DELIVERED, RECOVERED, WAITING, legalActions, score, fuelLeft as tankLeft, fuelOffer} from '../game/rules.js'
import {btn, dateLabel, difficultyName, esc, gallons, icon, link, money} from './view.js'
import {streetMap, roadDetails, roadBlock} from './map.js'
import {cargoBays} from './cargo-bays.js'
import {streetNavigator} from '../game/streets.js'
import {cargoConsequences, parcelJourney, pickupOutlook} from './parcel-journey.js'
import {nextClosedCrossing, resolveTurn, settleTurn} from '../game/player-turn.js'
import './cockpit.css'

const modes = {fuel:'Fuel & deliveries', ranked:'Ranked shift', tutorial:'Your first delivery', practice:'Practice shift', bonus:'Bonus remix', author:'Remix workshop'}
const statuses = ['At pickup', 'In the van', 'Delivered', 'Delivered at alternate address']
const roadTo = (board, src, dst) => board.edges.find(e => e.src === src && e.dst === dst)
const parcelById = (board, id) => board.parcels.find(p => p.id === id)
const payout = (parcel, node) => parcel.drop === node ? parcel.value : parcel.partial
const deliveryGain = (board, node, ids) => ids.reduce((sum, id) => sum + payout(parcelById(board, id), node), 0)
const linkedStop = node => ' data-linked-stop="' + esc(node) + '"'

function locateStop(address, id, label = address, detail = '') {
  const buttonId = 'locate-' + esc(id)
  const description = detail ? ' aria-describedby="' + buttonId + '-detail"' : ''
  const copy = detail ? '<span class="trip-pin-copy"><span>' + esc(label) + '</span>' +
    '<small id="' + buttonId + '-detail">' + esc(detail) + '</small></span>' : '<span>' + esc(label) + '</span>'
  return '<button type="button" class="trip-locate" data-do="locate-stop" id="' + buttonId + '"' + description +
    linkedStop(address) + ' aria-label="' + esc('Show ' + address + ' on map') + '">' + icon('pin') + copy + '</button>'
}

export function turnChoices(board, state) {
  const choices = legalActions(board,state)
  if (state.terminal) return choices
  const wait = choices.findIndex(a => a[0] === 'wait')
  if (wait >= 0) {
    if (nextClosedCrossing(board,state)) choices[wait] = ['wait-green']
    else choices.splice(wait,1)
  }
  return choices
}

function lesson(state) {
  const {node, status} = state
  if (node === 'Depot') return ['Earn $100 at Exchange', 'A is already in your van. Drive through Market to reach its address.']
  if (node === 'Market' && status[1] === WAITING) return ['Your first delivery is on the way', 'Exchange will pay for A. Load B here if you also want a job at Library.']
  if (node === 'Exchange') {
    const harbor = status[2] === CARRIED || status[3] === CARRIED
    if (status[1] === CARRIED && harbor) return ['Choose which parcel to deliver', 'These roads split. Library pays for B. Bridge leads toward the other parcel’s addresses.']
    if (status[1] === CARRIED) return ['B is still on board', 'Drive to Library to deliver B.']
    if (harbor) return ['Your next delivery is across town', 'Drive to Bridge to reach the Harbor crossing.']
    return ['Room for another delivery', 'Load a parcel for Harbor if you want to earn more.']
  }
  return null
}

export function describe(board, state, action) {
  const [type, ...items] = action
  switch (type) {
    case 'move': return ['Drove to ' + items[0], gallons(roadTo(board, state.node, items[0]).cost), 'pin']
    case 'refuel': return ['Bought ' + gallons(items[0]) + ' at ' + state.node, '−' + money(Number(items[0]) * board.fuel.price), 'fuel']
    case 'pick': return ['Loaded ' + items[0] + ' for ' + parcelById(board, items[0]).drop, '1 gal', 'box']
    case 'drop': return ['Delivered ' + items.join(' + ') + ' at ' + state.node, '+' + money(deliveryGain(board, state.node, items)) + ' · 1 gal', 'check']
    case 'wait-green': {
      const crossing = nextClosedCrossing(board,state)
      return ['Waited for green at ' + state.node, gallons(crossing.opens - state.t), 'signal']
    }
    case 'wait': return ['Stayed at ' + state.node, '1 gal', 'pause']
    case 'finish': return ['Finish shift', 'Keep earnings', 'flag']
  }
}

function connectedStops(roads, node) {
  const stops = new Set([node])
  for (const stop of stops) for (const edge of roads.get(stop)) stops.add(edge.dst)
  return stops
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
    const connected = connectedStops(roads,run.state.node)
    blockedReason = connected.has(address) ? 'No open route can deliver here with ' + gallons(tankLeft(run.board,run.state)) + ' left.' :
      'The one-way streets from ' + run.state.node + ' do not lead to ' + address + '.'
  }
  return {parcel, address, journey, blockedReason, legs:drivenRoads(run.state.node, journey?.actions || [])}
}

function handoffTerms(board, journey, includeFuel = true) {
  const terms = (journey?.handoffs || []).map(({id,node}) => 'Requires handing over ' + id + ' at ' + node + ' for ' + money(payout(parcelById(board,id),node)) + '.')
  if (includeFuel) for (const [stop,amount] of journey?.fills || [])
    terms.push('Buy ' + gallons(amount) + ' at ' + stop + ' for ' + money(amount * board.fuel.price) + '.')
  return terms
}

function otherDeliveries(board, start, parcel, journey) {
  const notes = []
  let node = start
  for (const [kind,...ids] of journey.actions) {
    if (kind === 'move') node = ids[0]
    if (kind !== 'drop') continue
    for (const id of ids) {
      if (id === parcel.id || journey.handoffs?.some(handoff => handoff.id === id && handoff.node === node)) continue
      notes.push('Also delivers ' + id + ' at ' + node + ' · +' + money(payout(parcelById(board,id),node)))
    }
  }
  return notes
}

function guidePreview(board, state, guide) {
  if (!guide) return ''
  const {address, parcel, journey} = guide
  const stops = [state.node]
  let waits = 0
  for (const [kind, to] of journey?.actions || []) {
    if (kind === 'wait') { waits++; continue }
    if (kind !== 'move') continue
    if (waits) { stops.push('Idle for green · ' + gallons(waits)); waits = 0 }
    stops.push(to)
  }
  const arrived = state.node === address
  const detail = !journey ? guide.blockedReason : arrived
    ? 'You can accept ' + money(payout(parcel,address)) + ' for ' + parcel.id + ' here using 1 gal to unload.'
    : gallons(journey.paidAt - state.t) + ' to deliver · ' + gallons(journey.remaining ?? board.H - journey.paidAt) + ' left after ' + (journey.automatic ? 'auto-delivery' : 'the optional handoff')
  const path = journey && !arrived ? '<p class="trip-route-stops">' +
    stops.map(esc).join(' <span aria-hidden="true">→</span><span class="sr"> then </span> ') + '</p>' : ''
  const terms = handoffTerms(board,journey)
  const announcement = ['Route to ' + address + '.', path ? stops.join(', then ') + '.' : '', detail,...terms].filter(Boolean).join(' ')
  return '<div class="trip-route-preview" id="trip-route" role="region" aria-label="Route preview"' + linkedStop(address) + ' data-announcement="' + esc(announcement) + '"><div><b>' +
    icon('road') + ' ' + esc(journey ? 'Route to ' + address : address + ' is out of reach') + '</b>' + path + '<small>' + esc(detail) + '</small>' +
    terms.map(term => '<p class="trip-offer-condition">' + esc(term) + '</p>').join('') + '</div>' +
    btn('close-guide','Close','trip-route-close') + '</div>'
}

function parcelBox(parcel) {
  return '<span class="trip-crate" aria-hidden="true"><b>' + esc(parcel.id) + '</b></span>'
}

function cargoRiskNote(board, state, after, navigator) {
  const risks = cargoConsequences(board,state,after,navigator)
  return risks.length ? '<small class="trip-cargo-risk">' + icon('box') + '<span>' +
    risks.map(risk => esc(risk.message)).join('<br>') + '</span></small>' : ''
}

function cargoTicket(parcel, run, roads, unpaid) {
  const readOnly = !roads
  function address(kind) {
    const target = parcel[kind], alt = kind === 'recovery'
    const active = run.guide?.id === parcel.id && run.guide.kind === kind
    const price = money(payout(parcel,target))
    const unreachable = !readOnly && !parcelJourney(run.board,run.state,parcel,target,roads)
    const verb = unreachable ? (active ? 'Hide reason' : 'Why?') : active ? 'Hide route' : 'Preview route'
    const label = (unreachable ? (active ? 'Hide' : 'Show') + ' reason ' + target + ' is out of reach' : verb + ' to ' + target) +
      ' for parcel ' + parcel.id + (alt ? ', alternate address' : '')
    const pay = unpaid ? (alt ? '' : 'Undelivered · $0') : unreachable ? 'Out of reach' : price + ' on delivery'
    const location = readOnly ? '<strong>' + esc(target) + '</strong>' + (pay ? '<small>' + esc(pay) + '</small>' : '') :
      '<strong>' + locateStop(target,'carried-' + kind + '-' + parcel.id,target,pay) + '</strong>'
    const body = '<span class="trip-address-name">' + (alt ? '<small>Alternate address</small>' : '') + location + '</span>'
    const klass = (alt ? 'trip-alternate' : 'trip-address') + (unreachable || unpaid ? ' is-unpaid' : '')
    const button = readOnly ? '' : '<button type="button" class="trip-route-link" data-do="guide" data-parcel="' + esc(parcel.id) +
      '" data-kind="' + kind + '" aria-pressed="' + active + '" aria-label="' + esc(label) + '">' +
      icon('road') + verb + '</button>'
    return '<div class="' + klass + '"' + (readOnly ? '' : linkedStop(target)) + '>' + body + button + '</div>'
  }
  return parcelBox(parcel) + '<div class="trip-addresses">' + address('drop') +
    (parcel.recovery ? address('recovery') : '') + '</div>'
}

function loadButton(run, groups, busy, navigator) {
  const {board,state} = run
  const plus = '<span class="trip-load-plus" aria-hidden="true">+</span>'
  const disabled = busy ? ' disabled' : ''
  if (groups.length > 1) {
    if (run.pickupsOpen) return '<span class="trip-slot-comparing">' + icon('box') + '<span>Choosing a parcel</span></span>'
    return '<button type="button" data-slot-load class="trip-slot-load" data-do="open-pickups" aria-expanded="false"' + disabled + '>' +
      plus + '<span class="trip-load-copy"><b>Choose a parcel</b><span>' + groups.length + ' different jobs at ' + esc(state.node) +
      '</span><small>Free to compare</small></span></button>'
  }
  const {parcel,rows,outlook} = groups[0]
  const stacked = rows.length > 1
  const title = 'Load ' + (stacked ? 'one' : parcel.id) + ' for ' + parcel.drop
  const after = resolveTurn(board,state,rows[0].action).state
  const unload = after.t - state.t - 1
  const cost = unload ? '1 gal to load + ' + gallons(unload) + ' to unload now' : '1 gal now to load'
  let details = money(parcel.value) + ' on delivery'
  if (!outlook.drop) details = outlook.recovery ? 'Only ' + parcel.recovery + ' can pay · ' + money(parcel.partial) : 'No reachable payment'
  const journey = outlook.drop || outlook.recovery
  const terms = handoffTerms(board,journey,false)
  const purchase = journey?.bought
  if (purchase) terms.push('If loaded, budget ' + money(purchase * board.fuel.price) + ' for fuel.')
  return '<button type="button" data-slot-load class="trip-slot-load trip-action is-pick" data-action="' + rows[0].index +
    '" data-pickup="' + esc(parcel.id) + '"' + linkedStop(parcel.drop) + disabled + '>' +
    plus + '<span class="trip-load-copy"><b>' + esc(title) + '</b><span>' + esc(details) + '</span>' +
    (stacked ? '<small>' + rows.length + ' identical parcels here</small>' : '') +
    '<small class="trip-load-debit">' + icon('fuel') + cost + (after.terminal ? ' · shift ends' : '') + '</small>' +
    terms.map(term => '<small>' + esc(term) + '</small>').join('') + cargoRiskNote(board,state,after,navigator) + '</span></button>' +
    '<div class="trip-load-locations">' + locateStop(parcel.drop,'load-drop-' + parcel.id,'Show on map') + '</div>'
}

export function cargoRack(run, options = {}) {
  const {board,state} = run
  const steps = options.feedback?.actions || []
  const driving = options.finishPhase === 'driving'
  const bays = cargoBays(board,run.actions)
  const before = steps.length ? cargoBays(board,run.actions.slice(0,run.actions.length - steps.length)) : bays
  const visible = driving ? before : bays
  const navigator = !state.terminal && (options.navigator || streetNavigator(board))
  const openBay = visible.indexOf(null)
  const groups = options.groups || []
  const slots = visible.map((parcel,slot) => {
    const load = slot === openBay && groups.length > 0
    const departed = !driving && before[slot] && !parcel
    const loaded = !driving && parcel && parcel !== before[slot]
    const label = 'Cargo slot ' + (slot+1) + ', ' + (parcel ? 'parcel ' + parcel.id : 'empty')
    const body = parcel ? cargoTicket(parcel,run,navigator?.roads,state.terminal && !driving) : load ? loadButton(run,groups,options.busy,navigator) :
      '<span class="trip-idle-bay">' + icon('box') + '<span>Empty slot</span></span>'
    const address = parcel?.drop || (load && groups.length === 1 && groups[0].parcel.drop)
    return '<div class="trip-slot ' + (parcel ? 'occupied' : load ? 'loadable' : 'vacant') + (load && run.pickupsOpen ? ' choosing' : '') + (loaded ? ' just-loaded' : departed ? ' just-unloaded' : '') +
      '" data-slot="' + slot + '" role="group" aria-label="' + esc(label) + '"' +
      (parcel ? ' data-loaded-parcel="' + esc(parcel.id) + '"' : '') + (address && !state.terminal ? linkedStop(address) : '') + '>' + body +
      (departed ? '<span class="trip-box-departure" aria-hidden="true">' + parcelBox(before[slot]) + '</span>' : '') + '</div>'
  }).join('')
  return '<section class="trip-rack" aria-label="Van cargo"><div class="trip-rack-bed"><div class="trip-rack-head">' +
    icon('van') + '<h2>In your van</h2><span>' + visible.filter(Boolean).length + ' / 2 loaded</span></div>' +
    '<div class="trip-slots">' + slots + '</div></div></section>'
}

function instruments(run, feedback) {
  const {board,state} = run
  const fuelLeft = tankLeft(board,state)
  const low = fuelLeft <= board.H / 4
  const label = fuelLeft === board.H ? 'Full tank' : fuelLeft === 0 ? 'Empty tank' : low ? 'Low fuel' : 'Fuel left'
  const spent = feedback?.from ? state.t - feedback.from.t : 0
  const earnings = score(board,state)
  const gain = feedback?.gain || 0
  return '<div class="trip-status-wrap"><span class="shift-sync" hidden role="status">Saving move…</span><div class="instruments trip-hud" aria-label="Shift status">' +
    '<div class="trip-meter fuel' + (low ? ' low' : '') + '"><small>' + icon('fuel') + label + '</small><strong data-fuel-left="' +
    fuelLeft + '">' + fuelLeft + ' <em>/ ' + gallons(board.H) + '</em></strong>' +
    '<span class="trip-fuel-gauge" role="meter" aria-label="Fuel tank" aria-valuemin="0" aria-valuemax="' + board.H + '" aria-valuenow="' + fuelLeft +
    '" aria-valuetext="' + fuelLeft + ' of ' + board.H + ' gallons left"><span aria-hidden="true">E</span><span class="trip-fuel-track" aria-hidden="true"><i style="width:' +
    (100 * fuelLeft / board.H) + '%"></i>' +
    (spent > 0 ? '<span class="trip-fuel-spent" style="left:' + (100 * fuelLeft / board.H) + '%;width:' + (100 * spent / board.H) + '%"></span>' : '') +
    '</span><span aria-hidden="true">F</span></span></div><div class="trip-meter score"><small>' + icon('cash') +
    (board.fuel ? 'Balance' : 'Earnings') + '</small><strong data-score="' + earnings + '">' + money(earnings) + '</strong>' +
    (gain > 0 ? '<span class="trip-gain">+' + money(gain) + '</span>' : '') + '</div></div></div>'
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
  const automatic = feedback && feedback.action[0] !== 'drop'
  return ids.join(' + ') + (automatic ? ' delivered automatically at ' : ' delivered at ') + run.state.node + ' · +' + money(deliveryGain(run.board,run.state.node,ids))
}

function feedbackText(feedback, run, paid) {
  if (!feedback) return paid
  const [kind, id] = feedback.action
  if (kind === 'refuel') return 'Bought ' + gallons(id) + ' for ' + money(Number(id) * run.board.fuel.price) +
    ' · ' + (paid || gallons(tankLeft(run.board,run.state)) + ' in tank')
  if (paid) return paid
  if (kind === 'pick') return 'Loaded ' + id + ' for ' + parcelById(run.board,id).drop
  if (kind === 'wait' || kind === 'wait-green') return 'Idled at ' + feedback.to.node + ' · ' + gallons(feedback.to.t-feedback.from.t) + ' used'
  return ''
}

function arrivalNotes(board, turn) {
  const {state, actions} = turn
  const notes = []
  const handed = actions.filter(a => a[0] === 'drop').flatMap(a => a.slice(1))
  if (handed.length) notes.push('Auto-deliver ' + handed.join(' + ') + ' · +' + money(deliveryGain(board,state.node,handed)))
  if (state.terminal) {
    const lastStop = !board.edges.some(e => e.src === state.node)
    const ending = tankLeft(board,state) === 0 ? 'Tank empty' : lastStop ? 'Last stop · shift ends' : 'Shift ends'
    if (handed.length) notes.push(ending)
    else if (tankLeft(board,state) === 0 && board.parcels.some((p,i) => state.status[i] === CARRIED && (state.node === p.drop || state.node === p.recovery))) {
      notes.push('Tank empty on arrival · need 1 gal to unload')
    }
    else if (lastStop || tankLeft(board,state) === 0) notes.push(ending + ' · no delivery')
    else notes.push(ending, noDeliveryReason(board,state))
    return notes
  }
  const next = legalActions(board,state)
  const offer = next.find(a => a[0] === 'drop')
  if (offer) notes.push('Optional handoff · ' + money(deliveryGain(board,state.node,offer.slice(1))))
  const pickups = next.filter(a => a[0] === 'pick').map(a => a[1])
  if (pickups.length) notes.push('Optional pickup · ' + pickups.join(' or ') + (pickups.length === 1 ? ' for ' + parcelById(board,pickups[0]).drop : ''))
  if (notes.length) return notes

  const signal = board.edges.find(e => e.src === state.node && e.windows.length)
  if (!signal) return notes
  return [signal.dst + ' · ' + lightStatus(board,state,signal)]
}

function destinationButton(board, state, action, index, busy, guide, leaveNote, navigator) {
  const stay = action[0] === 'wait-green'
  const node = stay ? state.node : action[1]
  const turn = resolveTurn(board,state,action)
  const total = turn.state.t - state.t
  const travel = stay ? turn.actions.filter(([kind]) => kind === 'wait').length : roadTo(board,state.node,node).cost
  let notes
  let paymentNote
  if (stay && !turn.state.terminal) {
    const {edge} = nextClosedCrossing(board,state)
    const arrival = resolveTurn(board,turn.state,['move',edge.dst]).state
    const unload = arrival.t - turn.state.t - edge.cost
    notes = ['Stay at ' + state.node + '. Then you can drive to ' + edge.dst + ' (' +
      gallons(edge.cost) + ' drive' + (unload ? ' + ' + gallons(unload) + ' unload' : '') + ').']
  } else {
    notes = arrivalNotes(board,turn)
    if (turn.actions.some(([kind]) => kind === 'drop')) paymentNote = notes[0]
  }
  const nextLeg = guide?.journey?.actions[0]
  if (!stay && nextLeg && nextLeg[0] === 'move' && nextLeg[1] === node) notes.unshift('On your route to ' + guide.address)
  if (total > travel) notes.unshift(gallons(travel) + (stay ? ' idle + ' : ' drive + ') + gallons(total - travel) + ' unload')
  const riskNote = cargoRiskNote(board,state,turn.state,navigator)
  const terminalStyle = turn.state.terminal && turn.actions.every(a => a[0] !== 'drop') ? ' is-empty-ending' : ''
  const note = notes.length ? '<small class="trip-place-note">' + notes.map(text => text === paymentNote ?
    '<strong class="trip-place-payment">' + icon('cash') + esc(text) + '</strong>' : '<span>' + esc(text) + '</span>').join('') + '</small>' : ''
  return '<button type="button" class="trip-action trip-place is-' + (stay ? 'wait trip-hold' : action[0]) + terminalStyle + '" data-action="' + index + '"' +
    linkedStop(node) + (leaveNote && !stay ? ' aria-describedby="road-departure"' : '') + (busy ? ' disabled' : '') + '>' +
    '<span class="trip-place-name">' + icon(stay ? 'signal' : 'pin') + '<b>' + (stay ? 'Wait for green' : 'Drive to ' + esc(node)) + '</b></span>' +
    '<span class="trip-place-time"><b>' + (stay ? '' : icon('fuel') + 'Use ') + gallons(total) + (stay && total === travel ? ' to wait' : '') + '</b>' +
    '<span>' + gallons(tankLeft(board,turn.state)) + ' left</span></span>' + note + riskNote +
    (stay ? '' : '<span class="trip-place-arrow">' + icon('arrow') + '</span>') + '</button>'
}

function command(board, state, action, index, busy, stacked = false) {
  const [kind, ...ids] = action
  let name, detail, cost, symbol, address
  let risk = ''
  if (kind === 'pick') {
    const p = parcelById(board, ids[0])
    name = 'Load ' + (stacked ? 'one' : p.id) + ' for ' + p.drop
    detail = ''
    cost = '1 gal now'
    symbol = 'box'
    address = p.drop
  } else if (kind === 'drop') {
    name = 'Deliver ' + ids.join(' + ') + ' here for ' + money(deliveryGain(board, state.node, ids))
    detail = ''
    cost = '1 gal'
    symbol = 'flag'
    address = state.node
  } else {
    name = 'Finish early'
    symbol = 'flag'
  }
  if (kind === 'pick' || kind === 'drop') {
    const after = resolveTurn(board,state,action).state
    if (kind === 'pick') risk = cargoRiskNote(board,state,after,streetNavigator(board))
    const total = after.t - state.t
    if (total > 1) {
      cost = gallons(total) + (kind === 'pick' ? ' now' : '')
      detail = kind === 'pick' ? 'Includes loading and automatic unloading' : 'Includes automatic unloading'
    }
    if (after.terminal) detail = detail ? detail + ' · shift ends' : 'Shift ends'
  }
  return '<button type="button" class="trip-action is-' + kind + '" data-action="' + index + '"' +
    (address ? linkedStop(address) : '') + (kind === 'pick' ? ' data-pickup="' + esc(ids[0]) + '"' : '') + (busy ? ' disabled' : '') + '>' +
    '<span class="trip-action-icon">' + icon(symbol) + '</span><span class="trip-action-label"><b>' + esc(name) + '</b>' +
    (detail ? '<small>' + esc(detail) + '</small>' : '') + risk + '</span>' + (cost ? '<span class="trip-cost">' + esc(cost) + '</span>' : '') + '</button>'
}

function pickupGroups(board, rows) {
  const groups = new Map()
  for (const row of rows) {
    const p = parcelById(board,row.action[1])
    const key = JSON.stringify([p.drop,p.value,p.recovery,p.partial])
    if (!groups.has(key)) groups.set(key,{parcel:p, rows:[]})
    groups.get(key).rows.push(row)
  }
  return [...groups.values()]
}

function offerAddress(run, group, kind) {
  const {parcel,outlook} = group
  const place = parcel[kind], journey = outlook[kind]
  const alt = kind === 'recovery'
  const pressed = run.offerGuide?.id === parcel.id && run.offerGuide.kind === kind
  const time = journey ? gallons(journey.paidAt - run.state.t) + ' total, including loading and delivery' : 'No paying route from here'
  const timingLabel = journey ? '<span>Whole trip</span> <b>' + gallons(journey.paidAt - run.state.t) + '</b>' : esc(time)
  const button = journey ? '<button type="button" class="trip-offer-route" data-do="offer-route" data-parcel="' +
    esc(parcel.id) + '" data-kind="' + kind + '" aria-pressed="' + pressed + '" aria-label="' +
    esc((pressed ? 'Hide' : 'Preview') + ' route to ' + place) + '">' + icon('road') + (pressed ? 'Hide route' : 'Preview route') + '</button>' : ''
  const terms = handoffTerms(run.board,journey)
  const extra = pressed && journey ? otherDeliveries(run.board,run.state.node,parcel,journey) : []
  const announcement = pressed && journey ? ['Route to ' + place + '.', journey.nodes.join(', then ') + '.', time + '.',...terms,...extra].join(' ') : ''
  const itinerary = announcement ? '<div class="trip-offer-path" data-announcement="' + esc(announcement) + '"><div><p>' + journey.nodes.map(esc).join(' <span aria-hidden="true">→</span><span class="sr"> then </span> ') +
    '</p>' + extra.map(note => '<small>' + esc(note) + '</small>').join('') + '</div>' + btn('show-offer-map','View on map','trip-view-offer-map','arrow') + '</div>' : ''
  return '<div class="trip-offer-address' + (alt ? ' alternate' : '') + (!journey ? ' unavailable' : '') + '"' + linkedStop(place) + '>' +
    '<div class="trip-offer-terms"><span>' + (alt ? 'Alternate delivery' : group.rows.length > 1 ?
      group.rows.length + ' identical parcels · Deliver to' : 'Parcel ' + esc(parcel.id) + ' · Deliver to') + '</span><strong>' + locateStop(place,'offer-' + kind + '-' + parcel.id) +
    '</strong></div><b class="trip-offer-pay">' + money(payout(parcel,place)) + (group.rows.length > 1 ? ' <small>each</small>' : '') + '</b>' +
    '<div class="trip-offer-timing"><span>' + icon('fuel') + '<span class="trip-timing-label">' + timingLabel + '</span></span>' + button + '</div>' +
    terms.map(term => '<p class="trip-offer-condition">' + esc(term) + '</p>').join('') + itinerary + '</div>'
}

function alternateOffer(run, group) {
  const {parcel,outlook} = group
  if (!parcel.recovery) return ''
  const terms = outlook.recovery ? money(parcel.partial) : 'out of reach'
  return '<details class="trip-offer-alternative" id="alternate-offer-' + esc(parcel.id) + '"><summary>Alternate: ' +
    esc(parcel.recovery) + ' · ' + terms + '</summary>' + offerAddress(run,group,'recovery') + '</details>'
}

function pickupOffers(run, groups, busy) {
  return groups.map(group => {
    const {parcel,rows} = group
    const ids = rows.map(({action}) => action[1])
    const {action,index} = rows[0]
    return '<div class="trip-matching-offer" role="group"' + linkedStop(parcel.drop) + ' aria-label="' + esc('Parcel' + (ids.length > 1 ? 's ' : ' ') + ids.join(' and ') + ' to ' + parcel.drop) + '">' +
      offerAddress(run,group,'drop') + alternateOffer(run,group) +
      '<div class="trip-cargo-buttons">' + command(run.board,run.state,action,index,busy,rows.length > 1) + '</div></div>'
  }).join('')
}

function pickupChoice(run, groups, free, busy, hasRoads) {
  const detail = free + ' free slot' + (free === 1 ? '' : 's') + '. Trip fuel includes loading, driving and unloading.'
  return '<div class="trip-dispatch" id="pickup-options" data-pickup-options role="group" aria-labelledby="pickup-heading">' +
    '<div class="trip-dispatch-head"><h3 id="pickup-heading" data-pickup-heading tabindex="-1">Choose a parcel</h3>' +
    btn('choose-roads',hasRoads ? 'Back to roads' : 'Back to stop','trip-cargo-leave','left') + '</div><p class="trip-dispatch-detail">' +
    esc(detail) + '</p><div class="trip-picker-offers">' + pickupOffers(run,groups,busy) + '</div></div>'
}

function singleEstimate(run, group) {
  const {parcel} = group
  return '<details class="trip-single-estimate" id="single-estimate-' + esc(parcel.id) + '"><summary' + linkedStop(parcel.drop) + '>' +
    icon('road') + 'Delivery details for ' + esc(parcel.drop) + '</summary><p>Whole trip includes loading, driving and unloading.</p>' +
    offerAddress(run,group,'drop') + alternateOffer(run,group) + '</details>'
}

function handoffChoices(run, drops, busy, roads) {
  const {board,state} = run
  const jobs = [...new Set(drops.flatMap(({action}) => action.slice(1)))].map(id => parcelById(board,id))
  const prices = jobs.map(p => {
    const reachable = parcelJourney(board,state,p,p.drop,roads)
    const terms = reachable ? p.id + ' pays ' + money(p.value) + ' at ' + p.drop + '.' :
      p.drop + ' is out of reach for ' + p.id + '. Its alternate address here pays ' + money(p.partial) + '.'
    return '<span' + linkedStop(p.drop) + '>' + esc(terms) + '</span>'
  }).join(' ')
  return '<div class="trip-cargo-actions"><div class="trip-service trip-deliveries"><h3>Deliver at this alternate address?</h3>' +
    '<p>' + prices + '</p>' +
    drops.map(({action,index}) => command(board,state,action,index,busy)).join('') + '</div></div>'
}

function departureNote(node,leaving,drops,full,groups) {
  const keeping = [...new Set(drops.flatMap(action => action.slice(1)))]
  const cargo = groups.length === 1 && groups[0].rows.length > 1 ? leaving.length + ' parcels for ' + groups[0].parcel.drop : leaving.join(' and ')
  return [
    full && leaving.length ? 'Van full.' : '',
    leaving.length ? cargo + (leaving.length === 1 ? ' stays' : ' stay') + ' at ' + node + ' if you drive now.' : '',
    keeping.length ? 'Choose a road to leave with ' + keeping.join(' and ') + ' on board.' : ''
  ].filter(Boolean).join(' ')
}

function unavailableRoads(board, state) {
  const outgoing = board.edges.filter(edge => edge.src === state.node)
  const closed = (stop,why,mark) => '<p class="trip-closed"' + linkedStop(stop) + '>' + icon(mark) + '<span>' + (mark === 'road' ? 'No direct road to ' : '') + esc(stop) + ' · ' + esc(why) + '</span></p>'
  const rows = []
  for (const edge of outgoing) {
    const block = roadBlock(board,state,edge)
    if (block) rows.push(closed(edge.dst,block.detail,block.kind === 'fuel' ? 'fuel' : 'signal'))
  }
  for (const edge of board.edges) {
    if (edge.dst === state.node && !outgoing.some(road => road.dst === edge.src)) {
      rows.push(closed(edge.src,'One-way into ' + state.node,'road'))
    }
  }
  return rows.join('')
}

function fuelPump(board,state,cargo,guide,roads) {
  if (!board.fuel?.stations.includes(state.node)) return ''
  const {initial,price} = board.fuel
  const stock = board.H - initial - state.bought
  const limit = fuelOffer(board,state)
  const remaining = tankLeft(board,state)
  const pumpTitle = icon('fuel') + '<b>Fuel station</b>'
  if (!limit) {
    const reason = stock === 0 ? 'Pump is empty' : 'Make a delivery to buy fuel'
    return '<div class="trip-pump spent">' + pumpTitle + '<span>' + esc(reason) + '</span></div>'
  }
  let address = guide?.address, quote = guide?.journey
  if (!quote) {
    for (const kind of ['drop','recovery']) {
      for (const parcel of cargo) {
        const journey = parcelJourney(board,state,parcel,parcel[kind],roads)
        if (journey && (!quote || journey.bought < quote.bought)) {
          address = parcel[kind]
          quote = journey
        }
      }
      if (quote) break
    }
  }
  const needed = quote?.fills.get(state.node) || 0
  const amount = Math.min(Math.max(1,needed),limit)
  const open = needed > 0 || !roads.get(state.node).some(edge => edge.cost <= remaining)
  const plan = quote ? (needed ? 'Add ' + gallons(needed) + ' here to deliver at ' + address + '.' :
    'You already have enough fuel here for the route to ' + address + '.') : ''
  return '<details class="trip-pump" id="station-pump" data-fuel-needed="' + needed + '" data-fuel-target="' + esc(address || '') + '"' + (open ? ' open' : '') + '><summary>' + pumpTitle +
    '<span>' + money(price) + ' / gal</span></summary><div class="trip-pump-body">' +
    (plan ? '<p class="trip-pump-plan">' + esc(plan) + '</p>' : '') + '<p>' + gallons(stock) + ' available at the pump.</p>' +
    '<label for="pump-gallons">Gallons to add <output for="pump-gallons" data-pump-amount>' + gallons(amount) + '</output></label>' +
    '<input id="pump-gallons" type="range" min="1" max="' + limit + '" step="1" value="' + amount + '" aria-describedby="pump-effect">' +
    '<p id="pump-effect" aria-live="polite">' + esc(pumpEstimate(board,state,amount,needed,address)) + '</p>' +
    btn('buy-fuel','Buy ' + gallons(amount) + ' for ' + money(amount * price),'trip-buy-fuel','fuel') +
    '</div></details>'
}

export function pumpEstimate(board,state,amount,needed,address) {
  const shortage = amount < needed ? ' · ' + gallons(needed - amount) + ' short for ' + address : ''
  return gallons(tankLeft(board,state) + amount) + ' in tank after filling · ' + money(score(board,state) - amount * board.fuel.price) + ' left' + shortage
}

function controls(run, actions, cargo, options, guide, groups, leaveNote) {
  const {board, state} = run
  const indexed = actions.map((action, index) => ({action, index}))
  const ofKind = kind => indexed.filter(({action}) => action[0] === kind)
  const drives = ofKind('move')
  const drops = ofKind('drop')
  const picks = ofKind('pick')
  const wait = ofKind('wait-green')[0]
  const finish = ofKind('finish')[0]
  const paid = lastPayment(run,options.feedback)
  const feedback = feedbackText(options.feedback,run,paid)
  const single = groups.length === 1 ? groups[0] : null
  const comparing = run.pickupsOpen && groups.length > 1
  const hasCargo = picks.length || drops.length
  let instruction = null
  if (!comparing) {
    if (board.fuel && state.t === 0) instruction = ['Deliver ' + cargo[0].id + ' to ' + cargo[0].drop,
      'Start with ' + gallons(board.fuel.initial) + '. Your first delivery pays for fuel at ' + board.fuel.stations[0] + '. Keep what you don’t spend.']
    else if (run.mode === 'tutorial' || (run.mode === 'fuel' && !run.day)) instruction = lesson(state)
    else if (state.t === 0 && cargo.length) {
      instruction = ['Earn as much as you can with one tank',
        cargo[0].id + ' starts aboard. Reach ' + cargo[0].drop + ' with at least 1 gal left and the van delivers it automatically.']
    }
  }
  const navigator = streetNavigator(board)
  const choices = comparing ? pickupChoice(run,groups,2 - cargo.length,options.busy,drives.length || wait) :
    (drops.length ? handoffChoices(run,drops,options.busy,navigator.roads) : '') +
    '<div class="command-list trip-commands"><div class="trip-destinations" role="group" aria-labelledby="destination-title">' +
      '<div class="trip-road-heading"><h3 id="destination-title" data-roads-heading tabindex="-1">Where next?</h3>' +
      btn('see-roads-on-map','See map','trip-section-jump','arrow') + '</div>' +
      (leaveNote ? '<p class="trip-departure-note" id="road-departure">' + esc(leaveNote) + '</p>' : '') +
      '<div class="trip-places">' + drives.map(({action,index}) => destinationButton(board,state,action,index,options.busy,guide,leaveNote,navigator)).join('') + '</div>' +
      (wait ? destinationButton(board,state,wait.action,wait.index,options.busy,guide,'',navigator) : '') +
      unavailableRoads(board,state) + '</div></div>'
  return '<section class="trip-controls' + (hasCargo ? ' is-cargo-stop' : '') + (drops.length ? ' has-handoff' : '') +
    '" aria-label="Your turn"><header class="trip-stop"' + linkedStop(state.node) + '><span class="trip-stop-pin">' + icon('van') +
    '</span><div><span class="trip-kicker">You are at</span><h2 data-station-heading tabindex="-1">' + esc(state.node) + '</h2></div></header>' +
    instruments(run,options.feedback) +
    (feedback ? '<div tabindex="-1" class="trip-notification' + (paid ? ' is-paid' : '') + (options.feedback ? ' is-fresh' : '') + '">' + icon(paid ? 'flag' : 'check') + '<strong>' + esc(feedback) + '</strong></div>' : '') +
    cargoRack(run,{...options,navigator,groups}) + guidePreview(board,state,guide) +
    (single ? singleEstimate(run,single) : '') +
    (!comparing ? fuelPump(board,state,cargo,guide,navigator.roads) : '') +
    (instruction ? '<aside class="trip-lesson">' + icon('book') + '<div><strong>' + esc(instruction[0]) + '</strong><p>' + esc(instruction[1]) + '</p></div></aside>' : '') +
    choices +
    (finish && !comparing ? '<div class="trip-minor">' + command(board,state,finish.action,finish.index,options.busy) + '</div>' : '') +
    (options.confirm ? '<div class="trip-confirm" role="group" aria-label="Confirm finish" aria-describedby="finish-consequences"><p id="finish-consequences">Finish with <b>' + money(score(board, state)) + '</b>?' +
      (cargo.length ? ' ' + esc(cargo.map(p => p.id).join(' and ')) + ' would go unpaid.' : '') +
      (run.mode === 'ranked' ? ' This locks in your only ranked result for today.' : '') + '</p>' +
      btn('confirm-finish', 'Finish now', 'button primary') + btn('cancel-finish', 'Keep driving', 'button outline') + '</div>' : '') +
    '</section>'
}

function manifest(board, state) {
  return '<details class="trip-document" id="parcel-manifest"><summary>' + icon('box') + 'Package manifest <span>' + board.parcels.length + ' jobs</span></summary>' +
    '<ul class="trip-contracts">' + board.parcels.map((p, i) => {
      const status = state.status[i]
      const label = state.terminal && status === WAITING ? 'Not collected' : state.terminal && status === CARRIED ? 'Still aboard' : statuses[status]
      const paid = status === DELIVERED || status === RECOVERED
      const amount = status === RECOVERED ? p.partial : paid || !state.terminal ? p.value : 0
      const destination = status === RECOVERED ? p.recovery : p.drop
      return '<li' + linkedStop(destination) + '><b class="trip-id">' + esc(p.id) + '</b><div><small class="trip-status s' + status + '">' + label + '</small><b><span' + linkedStop(p.origin) + '>' + esc(p.origin) + '</span> → ' + esc(destination) +
        '</b>' + (p.recovery && !paid && !state.terminal ? '<span' + linkedStop(p.recovery) + '>Alternate at ' + esc(p.recovery) + ' · ' + money(p.partial) + '</span>' : '') + '</div><strong>' + money(amount) + (paid ? ' earned' : '') + '</strong></li>'
    }).join('') + '</ul></details>'
}

function lightStatus(board, state, road) {
  const blocked = roadBlock(board,state,road)
  if (blocked) return blocked.detail
  const [,close] = road.windows.find(([start,end]) => start <= state.t && state.t < end)
  if (board.fuel) return close < board.H ? 'Green now · closes after ' + gallons(close - state.t) + ' used' : 'Green now'
  return close < board.H ? 'Green now · closes at ' + gallons(board.H - close) + ' left' : 'Green now'
}

function signals(board, state) {
  return board.edges.filter(e => e.src === state.node && e.windows.length).map(e => {
    const green = e.windows.some(([a,b]) => a <= state.t && state.t < b)
    return '<div class="trip-signal"' + linkedStop(e.dst) + '><i class="' + (green ? 'green' : 'red') + '" aria-hidden="true"></i><b>' + esc(e.src) + ' → ' + esc(e.dst) + '</b><span>' + esc(lightStatus(board,state,e)) + '</span></div>'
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

function mapPanel(run, actions, options, traveled, guide, leaveNote = '') {
  const {board, state, day, pickupsOpen, locatedStop} = run
  const choosingRoad = !state.terminal && !pickupsOpen && !locatedStop && !guide?.offer
  const showDeparture = choosingRoad && leaveNote
  const mapGuide = locatedStop ? null : guide
  const zoomLabel = options.zoom ? 'Fit map' : 'Enlarge map'
  return '<section class="trip-board" aria-label="City map" tabindex="-1"' + (showDeparture ? ' aria-describedby="map-departure"' : '') +
    '><div class="trip-board-head"><h2>' + icon('road') + 'City map</h2>' +
    (choosingRoad ? btn('back-to-roads','Road choices','trip-section-jump','arrow') : '') +
    '<span class="trip-stop-count">' + board.nodes.length + ' stops</span><button type="button" class="trip-zoom" data-do="zoom" aria-label="' + zoomLabel + '" title="' + zoomLabel + '" aria-pressed="' + !!options.zoom + '">' +
    icon(options.zoom ? 'minus' : 'plus') + '</button></div>' +
    (locatedStop ? '<div class="trip-offer-map-note trip-location-note" data-location-note><span>' + icon('pin') +
      '<strong data-location-name>' + esc(locatedStop) + '</strong></span>' + btn('return-from-locate','Back to parcel','trip-cargo-jump','left') + '</div>' : '') +
    (mapGuide?.offer ? '<div class="trip-offer-map-note"><span>' + icon('road') + 'Route to ' + esc(mapGuide.address) + '</span>' +
      btn('return-to-offer','Back to parcel','trip-cargo-jump','left') + '</div>' : '') +
    (showDeparture ? '<p class="trip-departure-note trip-map-departure" id="map-departure">' + esc(leaveNote) + '</p>' : '') +
    '<div class="map-wrap' + (options.zoom ? ' enlarged' : '') + '">' +
    streetMap(board, state, choosingRoad ? actions : [], options.busy, options.feedback, traveled, day || 'tutorial', mapGuide, pickupsOpen, Boolean(showDeparture), locatedStop) + '</div>' +
    '<div class="trip-map-foot"><div class="trip-key">' +
    (choosingRoad ? '<span><i class="key-open"></i>Drive here</span>' : '') +
    (board.parcels.some((_,i) => state.status[i] === WAITING) ? '<span class="key-pickup">' + icon('box') + 'Pick up</span>' : '') +
    (state.status.includes(CARRIED) ? '<span class="key-drop">' + icon('flag') + 'Drop-off</span>' : '') +
    (actions.some(([kind]) => kind === 'pick') ? '<span class="key-prospect">' + icon('flag') + 'If loaded</span>' : '') +
    (board.fuel?.stations.length ? '<span class="key-fuel">' + icon('fuel') + 'Fuel station</span>' : '') +
    (traveled.length ? '<span><i class="key-driven" aria-hidden="true"></i>Already driven</span>' : '') + '</div>' +
    '<details class="trip-map-guide" id="map-guide"><summary>Map key</summary><div class="trip-key-list">' +
    '<span>' + icon('road') + 'Road numbers show gallons of fuel needed to drive. Loading or unloading costs 1 gal.</span>' +
    '<span>' + icon('arrow') + 'Arrows show which way you can drive.</span>' +
    (choosingRoad ? '<span>' + icon('box') + 'A parcel letter with $0 marks a choice that leaves it unpaid. The ≤ sign marks its maximum remaining payment.</span>' : '') +
    (mapGuide?.legs.length ? '<span>' + icon('road') + 'Blue dashes mark your route to ' + esc(mapGuide.address) + '.</span>' : '') +
    '<span>' + icon('box') + 'The number beside a box shows how many parcels are waiting.</span>' +
    '<span>' + icon('flag') + 'A solid flag marks a parcel aboard. A dashed badge marks an address you could deliver to by loading here.</span>' +
    (board.fuel?.stations.length ? '<span>' + icon('fuel') + 'Drive to a pump to refuel.</span>' : '') +
    (board.parcels.some(p => p.recovery) ? '<span>' + icon('reset') + 'Alternate drop for a smaller payment</span>' : '') +
    '</div></details></div>' + (state.terminal ? '' : signals(board, state)) + '</section>'
}

// A road can still be open when all the remaining jobs are behind the van.
function noDeliveryReason(board, state) {
  const stops = connectedStops(streetNavigator(board).roads,state.node)
  const carried = board.parcels.filter((_,i) => state.status[i] === CARRIED)
  if (!carried.length && !board.parcels.some((p,i) => state.status[i] === WAITING && stops.has(p.origin))) {
    return 'Your van is empty. No pickups are reachable from ' + state.node + '.'
  }
  if (carried.length && carried.every(p => !stops.has(p.drop) && !stops.has(p.recovery))) {
    const addresses = [...new Set(carried.flatMap(p => p.recovery ? [p.drop,p.recovery] : [p.drop]))]
    return 'No one-way route from ' + state.node + ' reaches ' + addresses.join(' or ') + '.'
  }
  return 'No remaining delivery from ' + state.node + ' can pay with the open roads and ' + gallons(tankLeft(board,state)) + ' left.'
}

export function finishReason(run) {
  const {board,state} = run
  if (tankLeft(board,state) <= 0) {
    const unload = board.parcels.filter((p,i) => state.status[i] === CARRIED && (state.node === p.drop || state.node === p.recovery))
    return 'Your tank is empty at ' + state.node + '.' + (unload.length ? ' Unloading ' + unload.map(p => p.id).join(' and ') + ' needed 1 gal.' : '')
  }
  if (!board.edges.some(e => e.src === state.node)) return state.node + ' is the end of the road.'
  if (state.status.every(s => s === DELIVERED || s === RECOVERED)) return 'Every parcel has been delivered.'
  if (settleTurn(board,{...state,terminal:false}).state.terminal) return noDeliveryReason(board,state)
  return 'You ended your shift at ' + state.node + '.'
}

export function finishBanner(run, phase, feedback) {
  const {board,state} = run
  const driving = phase === 'driving'
  const handed = driving ? [] : lastHandoff(run,feedback)
  const paid = handed.length > 0
  const title = driving ? 'Driving to ' + state.node : paid ? 'Delivered to ' + state.node + '!' : 'Shift complete'
  const detail = driving ? (feedback?.from ? 'From ' + feedback.from.node : '') : paid ?
    '+' + money(deliveryGain(board,state.node,handed)) + ' for ' + (handed.length === 1 ? 'parcel ' : 'parcels ') + handed.join(' and ') : finishReason(run)
  return '<section class="trip-finish-banner' + (paid ? ' is-paid' : '') + '" data-phase="' + phase +
    '" aria-labelledby="finish-heading" tabindex="-1"><div class="trip-finish-message"><span class="trip-finish-mark">' +
    icon(driving ? 'van' : paid ? 'check' : 'flag') + '</span><div><h2 id="finish-heading">' + esc(title) +
    '</h2>' + (detail ? '<p>' + esc(detail) + '</p>' : '') + (paid ? '<p class="trip-end-reason">' + esc(finishReason(run)) + '</p>' : '') + '</div></div>' +
    (driving ? '' : '<div class="trip-finish-instruments">' + instruments(run) + '</div>' +
      btn('view-results','View results','button primary','arrow')) + '</section>'
}

function finishStage(run, options, traveled) {
  const {board,state,day} = run
  // The banner describes the trip while the van is moving. This same
  // read-only map stays mounted when the arrival message replaces it.
  return '<div class="trip-finish-stage">' + cargoRack(run,options) + '<div class="trip-board" aria-hidden="true">' +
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
    ranked:'Your delivery earnings are recorded in the daily standings.',
    fuel:'Your balance is delivery payments minus fuel purchases.',
    tutorial:points ? 'Training complete. You can take on today’s city or replay this route.' :
      'Drive A to Exchange to earn your first $100.',
    bonus:'These earnings count for this remix run only.',
    author: points ? 'Publish the remix with this route as your demonstration.' : 'Complete a delivery to publish your remix.',
    practice:'Your official standing stays the same.'
  }[mode]
  let buttons
  if (mode === 'ranked') buttons = link('#practice/' + day, 'Try another route', 'button primary', 'reset') + link('#standings/' + day, 'Standings', 'button outline', 'trophy')
  else if (mode === 'fuel') buttons = btn('restart','Drive again','button primary','reset') + link('#daily','Daily dispatch','button outline','arrow')
  else if (mode === 'author') buttons = (points ? btn('publish', 'Publish remix', 'button primary', 'check') : '') + btn('restart', 'Drive again', 'button outline', 'reset')
  else if (mode === 'tutorial') {
    const replay = btn('restart', 'Replay tutorial', points ? 'button outline' : 'button primary', 'reset')
    const daily = link('#daily', 'Daily dispatch', points ? 'button primary' : 'button outline', 'arrow')
    buttons = points ? daily + replay : replay + daily
  } else buttons = btn('restart', 'Try another route', 'button primary', 'reset') + link('#archive', 'Archive', 'button outline', 'archive')
  if ((mode === 'practice' || mode === 'ranked') && !board.fuel)
    buttons += link('#fuel/' + day,'Try with fuel stops','button outline','fuel')
  return '<section class="receipt trip-receipt" aria-label="Shift receipt"><div class="trip-result"><span class="trip-kicker">' + icon('flag') + 'Shift complete</span><h2>' + money(points) + ' <span>earned</span></h2>' +
    '<p class="trip-result-reason">' + esc(reason) + '</p>' +
    (payment ? '<p class="trip-result-paid">' + icon('flag') + esc(payment) + '</p>' : '') +
    '<p>' + note + '</p><div class="receipt-links">' + buttons + '</div></div><div class="trip-stub"><h3>Delivery receipt</h3><div class="trip-stub-meta"><span>' + esc(state.node) + '</span><span>' + tankLeft(board,state) + ' / ' + gallons(board.H) + ' left</span></div>' +
    (delivered.length ? '<ul>' + delivered.map(p => {
      const recovered = state.status[board.parcels.indexOf(p)] === RECOVERED
      return '<li><b>' + esc(p.id) + '</b><span>' + esc(recovered ? p.recovery : p.drop) + (recovered ? ' · alternate address' : '') + '</span><strong>+' + money(recovered ? p.partial : p.value) + '</strong></li>'
    }).join('') + '</ul>' : '<p>No packages delivered.</p>') +
    (onboard.length ? '<p class="trip-unpaid">Still aboard · ' + onboard.map(p => esc(p.id) + ' for ' + esc(p.drop)).join(', ') + ' · $0</p>' : '') +
    (board.fuel ? '<p class="trip-fuel-bill">' + icon('fuel') + 'Fuel bought · ' + gallons(state.bought) + ' × ' + money(board.fuel.price) + ' <b>−' + money(state.bought * board.fuel.price) + '</b></p>' : '') +
    '<div class="trip-stub-total"><span>' + delivered.length + (delivered.length === 1 ? ' delivery' : ' deliveries') + '</span><b>' + money(points) + '</b></div></div></section>'
}

export function transitMap(run, feedback) {
  const {board,state,day} = run
  // The animation needs its destination, while the street badges still
  // belong to the cargo that left the previous stop.
  const moving = {...feedback.from,node:state.node}
  const traveled = drivenRoads(board.start,run.actions.slice(0,run.actions.length - feedback.actions.length))
  return streetMap(board,moving,[],true,feedback,traveled,day || 'tutorial')
}

function shiftBoard(run,options) {
  const {board,state} = run
  const actions = turnChoices(board,state)
  const traveled = drivenRoads(board.start, run.actions)
  if (state.terminal && (options.finishPhase === 'driving' || options.finishPhase === 'arrived')) return finishStage(run,options,traveled)
  const cargo = board.parcels.filter((_, i) => state.status[i] === CARRIED)
  const guide = deliveryGuide(run,cargo)
  const log = run.log.length ? '<details class="trip-document" id="route-log"><summary>' + icon('road') + 'Recent moves</summary><ol class="trip-log" start="' + (run.log.length - Math.min(8, run.log.length) + 1) + '">' +
    run.log.slice(-8).map(entry => '<li>' + esc(entry) + '</li>').join('') + '</ol></details>' : ''
  const documents = '<div class="trip-documents">' + manifest(board, state) + roadDetails(board, traveled) + log + '</div>'
  if (state.terminal) return receipt(run,score(board,state),options.feedback) + '<details class="trip-review" id="route-review"><summary>' +
    icon('road') + 'Review your final map</summary>' + mapPanel(run,actions,{...options,feedback:null},traveled,guide) + '</details>' + documents
  const picks = actions.map((action,index) => ({action,index})).filter(({action}) => action[0] === 'pick')
  const drops = actions.filter(([kind]) => kind === 'drop')
  const hasDrive = actions.some(([kind]) => kind === 'move')
  const waiting = board.parcels.filter((p,i) => p.origin === state.node && state.status[i] === WAITING)
  const groups = pickupGroups(board,picks)
  if (groups.length === 1 || run.pickupsOpen) {
    const {roads} = streetNavigator(board)
    for (const group of groups) group.outlook = pickupOutlook(board,state,group.parcel,roads)
  }
  const leaveNote = hasDrive ? departureNote(state.node,waiting.map(p => p.id),drops,cargo.length === 2,groups) :
    waiting.length && cargo.length === 2 ? 'Van full. A delivery frees a slot for the waiting cargo.' : ''
  const selected = groups.find(group => group.parcel.id === run.offerGuide?.id)
  const journey = selected?.outlook?.[run.offerGuide?.kind]
  const mapGuide = journey ? {offer:true, parcelIds:selected.rows.map(({action}) => action[1]), address:selected.parcel[run.offerGuide.kind], legs:drivenRoads(state.node,journey.actions)} : guide
  return '<div class="trip-playfield' + (picks.length || drops.length ? ' at-cargo-stop' : '') + '"><div class="trip-driver">' +
    controls(run,actions,cargo,options,guide,groups,leaveNote) + '</div><div class="trip-map-column">' +
    mapPanel(run,actions,options,traveled,mapGuide,leaveNote) + documents + '</div></div>'
}

export function shiftView(run, options = {}) {
  const {mode,day} = run
  return '<div class="page shift-page trip"><header class="trip-title"><h1>' + esc(modes[mode]) + '</h1><div>' +
    (day ? '<span class="trip-date"><time datetime="' + esc(day) + '">' + esc(dateLabel(day, true)) + '</time>' +
      (run.difficulty ? ' · ' + esc(difficultyName(run.difficulty)) : '') + '</span>' : '') +
    (mode === 'ranked' ? '<span class="trip-ranked">Official attempt</span>' : mode === 'tutorial' ? '<span class="trip-practice">Practice shift</span>' : '') + '</div></header>' +
    (mode === 'bonus' || mode === 'author' ? '<div class="edit-note">' + icon('layers') + '<div>' + esc(run.editLabel) + (mode === 'bonus' ? '<small>By ' + esc(run.author) + ' · Remix ID <code>' + esc(run.editId) + '</code></small>' : '') + '</div></div>' : '') +
    (options.notice ? '<div class="notice" role="alert">' + esc(options.notice) + '</div>' : '') +
    shiftBoard(run,options) + '</div>'
}
