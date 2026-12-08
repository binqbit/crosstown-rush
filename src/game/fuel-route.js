import {streetNavigator} from './streets.js'

// The first paid address finances the pump. Leave at least one gallon there
// for the starter handoff, including any red light on the way to it.
export function fuelRoute(board) {
  if (board.fuel) return board
  const station = board.parcels[0].drop
  const arrival = streetNavigator(board).travel(board.start,0).get(station)
  if (!arrival) throw new Error('The fuel route needs a reachable first delivery.')
  const initial = Math.max(Math.ceil(board.H * .55),arrival.end + 1)
  if (initial >= board.H) throw new Error('The first delivery uses the entire fuel allowance on this map.')
  return {...board,fuel:{initial,price:2,stations:[station]}}
}
