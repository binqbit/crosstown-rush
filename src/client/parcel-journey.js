import {CARRIED, DELIVERED, RECOVERED, fuelLeft, fuelOffer, legalActions} from '../game/rules.js'
import {firstGreen} from '../game/streets.js'
import {nextClosedCrossing, resolveTurn} from '../game/player-turn.js'
import {money} from './view.js'

// Follow a single parcel using the same moves, green lights and automatic
// handovers as the player. Other parcels already in the van can cost a tick.
function traceDelivery(board, start, parcel, address, roads, prefix, arrival) {
  const index = board.parcels.indexOf(parcel)
  const paid = address === parcel.drop ? DELIVERED : RECOVERED
  const pending = []
  const fewestHandoffs = new Map()
  let best = null

  function visit(state, actions, arrived, handoffs) {
    if (state.node === address && (state.status[index] === paid || fuelLeft(board,state) > 0)) {
      const automatic = state.status[index] === paid
      if (!automatic && (state.terminal || state.status[index] !== CARRIED)) return
      const paidAt = automatic ? state.t : state.t + 1
      const bought = (state.bought || 0) - (start.bought || 0)
      if (best && best.paidAt < paidAt) return
      const previousBought = best?.bought || 0
      if (best?.paidAt === paidAt && (previousBought < bought ||
        (previousBought === bought && best.handoffs.length <= handoffs.length))) return
      const manual = automatic ? null : resolveTurn(board,state,['drop',parcel.id])
      const steps = manual ? [...actions,...manual.actions] : actions
      const nodes = [start.node,...steps.filter(([kind]) => kind === 'move').map(([,dst]) => dst)]
      best = {nodes, end:arrived, paidAt, actions:steps, automatic, handoffs}
      if (board.fuel) {
        best.bought = bought
        best.remaining = fuelLeft(board,manual?.state || state)
        best.fills = new Map()
        let node = start.node
        for (const [action,value] of steps) {
          if (action === 'move') node = value
          if (action === 'refuel') best.fills.set(node,(best.fills.get(node) || 0) + Number(value))
        }
      }
      return
    }
    if (state.terminal || state.status[index] !== CARRIED) return
    const key = JSON.stringify([state.node,state.t,state.status,state.bought])
    if (handoffs.length >= (fewestHandoffs.get(key) ?? Infinity)) return
    fewestHandoffs.set(key,handoffs.length)
    pending.push({state,actions,handoffs})
  }

  visit(start,prefix,arrival,[])
  while (pending.length) {
    pending.sort((a,b) => b.state.t - a.state.t)
    const {state,actions,handoffs} = pending.pop()
    if (best && state.t > best.paidAt) break
    // Repeated one-gallon purchases explore all affordable fills at a fixed
    // price. A forecast later combines adjacent purchases at the same pump.
    if (fuelOffer(board,state) > 0) {
      const turn = resolveTurn(board,state,['refuel','1'])
      visit(turn.state,[...actions,...turn.actions],state.t,handoffs)
    }
    for (const edge of roads.get(state.node)) {
      const arrive = state.t + edge.cost
      if (edge.cost > fuelLeft(board,state) || arrive >= board.H || (best && arrive >= best.paidAt) || firstGreen(edge,state.t) !== state.t) continue
      const turn = resolveTurn(board,state,['move',edge.dst])
      visit(turn.state,[...actions,...turn.actions],arrive,handoffs)
    }
    if (nextClosedCrossing(board,state)) {
      const turn = resolveTurn(board,state,['wait-green'])
      visit(turn.state,[...actions,...turn.actions],turn.state.t,handoffs)
    }
    // A smaller payout for the other box can use a tick before a green
    // light and save an unloading tick after the crossing.
    for (const [i,other] of board.parcels.entries()) {
      if (i === index || state.status[i] !== CARRIED || other.recovery !== state.node || !fuelLeft(board,state)) continue
      const turn = resolveTurn(board,state,['drop',other.id])
      visit(turn.state,[...actions,...turn.actions],turn.state.t,[...handoffs,{id:other.id,node:state.node}])
    }
  }
  return best
}

export function parcelJourney(board, start, parcel, address, roads) {
  if (!address || start.terminal || start.status[board.parcels.indexOf(parcel)] !== CARRIED) return null
  // The rack, route list and pump all quote the same immutable position.
  let states = journeyCache.get(board)
  if (!states) { states = new WeakMap(); journeyCache.set(board,states) }
  let quotes = states.get(start)
  if (!quotes) { quotes = new Map(); states.set(start,quotes) }
  const key = JSON.stringify([parcel.id,address])
  if (!quotes.has(key)) quotes.set(key,traceDelivery(board,start,parcel,address,roads,[],start.t))
  return quotes.get(key)
}
const journeyCache = new WeakMap()

// Evaluate the parcel on its own, using the other cargo actually aboard.
// Different parcels' best payments can require mutually exclusive roads.
function bestPayment(board, state, parcel, navigator) {
  if (state.terminal) return 0
  const reachable = navigator.travel(state.node,state.t)
  if (reachable.has(parcel.drop) && parcelJourney(board,state,parcel,parcel.drop,navigator.roads)) return parcel.value
  if (reachable.has(parcel.recovery) && parcelJourney(board,state,parcel,parcel.recovery,navigator.roads)) return parcel.partial
  return 0
}

export function cargoConsequences(board, before, after, navigator) {
  const warnings = []
  for (const [index,parcel] of board.parcels.entries()) {
    if (before.status[index] !== CARRIED || after.status[index] === DELIVERED) continue
    const paid = after.status[index] === RECOVERED
    const amount = paid ? parcel.partial : bestPayment(board,after,parcel,navigator)
    if (amount === parcel.value || amount >= bestPayment(board,before,parcel,navigator)) continue
    const message = amount === 0 ? parcel.id + ' for ' + parcel.drop + ' would earn $0.' :
      paid ? parcel.id + ' would settle for ' + money(amount) + ' here instead of ' + money(parcel.value) + '.' :
      parcel.id + ' could only earn ' + money(amount) + ' at ' + parcel.recovery + '.'
    warnings.push({id:parcel.id,amount,message})
  }
  return warnings
}

export function pickupOutlook(board, state, parcel, roads) {
  const offered = legalActions(board,state).some(([kind,id]) => kind === 'pick' && id === parcel.id)
  if (!offered) return {drop:null, recovery:null}
  const pickup = resolveTurn(board,state,['pick',parcel.id])
  const journey = address => address ?
    traceDelivery(board,pickup.state,parcel,address,roads,pickup.actions,state.t + 1) : null
  return {drop:journey(parcel.drop), recovery:journey(parcel.recovery)}
}
