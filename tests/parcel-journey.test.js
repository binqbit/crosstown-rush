import test from 'node:test'
import assert from 'node:assert/strict'
import {cargoConsequences, parcelJourney, pickupOutlook} from '../src/client/parcel-journey.js'
import {DELIVERED, RECOVERED, initialState, score} from '../src/game/rules.js'
import {replayTurns, resolveTurn} from '../src/game/player-turn.js'
import {streetNavigator} from '../src/game/streets.js'
import {tutorial} from '../src/game/tutorial.js'
import {fuelRoute} from '../src/game/fuel-route.js'

const marketTrip = [['move','Market']]

test('a fuel preview quotes the exact pump purchase needed for a shared handoff', () => {
  const board = fuelRoute(tutorial)
  const actions = [['move','Market'],['move','Exchange'],['drop','A'],['pick','C'],['pick','D']]
  const start = replayTurns(board,actions)
  const roads = streetNavigator(board).roads
  for (const [address,bought,payment] of [['Harbor',15,270],['Shelter',13,154]]) {
    const quote = parcelJourney(board,start,board.parcels[2],address,roads)
    assert.deepEqual([...quote.fills],[['Exchange',bought]])
    assert.equal(quote.remaining,0)
    const end = replayTurns(board,[...actions,...quote.actions])
    assert.equal(end.bought,bought)
    assert.equal(score(board,end),payment)
  }
  assert.equal(start.bought,0)
})

test('the fork warns about the other box even when a road pays or the shift continues', () => {
  const navigator = streetNavigator(tutorial)
  const fork = [...marketTrip,['pick','B'],['move','Exchange'],['pick','C']].reduce(
    (state,action) => resolveTurn(tutorial,state,action).state,initialState(tutorial))
  const library = resolveTurn(tutorial,fork,['move','Library']).state
  const bridge = resolveTurn(tutorial,fork,['move','Bridge']).state
  const loss = (before,after) => cargoConsequences(tutorial,before,after,navigator).map(({id,amount}) => [id,amount])
  assert.deepEqual(loss(fork,library),[['C',0]])
  assert.deepEqual(loss(fork,bridge),[['B',0]])
  assert.deepEqual(loss(bridge,resolveTurn(tutorial,bridge,['move','Shelter']).state),[['C',40]])
  assert.deepEqual(loss(bridge,resolveTurn(tutorial,bridge,['move','Harbor']).state),[])
})

test('loading before the last green can reduce the value of a parcel already aboard', () => {
  const board = structuredClone(tutorial)
  board.edges.find(edge => edge.dst === 'Harbor').windows = [[0,25]]
  const exchange = [...marketTrip,['move','Exchange'],['pick','C']].reduce(
    (state,action) => resolveTurn(board,state,action).state,initialState(board))
  const loaded = resolveTurn(board,exchange,['pick','D']).state
  const warnings = cargoConsequences(board,exchange,loaded,streetNavigator(board))
  assert.deepEqual(warnings.map(({id,amount}) => [id,amount]),[['C',40]])
})

test('pickup outlook includes loading, the other parcel handed over en route and the actual delivery', () => {
  const market = replayTurns(tutorial,marketTrip)
  const roads = streetNavigator(tutorial).roads
  const parcel = tutorial.parcels[1]
  const {drop,recovery} = pickupOutlook(tutorial,market,parcel,roads)
  assert.deepEqual(drop.nodes,['Market','Exchange','Library'])
  assert.deepEqual(drop.actions,[['pick','B'],['move','Exchange'],['drop','A'],['move','Library'],['drop','B'],['finish']])
  assert.deepEqual([drop.end,drop.paidAt,drop.automatic,recovery],[29,30,true,null])
  assert.equal(replayTurns(tutorial,[...marketTrip,...drop.actions]).status[1],DELIVERED)
  const loaded = resolveTurn(tutorial,market,['pick','B']).state
  assert.deepEqual(parcelJourney(tutorial,loaded,parcel,'Library',roads),{...drop,actions:drop.actions.slice(1)})
})

test('full and alternate previews follow different roads, green windows and handovers', () => {
  const board = structuredClone(tutorial)
  board.edges.find(road => road.dst === 'Harbor').windows = [[26,27]]
  board.edges.push({src:'Shelter',dst:'Harbor',cost:1,windows:[]})
  // The Shelter shortcut makes the alternate optional. Make the direct
  // crossing faster so the full-payment example really uses the light.
  board.edges.find(road => road.src === 'Bridge' && road.dst === 'Harbor').cost = 6
  const prefix = [...marketTrip,['move','Exchange'],['drop','A']]
  const exchange = replayTurns(board,prefix)
  const roads = streetNavigator(board).roads
  const parcel = board.parcels[2]
  const {drop,recovery} = pickupOutlook(board,exchange,parcel,roads)
  assert.deepEqual(drop.nodes,['Exchange','Bridge','Harbor'])
  assert.deepEqual(drop.actions,[['pick','C'],['move','Bridge'],['wait'],['wait'],['move','Harbor'],['drop','C'],['finish']])
  assert.equal(drop.paidAt,33)
  assert.deepEqual(recovery.nodes,['Exchange','Bridge','Shelter'])
  assert.deepEqual(recovery.actions,[['pick','C'],['move','Bridge'],['move','Shelter'],['drop','C'],['finish']])
  assert.deepEqual([recovery.end,recovery.paidAt,recovery.automatic],[35,36,false])
  assert.equal(replayTurns(board,[...prefix,...drop.actions]).status[2],DELIVERED)
  assert.equal(replayTurns(board,[...prefix,...recovery.actions]).status[2],RECOVERED)
})

test('a payment during the pickup turn counts even when it ends the shift at the origin', () => {
  const board = structuredClone(tutorial)
  board.H = 7
  board.parcels[1].drop = 'Market'
  const market = replayTurns(board,marketTrip)
  const parcel = board.parcels[1]
  const {drop} = pickupOutlook(board,market,parcel,streetNavigator(board).roads)
  assert.deepEqual(drop,{nodes:['Market'],end:6,paidAt:7,actions:[['pick','B'],['drop','B']],automatic:true,handoffs:[]})
  assert.equal(replayTurns(board,[...marketTrip,...drop.actions]).terminal,true)
})

test('a recovery at the pickup stop can be accepted immediately or passed for full pay', () => {
  const board = structuredClone(tutorial)
  const parcel = board.parcels[1]
  Object.assign(parcel,{recovery:'Market',partial:40})
  const market = replayTurns(board,marketTrip)
  const {drop,recovery} = pickupOutlook(board,market,parcel,streetNavigator(board).roads)
  assert.deepEqual(recovery,{nodes:['Market'],end:6,paidAt:7,actions:[['pick','B'],['drop','B']],automatic:false,handoffs:[]})
  assert.equal(replayTurns(board,[...marketTrip,...drop.actions]).status[1],DELIVERED)
  assert.equal(replayTurns(board,[...marketTrip,...recovery.actions]).status[1],RECOVERED)
  board.H = 15
  const final = pickupOutlook(board,market,parcel,streetNavigator(board).roads)
  assert.equal(final.drop,null)
  assert.deepEqual(final.recovery.actions,[['pick','B'],['drop','B'],['finish']])
  assert.equal(final.recovery.automatic,true)
})

test('a route needs time for handover and a pickup that ends the run cannot promise a payment', () => {
  const board = structuredClone(tutorial)
  const parcel = board.parcels[1]
  const market = replayTurns(board,marketTrip)
  const roads = streetNavigator(board).roads
  board.H = 30
  assert.equal(pickupOutlook(board,market,parcel,roads).drop.paidAt,30)
  board.H = 29
  assert.equal(pickupOutlook(board,market,parcel,roads).drop,null)
  board.H = 15
  assert.deepEqual(resolveTurn(board,market,['pick','B']).actions,[['pick','B'],['finish']])
  assert.deepEqual(pickupOutlook(board,market,parcel,roads),{drop:null,recovery:null})
  assert.deepEqual(pickupOutlook(board,initialState(board),parcel,roads),{drop:null,recovery:null})
})

test('taking a smaller payment while a light is red can leave the last tick for the chosen delivery', () => {
  const board = structuredClone(tutorial)
  Object.assign(board.parcels[0],{recovery:'Market',partial:40})
  board.edges.find(road => road.src === 'Market').windows = [[10,12]]
  board.H = 33
  const roads = streetNavigator(board).roads
  const market = replayTurns(board,marketTrip)
  const pickup = pickupOutlook(board,market,board.parcels[1],roads)
  assert.deepEqual(pickup.drop.handoffs,[{id:'A',node:'Market'}])
  assert.deepEqual(pickup.drop.actions,[
    ['pick','B'],['drop','A'],['wait'],['wait'],['wait'],['move','Exchange'],['move','Library'],['drop','B']
  ])
  const paid = replayTurns(board,[...marketTrip,...pickup.drop.actions])
  assert.equal(pickup.drop.paidAt,33)
  assert.equal(paid.t,33)
  assert.deepEqual(paid.status.slice(0,2),[RECOVERED,DELIVERED])
  const loaded = resolveTurn(board,market,['pick','B']).state
  assert.deepEqual(parcelJourney(board,loaded,board.parcels[1],'Library',roads),{...pickup.drop,actions:pickup.drop.actions.slice(1)})

  // With no delay at Market, handing A over here or at Exchange takes
  // exactly one tick. The equally fast route keeps A for its full payout.
  board.edges.find(road => road.src === 'Market').windows = []
  const equal = pickupOutlook(board,market,board.parcels[1],roads).drop
  assert.deepEqual(equal.handoffs,[])
  const bothFull = replayTurns(board,[...marketTrip,...equal.actions])
  assert.equal(equal.paidAt,30)
  assert.deepEqual(bothFull.status.slice(0,2),[DELIVERED,DELIVERED])
})
