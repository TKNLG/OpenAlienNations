// The computer planner's site search, site test and queue details (December 2026 planner audit).
// Spec: docs/game/ai-diplomacy-trade.md 1.4 to 1.6; docs/game/units-and-jobs.md 6.1 "the area
// scan as a routine". The situations are built here on a shipped mission map (needs AN_DATA),
// except the two geometry tests, which need no data.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { loadMission, DATA } from './helpers/mission.ts';
import { Territory } from '../src/engine/territory.ts';
import { Kind, SUB, type World, type Entity } from '../src/engine/world.ts';
import { siteCells, siteFits, queueBuild, unitTypes, runPlanner } from '../src/engine/ai-town.ts';
import { MsRand } from '../src/world/rand.ts';
import type { Town } from '../src/engine/economy.ts';

const skip = !existsSync(`${DATA}/dv.odb`) && 'AN_DATA not set';
const BUILDER = 11, HOUSE = 37, LARGE_HOUSE = 38;
const cell = (e: Entity) => [Math.floor(e.x / SUB), Math.floor(e.y / SUB)] as [number, number];

test('territory step of the area scan: blocks P div 2 and P div 2 - size div 2 (6.1; planner 1.5 step 5)', {}, () => {
  const ter = new Territory(128);
  ter.add(3, 1, 64, 64, 25);   // a town-hall disc: block radius 11 around block (32, 32)
  // the rows next to the centre own the blocks 22..42 (dx^2 + dy^2 < 121): cells 44..85
  assert.equal(ter.ownerAt(44, 64), 3);
  assert.equal(ter.ownerAt(43, 64), -1);
  assert.equal(ter.ownerAt(85, 64), 3);
  assert.equal(ter.ownerAt(86, 64), -1);
  const own = (px: number, py: number, w: number, h: number) => ter.ownsCorners(3, px, py, w, h);
  // the side facing -x: the far block is P div 2 - w div 2, whatever the parity of P
  assert.equal(own(48, 64, 5, 3), true, 'blocks 24 and 22');
  assert.equal(own(49, 64, 5, 3), true, 'odd P: the same blocks');
  assert.equal(own(47, 64, 5, 3), false, 'blocks 23 and 21');
  assert.equal(own(48, 64, 4, 3), true, 'a size of 4 reaches 2 blocks like 5');
  assert.equal(own(48, 64, 6, 3), false, 'a size of 6 reaches 3 blocks');
  assert.equal(own(50, 64, 6, 3), true);
  assert.equal(own(50, 64, 7, 3), true, '7 reaches 3 blocks like 6');
  assert.equal(own(50, 64, 8, 3), false, '8 reaches 4 blocks');
  assert.equal(own(52, 64, 8, 3), true);
  assert.equal(own(46, 64, 3, 3), true, 'a size of 3 reaches 1 block');
  assert.equal(own(45, 64, 3, 3), false);
  // the side facing +x: only the block of P itself
  assert.equal(own(85, 64, 4, 3), true);
  assert.equal(own(86, 64, 4, 3), false);
  // the y axis the same way
  assert.equal(own(64, 48, 3, 5), true);
  assert.equal(own(64, 47, 3, 5), false);
  assert.equal(own(64, 48, 3, 6), false);
  // every cell and size against the four blocks named by the rule
  for (let py = 40; py <= 90; py += 3) for (let px = 40; px <= 90; px++) for (let s = 3; s <= 8; s++) {
    const bx = px >> 1, by = py >> 1, d = s >> 1;
    const all = [[bx, by], [bx - d, by], [bx, by - d], [bx - d, by - d]].every(([x, y]) => ter.ownerAt(2 * x, 2 * y) === 3);
    assert.equal(own(px, py, s, s), all, `P ${px},${py} size ${s}`);
  }
  // the player's click is the same routine with the cursor cell + 1 and the size + 2 (economy.md 11.7)
  for (let x = 40; x <= 90; x++) for (const [sx, sy] of [[2, 2], [3, 2], [2, 3], [3, 3], [4, 4]]) {
    assert.equal(ter.inTown(3, x, 60, sx, sy), own(x + 1, 61, sx + 2, sy + 2));
  }
  // the planner passes its cell and the padded size as they are: one block less per axis than
  // the click rule applied to the padded size
  assert.equal(own(48, 64, 5, 5), true);
  assert.equal(ter.inTown(3, 48, 64, 5, 5), false);
  // block coordinates wrap
  const edge = new Territory(128);
  edge.add(4, 1, 2, 2, 15);   // block radius 6 around block (1, 1)
  assert.equal(edge.ownsCorners(4, 3, 3, 5, 5), true, 'blocks 1 and -1 (wrapped) on both axes');
  assert.equal(edge.ownsCorners(3, 3, 3, 5, 5), false, 'another town');
});

test('site search walk: the anchor, then the rings with 2h below the radius (1.5 step 5)', {}, () => {
  const c10 = [...siteCells(100, 50, 10)];
  assert.equal(c10.length, 81, 'radius 10: the anchor and rings 1..4');
  assert.equal(new Set(c10.map(p => p.join())).size, 81);
  assert.deepEqual(c10[0], [100, 50], 'the anchor first');
  // ring 1 from its (+1, -1) corner: +y, -x, -y, +x
  assert.deepEqual(c10.slice(1, 9), [[101, 49], [101, 50], [101, 51], [100, 51], [99, 51], [99, 50], [99, 49], [100, 49]]);
  assert.deepEqual(c10[9], [102, 48], 'ring 2 starts at its (+2, -2) corner');
  assert.ok(c10.every(([x, y]) => Math.abs(x - 100) <= 4 && Math.abs(y - 50) <= 4));
  assert.ok(!c10.some(([x, y]) => x === 105 && y === 45), 'the corner of ring 5 is tested by the original but never accepted');
  const c50 = [...siteCells(0, 0, 50)];
  assert.equal(c50.length, 2401, 'radius 50: rings 1..24');
  assert.equal(Math.max(...c50.map(([x, y]) => Math.max(Math.abs(x), Math.abs(y)))), 24);
});

/** set the world's generator so that the next two draws mod 3 are a and b */
function draws(w: World, a: number, b: number): void {
  for (let k = 1; ; k++) {
    const r = new MsRand(k);
    if (r.next() % 3 === a && r.next() % 3 === b) { w.rand.state = k; return; }
  }
}

/** a planner run in phase 1 (no target evaluation, no draw before the placement) for one explicit request */
function placeAt(w: World, t: Town, type: number, ax: number, ay: number): Entity | undefined {
  const s = w.ai.town(t.id) ?? w.ai.startTown(t);
  const before = new Set(w.entities.map(e => e.id));
  s.build = [[type, 5, 1, ax, ay]];
  s.train = [];
  const job = w.sched.get(s.planner)!;
  job.data[0] = 1;
  runPlanner(w.ai, job);
  assert.equal(s.build.length, 0, 'the request is taken out whether or not a site is found');
  return w.entities.find(e => !before.has(e.id) && e.kind === Kind.Building);
}

test('placement: the building stands at Q - 1 of the first fitting cell and nothing is tested again (1.5 steps 3 to 6)', { skip }, () => {
  const { world: w } = loadMission('Pimmons.mdb', 4, DATA, false);
  const t = w.economy.towns.find(x => x.race === 2)!;   // the Sajiki town: a town hall only
  w.ai.startTown(t);
  const lg = w.logistics, n = w.size - 1;
  // the placement gate: sites <= builders (1.5 step 1); three sites are made below
  for (let k = 0; k < 3; k++) w.economy.joinTown(w.spawnUnit(t.race, BUILDER, t.x + 3 + k, t.y + 3, t.id), t);
  const r = w.rules.get(((t.race << 16) | HOUSE) >>> 0)!;
  const first = (ax: number, ay: number, padX: number, padY: number) => {
    for (const [qx, qy] of siteCells(ax, ay, 10)) if (siteFits(w.ai, t, HOUSE, qx, qy, padX, padY)) return [qx, qy] as [number, number];
    return null;
  };
  const height = w.terrain.height, at = (x: number, y: number) => ((y & n) << w.bits) | (x & n);

  // 1. both draws 0: the padded rectangle is 4 x 4 (2 + 2 + 0), the house stands at Q - (1, 1)
  let ax = 0, ay = 0, q: [number, number] | null = null;
  search: for (let dy = -12; dy <= 12; dy += 2) for (let dx = -12; dx <= 12; dx += 2) {
    q = first(t.x + dx, t.y + dy, 4, 4);
    if (q) { ax = t.x + dx; ay = t.y + dy; break search; }
  }
  assert.ok(q, 'a site near the town hall');
  assert.ok(Math.abs(q![0] - ax) <= 4 && Math.abs(q![1] - ay) <= 4, 'within 4 cells of the anchor');
  draws(w, 0, 0);
  const house = placeAt(w, t, HOUSE, ax, ay);
  assert.ok(house && !house.complete && (house.oid & 0xffff) === HOUSE);
  assert.deepEqual(cell(house!), [(q![0] - 1) & n, (q![1] - 1) & n], 'maximum corner at Q - (1, 1)');

  // 2. both draws 2 (6 x 6): a height step inside the padded rectangle, on the slope ring of the
  //    real footprint. The planner's test does not compare heights inside its rectangle, and the
  //    simulation's placement test is not asked: the site is created all the same.
  let made: Entity | undefined;
  search2: for (let dy = -12; dy <= 12; dy += 2) for (let dx = -12; dx <= 12; dx += 2) {
    const cx = t.x + dx, cy = t.y + dy;
    const q2 = first(cx, cy, 6, 6);
    if (!q2) continue;
    // Q - 4 is the minimum column of the ring at distance 2 around the house at Q - 1, and lies
    // inside the padded rectangle Q - 5 .. Q
    const i = at(q2[0] - 4, q2[1] - 2), old = height[i];
    height[i] = old >= 120 ? old - 100 : old + 100;
    const again = first(cx, cy, 6, 6);
    if (height[i] <= w.mountain && again && again[0] === q2[0] && again[1] === q2[1] && !lg.canPlaceSite(t, r, (q2[0] - 1) & n, (q2[1] - 1) & n)) {
      assert.equal(siteFits(w.ai, t, HOUSE, q2[0], q2[1], 6, 6), true, 'the planner still accepts Q');
      draws(w, 2, 2);
      made = placeAt(w, t, HOUSE, cx, cy);
      assert.ok(made, 'created although the simulation\'s placement test fails');
      assert.deepEqual(cell(made!), [(q2[0] - 1) & n, (q2[1] - 1) & n]);
      break search2;
    }
    height[i] = old;
  }
  assert.ok(made, 'a site whose padded border passes while the real footprint\'s ring fails');

  // 3. the menu state is not asked at placement either: a request for a type whose invention is
  //    missing (it could not have been queued, but a queued request is never re-tested)
  assert.equal(lg.menuState(t, LARGE_HOUSE), 2, 'the large house is not researched');
  let large: Entity | undefined;
  for (let dy = -12; dy <= 12 && !large; dy += 2) for (let dx = -12; dx <= 12 && !large; dx += 2) {
    const rr = w.rules.get(((t.race << 16) | LARGE_HOUSE) >>> 0)!;
    const padX = rr.sizeX + 2, padY = rr.sizeY + 2;
    let ok = false;
    for (const [qx, qy] of siteCells(t.x + dx, t.y + dy, 10)) if (siteFits(w.ai, t, LARGE_HOUSE, qx, qy, padX, padY)) { ok = true; break; }
    if (!ok) continue;
    draws(w, 0, 0);
    large = placeAt(w, t, LARGE_HOUSE, t.x + dx, t.y + dy);
  }
  assert.ok(large && (large.oid & 0xffff) === LARGE_HOUSE);
});

test('placement: a mine needs mountain under its whole padded rectangle and no territory; outposts may stand on mountains (1.5 step 4)', { skip }, () => {
  const { world: w } = loadMission('Pimmons.mdb', 4, DATA, false);
  const t = w.economy.towns.find(x => x.race === 2)!;
  const n = w.size - 1, height = w.terrain.height, at = (x: number, y: number) => ((y & n) << w.bits) | (x & n);
  // a fitting 4 x 4 site for a house inside the territory
  let q: [number, number] | null = null;
  for (const [qx, qy] of siteCells(t.x, t.y, 30)) if (siteFits(w.ai, t, HOUSE, qx, qy, 4, 4)) { q = [qx, qy]; break; }
  assert.ok(q);
  const [qx, qy] = q!;
  assert.equal(siteFits(w.ai, t, 50, qx, qy, 4, 4), false, 'no mine on low ground');
  // lift the rectangle and its border above the mountain limit
  for (let dy = -1; dy <= 4; dy++) for (let dx = -1; dx <= 4; dx++) height[at(qx - 3 + dx, qy - 3 + dy)] = w.mountain + 10;
  assert.equal(siteFits(w.ai, t, HOUSE, qx, qy, 4, 4), false, 'no house on mountains');
  assert.equal(siteFits(w.ai, t, 52, qx, qy, 4, 4), true, 'a small outpost may stand there');
  assert.equal(siteFits(w.ai, t, 53, qx, qy, 4, 4), true, 'a large outpost too');
  assert.equal(siteFits(w.ai, t, 50, qx, qy, 4, 4), true, 'the mine fits');
  height[at(qx - 3, qy - 3)] = w.mountain;
  assert.equal(siteFits(w.ai, t, 50, qx, qy, 4, 4), false, 'one cell at the limit: not a mine site');
  height[at(qx - 3, qy - 3)] = w.mountain + 10;
  // the border: a difference of 64 passes, 65 fails
  height[at(qx + 1, qy + 1)] = w.mountain + 10 + 64;
  assert.equal(siteFits(w.ai, t, 52, qx, qy, 4, 4), true);
  height[at(qx + 1, qy + 1)] = w.mountain + 10 + 65;
  assert.equal(siteFits(w.ai, t, 52, qx, qy, 4, 4), false);
  height[at(qx + 1, qy + 1)] = w.mountain + 10;
  // the same plateau outside every territory: the mine has no territory test, the outpost has
  let far: [number, number] | null = null;
  for (let y = 4; y < w.size && !far; y += 3) for (let x = 4; x < w.size && !far; x += 3) {
    let free = w.territory.ownerAt(x, y) === -1 && w.territory.ownerAt(x - 6, y - 6) === -1;
    for (let dy = 0; dy < 4 && free; dy++) for (let dx = 0; dx < 4 && free; dx++) free = !w.occupied(x - dx, y - dy) && w.motion.free(x - dx, y - dy);
    if (free) far = [x, y];
  }
  assert.ok(far);
  for (let dy = -1; dy <= 4; dy++) for (let dx = -1; dx <= 4; dx++) height[at(far![0] - 3 + dx, far![1] - 3 + dy)] = w.mountain + 10;
  assert.equal(siteFits(w.ai, t, 50, far![0], far![1], 4, 4), true);
  assert.equal(siteFits(w.ai, t, 52, far![0], far![1], 4, 4), false);
});

test('build queue: the "already queued" test is for the requested type only; large-house requests pile up (1.5)', { skip }, () => {
  const { world: w } = loadMission('Pimmons.mdb', 4, DATA, false);
  const t = w.economy.towns.find(x => x.race === 0)!;   // the developed Amazon town
  const s = w.ai.startTown(t);
  const p = w.economy.players[t.race]!;
  for (const type of [HOUSE, LARGE_HOUSE]) {
    const inv = w.rules.get(((t.race << 16) | type) >>> 0)!.invention;
    if (inv >= 0) p.progress[inv] = p.costs[inv];
  }
  t.stock.fill(99);
  t.population = 25;
  assert.equal(w.logistics.menuState(t, HOUSE), 1);
  assert.equal(w.logistics.menuState(t, LARGE_HOUSE), 1);
  const c = { all: new Array<number>(w.typeWidth).fill(0) };
  s.build = [];
  let large = 0;
  for (let k = 0; k < 200 && large < 3; k++) {
    queueBuild(w.ai, t, s, c, HOUSE);
    const i = s.build.findIndex(r => r[0] === HOUSE);
    if (i >= 0) {
      // a queued house stops further house requests (and with them the substitution)
      const len = s.build.length, rand = w.rand.state;
      queueBuild(w.ai, t, s, c, HOUSE);
      assert.equal(s.build.length, len);
      assert.equal(w.rand.state, rand, 'no draw for a refused request');
      s.build.splice(i, 1);
    }
    large = s.build.filter(r => r[0] === LARGE_HOUSE).length;
  }
  assert.equal(large, 3, 'three large-house requests side by side');
  assert.ok(s.build.every(r => r[1] === 5 && r[2] === 0), 'priority 5, placed anywhere in town');
  // a house request is still accepted next to them
  for (let k = 0; k < 200 && !s.build.some(r => r[0] === HOUSE); k++) queueBuild(w.ai, t, s, c, HOUSE);
  assert.ok(s.build.some(r => r[0] === HOUSE) && s.build.filter(r => r[0] === LARGE_HOUSE).length >= 3);
  // without the substitution (population 20 or less) a house request is one request
  s.build = [];
  t.population = 20;
  const rand = w.rand.state;
  queueBuild(w.ai, t, s, c, HOUSE);
  queueBuild(w.ai, t, s, c, HOUSE);
  assert.deepEqual(s.build.map(r => r[0]), [HOUSE]);
  assert.equal(w.rand.state, rand, 'no substitution draw at population 20');
});

test('the race\'s unit list is in dv.odb file order: 33 before 32 for Amazons and Pimmons (1.4, 1.6)', { skip }, () => {
  const { world: w } = loadMission('Pimmons.mdb', 4, DATA, false);
  const [a, p, sj] = [0, 1, 2].map(race => unitTypes(w.ai, race));
  for (const l of [a, p]) {
    assert.ok(l.indexOf(33) >= 0 && l.indexOf(33) + 1 === l.indexOf(32), '33 directly before 32');
    assert.deepEqual([...l].sort((x, y) => x - y), l.map((_, i) => 9 + i + (i >= 3 ? 1 : 0)), 'units 9..36 without the criminal');
  }
  assert.deepEqual(sj, [...sj].sort((x, y) => x - y), 'the Sajiki list is in type order');
  assert.deepEqual(a.filter(ty => ty !== 32 && ty !== 33), sj.filter(ty => ty !== 32 && ty !== 33));
});
