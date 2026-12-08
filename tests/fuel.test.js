import test from 'node:test';
import assert from 'node:assert/strict';
import {applyAction, fuelLeft, fuelOffer, initialState, legalActions, maxRouteLength, replay, score, validateBoard} from '../src/game/rules.js';
import {nextClosedCrossing, replayTurns, resolveTurn, settleTurn} from '../src/game/player-turn.js';

const edge = (src,dst,cost,windows = []) => ({src,dst,cost,windows});
const parcel = (id,origin,drop,value) => ({id,origin,drop,value,recovery:null,partial:0});
const board = {
  start:'Depot', H:7, nodes:['Depot','Pump','Square','Bridge','Port'],
  fuel:{initial:2, price:2, stations:['Pump']},
  edges:[edge('Depot','Pump',1),edge('Pump','Square',1),edge('Square','Bridge',1),edge('Bridge','Port',1)],
  parcels:[parcel('A','Depot','Pump',15),parcel('B','Pump','Port',20)],
};

test('fuel contracts accept positive integer prices, a partial tank and unique station addresses', () => {
  assert.equal(validateBoard(board),board);
  for (const fuel of [null,{...board.fuel,stations:[]},{...board.fuel,stations:['Missing']},
    {...board.fuel,stations:['Pump','Pump']},{...board.fuel,price:0},{...board.fuel,price:1.5},
    {...board.fuel,initial:0},{...board.fuel,initial:board.H}]) {
    assert.throws(() => validateBoard({...board,fuel}),/fuel supply/);
  }
});

test('buying whole gallons spends earned money, preserves the crossing clock and replays every purchase', () => {
  const start = initialState(board);
  assert.equal(fuelLeft(board,start),2);
  assert.equal(fuelOffer(board,start),0);
  const atPump = resolveTurn(board,start,['move','Pump']);
  assert.deepEqual(atPump.actions,[['move','Pump'],['drop','A']]);
  assert.equal(fuelLeft(board,atPump.state),0);
  assert.equal(atPump.state.terminal,false);
  assert.deepEqual(legalActions(board,atPump.state),[
    ['refuel','1'],['refuel','2'],['refuel','3'],['refuel','4'],['refuel','5'],['finish'],
  ]);
  for (const amount of ['0','6','-1','1.5','01','1e0',1]) {
    assert.throws(() => applyAction(board,atPump.state,['refuel',amount]));
  }
  const once = applyAction(board,atPump.state,['refuel','1']);
  assert.equal(once.t,atPump.state.t);
  assert.equal(fuelLeft(board,once),1);
  assert.equal(score(board,once),13);
  assert.equal(fuelOffer(board,once),4);
  assert.equal(score(board,atPump.state),15);
  const route = [...atPump.actions,...Array.from({length:5},() => ['refuel','1']),['pick','B'],
    ['move','Square'],['move','Bridge'],['move','Port'],['drop','B']];
  assert.ok(route.length > board.H + 1);
  const finished = replayTurns(board,route);
  assert.deepEqual(finished,replay(board,route));
  assert.equal(finished.bought,5);
  assert.equal(finished.t,7);
  assert.equal(fuelLeft(board,finished),0);
  assert.equal(score(board,finished),25);
  assert.equal(finished.terminal,true);
  assert.throws(() => replayTurns(board,Array(maxRouteLength(board) + 1).fill(['refuel','1'])),/length/);
});

test('the last gallon may reach a pump before or after a pickup, including a delivery at the pump itself', () => {
  const city = {
    ...board,H:12,fuel:{initial:5,price:3,stations:['Pump']},
    nodes:['Depot','Earn','Pickup','Pump','Port'],
    edges:[edge('Depot','Earn',1),edge('Earn','Pickup',1),edge('Pickup','Pump',1),edge('Pump','Port',2)],
    parcels:[parcel('A','Depot','Earn',9),parcel('B','Pickup','Port',12)],
  };
  const prefix = [['move','Earn'],['drop','A'],['move','Pickup'],['pick','B'],['move','Pump']];
  const dry = replayTurns(city,prefix);
  assert.equal(fuelLeft(city,dry),0);
  assert.equal(fuelOffer(city,dry),3);
  assert.throws(() => resolveTurn(city,dry,['move','Port']));
  const paid = replayTurns(city,[...prefix,['refuel','3'],['move','Port'],['drop','B']]);
  assert.equal(score(city,paid),12);
  assert.equal(paid.terminal,true);
  const atPump = {...city,parcels:[city.parcels[0],parcel('B','Pickup','Pump',12)]};
  const awaitingFuel = replayTurns(atPump,prefix);
  assert.equal(awaitingFuel.status[1],1);
  assert.deepEqual(resolveTurn(atPump,awaitingFuel,['refuel','1']).actions.slice(0,2),[['refuel','1'],['drop','B']]);
  const noCash = {...city,parcels:[parcel('A','Depot','Earn',8),city.parcels[1]]};
  assert.equal(resolveTurn(noCash,initialState(noCash),['move','Earn']).state.terminal,true);
  const detour = {...city,
    edges:[edge('Depot','Earn',1),edge('Earn','Pickup',1),edge('Earn','Pump',3),edge('Pump','Pickup',1),edge('Pickup','Port',2)],
    parcels:[parcel('A','Depot','Earn',15),city.parcels[1]],
  };
  assert.deepEqual(settleTurn(detour,initialState(detour)).actions,[]);
  const detourPaid = replayTurns(detour,[['move','Earn'],['drop','A'],['move','Pump'],['refuel','5'],
    ['move','Pickup'],['pick','B'],['move','Port'],['drop','B']]);
  assert.equal(detourPaid.status[1],2);
});

test('red lights consume fuel for the wait and require enough to enter the crossing', () => {
  const city = {...board,H:9,fuel:{initial:3,price:2,stations:['Pump']},
    edges:[edge('Depot','Pump',1),edge('Pump','Port',2,[[5,7]])]};
  const parked = replayTurns(city,[['move','Pump'],['drop','A'],['pick','B']]);
  assert.equal(fuelLeft(city,parked),0);
  assert.equal(nextClosedCrossing(city,parked),null);
  const refilled = applyAction(city,parked,['refuel','5']);
  assert.equal(nextClosedCrossing(city,refilled).opens,5);
  const wait = resolveTurn(city,refilled,['wait-green']);
  assert.deepEqual(wait.actions,[['wait'],['wait']]);
  assert.equal(fuelLeft(city,wait.state),3);
  const finish = resolveTurn(city,wait.state,['move','Port']);
  assert.equal(finish.state.status[1],2);
  assert.equal(finish.state.terminal,true);
});
