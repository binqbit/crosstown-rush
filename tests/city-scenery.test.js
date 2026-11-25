import test from 'node:test';
import assert from 'node:assert/strict';
import {cityScenery} from '../src/client/city-scenery.js';

function town(seed, width) {
  const nodes = ['Depot', 'Market', 'Harbor'];
  const points = {Depot:[37, 43], Market:[width / 2, 180], Harbor:[width - 41, 65]};
  const roads = nodes.slice(1).map((dst,i) => {
    const src = nodes[i];
    const [ax,ay] = points[src], [bx,by] = points[dst];
    const cx = (ax + bx) / 2, cy = (ay + by) / 2 - 44;
    const sample = t => [(1-t)**2*ax + 2*t*(1-t)*cx + t**2*bx, (1-t)**2*ay + 2*t*(1-t)*cy + t**2*by];
    const [x,y] = sample(.5);
    return {edge:{src,dst},sample,path:`M${ax} ${ay} Q${cx} ${cy} ${bx} ${by}`, tag:{x,y,w:31}};
  });
  const labels = Object.fromEntries(nodes.map(node => [node, {rect:{x:points[node][0]-30,y:points[node][1]+8,w:60,h:32}}]));
  return {board:{nodes}, points, roads, labels, width, height:240, narrow:width===360, seed};
}

// Measure the actual emitted lot rectangles because those also enclose roof
// overhangs, shadows and the entire shared slab of multi-building blocks.
function lots(markup) {
  return [...markup.matchAll(/<use class="city-lot [^"]+" href="[^"]+" x="([^"]+)" y="([^"]+)" width="([^"]+)" height="([^"]+)"/g)]
    .map(([, x,y,w,h]) => ({x:+x,y:+y,w:+w,h:+h}));
}

test('the same map seed rebuilds the same self-contained modular town', () => {
  const plan = town(123456, 710);
  const original = cityScenery(plan).background;
  assert.equal(original, cityScenery(plan).background);
  assert.equal(original, cityScenery({...plan,board:{nodes:[...plan.board.nodes].reverse()}}).background);
  assert.ok(original.includes('class="city-waterfront"'));
  assert.ok(original.includes('class="city-lot city-courtyard"'));
  assert.ok(lots(original).length > 10);
  const ids = new Set([...original.matchAll(/<symbol id="([^"]+)"/g)].map(([, id]) => id));
  for (const [,id] of original.matchAll(/<use[^>]*href="#([^"]+)"/g)) assert.ok(ids.has(id));
  assert.doesNotMatch(original, /<image|NaN|undefined/);
  assert.notDeepEqual(lots(original),lots(cityScenery(town(98765,710)).background));
});

test('buildings and their courtyards clear the actual streets, tickets and stop signs', () => {
  for(const width of [360, 710]) for(const seed of [0, 1, 71, 17803]){
    const plan = town(seed,width);
    const footprints = lots(cityScenery(plan).background);
    assert.ok(footprints.length > 0);
    const signs = Object.values(plan.labels).map(label => label.rect);
    const prices = plan.roads.map(({tag}) => ({x:tag.x - tag.w/2, y:tag.y - 8, w:tag.w, h:16}));
    for (const [i,a] of footprints.entries()){
      assert.ok(a.x>=0 && a.y>=0 && a.x+a.w<=width+.15 && a.y+a.h<=plan.height+.15);
      for (const b of [...signs,...prices,...footprints.slice(i+1)]) {
        const dx=Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x);
        const dy=Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y);
        assert.ok(dx<=.15 || dy<=.15,'a lot overlaps another lot or a sign');
      }
      for(const road of plan.roads)for(let j=0;j<=100;j++){
        const [x,y]=road.sample(j/100);
        const dx=Math.max(a.x-x,x-a.x-a.w,0), dy=Math.max(a.y-y,y-a.y-a.h,0);
        assert.ok(Math.hypot(dx,dy)>=5.5,'a lot covers the roadway');
      }
    }
  }
});

test('town character is shared across viewports and each landmark belongs to its nearest address', () => {
  const themes = new Set();
  for (const seed of [0,1,2]) {
    const kinds = new Set();
    for (const width of [360,710]) {
      const plan = town(seed,width);
      const scene = cityScenery(plan).background;
      kinds.add(scene.match(/data-quarter="([^"]+)"/)[1]);
      const addresses = [...scene.matchAll(/<use class="city-lot city-(\w+) city-landmark"[^>]+ x="([^"]+)" y="([^"]+)" width="([^"]+)" height="([^"]+)" data-landmark="([^"]+)"/g)];
      assert.equal(addresses.length,plan.board.nodes.length);
      for (const [,piece,left,top,w,h,address] of addresses) {
        assert.equal(piece,{Depot:'depot',Market:'bazaar',Harbor:'wharf'}[address]);
        const x=+left+(+w)/2, y=+top+(+h)/2;
        const [ax,ay]=plan.points[address];
        for (const [px,py] of Object.values(plan.points)) {
          assert.ok(Math.hypot(ax-x,ay-y)<=Math.hypot(px-x,py-y)+.15);
        }
      }
    }
    assert.equal(kinds.size,1);
    themes.add([...kinds][0]);
  }
  assert.equal(themes.size,3);
});
