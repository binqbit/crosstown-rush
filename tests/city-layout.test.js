import test from 'node:test'
import assert from 'node:assert/strict'
import season from '../src/content/season.json' with {type:'json'}
import {tutorial} from '../src/game/tutorial.js'
import {cityStreets} from '../src/client/city-layout.js'

test('day and topology fix the city; replay, reserialization and remix prices preserve it', () => {
  const date = '2026-11-24'
  const old = cityStreets(tutorial, false, date)
  const edit = structuredClone(tutorial)
  edit.edges[0].cost++
  edit.parcels[1].origin = 'Exchange'
  edit.edges.reverse()
  edit.nodes.reverse()
  const other = cityStreets(edit, false, date)
  assert.equal(old.seed, other.seed)
  assert.deepEqual(old.points, other.points)
  assert.deepEqual(old.roads.map(r=>r.path), other.roads.map(r=>r.path))
  assert.notDeepEqual(cityStreets(tutorial, false, '2026-11-25').points, old.points)
  assert.equal(cityStreets(tutorial, true, date).seed, old.seed)
})

test('reciprocal roads have separate physical lanes with their own direction', () => {
  const board = {start:'East',nodes:['East','West'],edges:[{src:'East',dst:'West'},{src:'West',dst:'East'}]}
  const {points,roads} = cityStreets(board,false,'two-way')
  const [a,b] = roads.map(r=>r.sample(.5))
  assert.ok(Math.hypot(a[0]-b[0],a[1]-b[1])>15)
  for (const road of roads) {
    assert.deepEqual(road.sample(0),points[road.edge.src])
    assert.deepEqual(road.sample(1),points[road.edge.dst])
  }
})

test('season roads reach their endpoints without passing through unrelated stops', () => {
  for (const [day, pair] of Object.entries(season.days)) {
    for (const pack of Object.values(pair).filter(Boolean)) for (const narrow of [false,true]) {
      const {width,height,points,roads} = cityStreets(pack.board,narrow,day)
      assert.equal(roads.length,pack.board.edges.length)
      assert.equal(new Set(Object.values(points).map(p=>p.join(','))).size,pack.board.nodes.length)
      for (const road of roads) {
        const {src,dst}=road.edge
        assert.deepEqual(road.sample(0),points[src])
        assert.deepEqual(road.sample(1),points[dst])
        for(let i=1;i<40;i++) {
          const [x,y]=road.sample(i/40)
          assert.ok(x>=0 && x<=width && y>=0 && y<=height)
          for(const [node,[sx,sy]] of Object.entries(points)) {
            if(node!==src && node!==dst)assert.ok(Math.hypot(x-sx,y-sy)>17,day+' '+src+' to '+dst+' crosses '+node)
          }
        }
      }
    }
  }
})

test('a crossing without a stop gets a bridge on exactly one road', () => {
  // Every drawing of K3,3 requires a crossing, irrespective of the city seed.
  const west = ['A','B','C'], east = ['D','E','F']
  const board = {start:'A',nodes:[...west,...east],edges:west.flatMap(src=>east.map(dst=>({src,dst})))}
  for (const narrow of [true,false]) {
    const {points,roads} = cityStreets(board,narrow,'crossing')
    const bridges = roads.flatMap(road=>road.bridges)
    assert.ok(bridges.length>0)
    for (const [i,bridge] of bridges.entries()) {
      const [x,y] = bridge.center
      assert.ok(Object.values(points).every(([sx,sy])=>Math.hypot(x-sx,y-sy)>17))
      assert.ok(bridges.slice(i+1).every(({center})=>Math.hypot(center[0]-x,center[1]-y)>.1))
    }
  }
})
