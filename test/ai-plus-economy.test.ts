// The Enhanced Edition's computer economy, planner, expansion and research
// (docs/game/enhanced-edition.md 2.5..2.8, 2.11): producer pause and resume, gatherers without the
// original's range limit, the reserve, the site finder, the outpost wish, the research re-scan,
// the founder fixes and the snapshot round trip of the enhanced state. Built on Pimmons mission 4
// (two computer nations: the Amazons, town 2, ten buildings; the Sajiki, town 1, a lone town
// hall). Needs AN_DATA.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { DATA, setupOf } from './helpers/mission.ts';
import { parseMdb, parseDvm } from '../src/formats/mission.ts';
import { parseOs } from '../src/formats/os.ts';
import { parseOdb } from '../src/formats/odb.ts';
import { generateTerrain, CLASS_TILESET } from '../src/world/terrain.ts';
import { World, SUB, type Entity, type Edition } from '../src/engine/world.ts';
import type { Town } from '../src/engine/economy.ts';
import { census, siteCells, siteFits, runEconomy } from '../src/engine/ai-town.ts';
import { AiJob, Grp } from '../src/engine/ai-defs.ts';
import { LJ, HV } from '../src/engine/logistics.ts';
import { ecoOf } from '../src/engine/ai-plus/economy.ts';
import { planOf, outpostPrio, roomFor, ROOM_WANT } from '../src/engine/ai-plus/planner.ts';
import { expOf, outpostWanted, pickResearch } from '../src/engine/ai-plus/expansion.ts';
import { findSite, siteOk, ruleOf, houseRoom, siteWithout } from '../src/engine/ai-plus/sites.ts';

const skip = !existsSync(`${DATA}/dv.odb`) && 'AN_DATA not set';
const WOOD = 1, STONE = 2, IRON = 3;
const PORTER = 9, FOUNDER = 10, WOODCUTTER = 19, HOUSE = 37, LARGE_HOUSE = 38, WAREHOUSE = 41, LUXURY = 44, LAB = 46, SCHOOL = 55, SMALL_OUTPOST = 52, LARGE_OUTPOST = 53;
const AMAZONS = 0, SAJIKI = 2;
const cell = (e: Entity): [number, number] => [Math.floor(e.x / SUB), Math.floor(e.y / SUB)];

/** Pimmons mission 4 in the given edition, with its computer players */
function mission4(edition: Edition = 'enhanced'): World {
  const m = parseMdb(readFileSync(`${DATA}/Pimmons.mdb`)).find(x => x.order === 4)!;
  const pick = CLASS_TILESET.map(name => parseOs(readFileSync(`${DATA}/${name}.os`)).pick);
  const terrain = generateTerrain(m.seed, m.sizeBits, pick);
  const objects = parseDvm(readFileSync(`${DATA}/${m.mapFile.replace(/\\/g, '/')}`));
  return new World(terrain, objects, parseOdb(readFileSync(`${DATA}/dv.odb`)), { ...setupOf(m), edition });
}
const townOf = (w: World, race: number): Town => w.economy.towns.find(t => t.race === race && t.alive)!;
const steps = (w: World, n: number) => { for (let i = 0; i < n; i++) w.step(); };
const research = (w: World, t: Town, type: number) => {
  const r = ruleOf(w.ai, t, type)!, p = w.economy.players[t.race]!;
  if (r.invention >= 0) p.progress[r.invention] = p.costs[r.invention];
};
/** run the town's economy job now, in the given phase (0: producers, gathering, research re-scan) */
function economyPhase(w: World, t: Town, phase: number): void {
  const s = w.ai.town(t.id)!;
  const job = w.sched.get(s.economy)!;
  job.data[0] = phase;
  w.ai.runJob(job);
}
/** a completed, staffed building of `type` for town t at the site finder's site */
function staffed(w: World, t: Town, type: number): Entity {
  research(w, t, type);
  const site = findSite(w.ai, t, type, null);
  assert.ok(site, `a site for ${type}`);
  const b = w.logistics.placeBuilding(t, type, site![0], site![1])!;
  w.logistics.complete(b);
  for (let l = 0; l < t.lists.length; l++) t.lists[l] = t.lists[l].filter(id => id !== b.id);
  t.workerReqs = t.workerReqs.filter(([, id]) => id !== b.id);
  const r = ruleOf(w.ai, t, type)!;
  const op = w.spawnUnit(t.race, r.operator, ...cell(b), t.id);
  w.economy.joinTown(op, t);
  w.motion.vacate(op); w.putInside(op, b); w.logistics.unitEntered(op, b);
  assert.equal(b.active, true, 'the operator is inside');
  return b;
}
const goingInto = (w: World, b: Entity) => w.entities.some(u => {
  const j = u.job ? w.sched.get(u.job) : undefined;
  return u.kind === 0 && j && !j.cancelled && j.kind === LJ.Answer && j.data[1] === b.id;
});

test('producers: a luxury works pauses (its operator walks out) when its good is full or wood is at the reserve, and resumes', { skip }, () => {
  const w = mission4();
  steps(w, 200);
  const t = townOf(w, AMAZONS);
  const b = staffed(w, t, LUXURY);
  const lux = ruleOf(w.ai, t, LUXURY)!.product;
  const reserve = () => planOf(w.ai.plus, t.id).reserve[WOOD];
  assert.ok(reserve() >= 6, 'at least 6 wood are kept back');
  // luxury at 20: no need to produce
  t.stock[lux] = 20; t.stock[WOOD] = 20;
  economyPhase(w, t, 0);
  assert.ok(ecoOf(w.ai.plus, t.id).paused.includes(b.id), 'deactivated by the economy');
  steps(w, 30);
  assert.equal(b.active, false, 'the operator walked out (DEAKTIVIEREN)');
  // luxury wanted, but wood only at the reserve: stays off
  t.stock[lux] = 0; t.stock[WOOD] = reserve();
  economyPhase(w, t, 0);
  assert.equal(goingInto(w, b), false, 'no operator ordered in while wood is at the reserve');
  // the building's own open wood requests are served first once it runs: they must be covered too
  for (let k = 0; k < 6; k++) b.needed.push(WOOD);
  const backlog = Math.min(10, b.needed.filter(g => g === WOOD).length);
  assert.ok(backlog >= 6);
  t.stock[WOOD] = reserve() + 4 + backlog - 1;
  economyPhase(w, t, 0);
  assert.equal(goingInto(w, b), false, 'the backlog is not covered');
  t.stock[WOOD] = reserve() + 4 + backlog;
  economyPhase(w, t, 0);
  assert.equal(goingInto(w, b), true, 'a unit of the operator type is ordered in');
  for (let i = 0; i < 400 && !b.active; i++) w.step();
  assert.equal(b.active, true, 'active again');
  economyPhase(w, t, 2);
  assert.ok(!ecoOf(w.ai.plus, t.id).paused.includes(b.id) || b.active);
});

test('no wood-to-iron conversion in the Enhanced Edition (2.5, Classic keeps it); a town without a school keeps the school\'s goods', { skip }, () => {
  const converted: Record<string, number> = {};
  let w = mission4();
  for (const edition of ['classic', 'enhanced'] as const) {
    w = mission4(edition);
    steps(w, 400);
    const t = townOf(w, AMAZONS);
    // the original's conversion needs a woodcutter gang (1.8)
    const s = w.ai.town(t.id)!;
    const wc = w.spawnUnit(t.race, WOODCUTTER, t.x + 3, t.y + 4, t.id);
    w.economy.joinTown(wc, t);
    wc.group = Grp.Economy;
    (s.gangs[WOODCUTTER] ??= []).push(wc.id);
    converted[edition] = 0;
    for (const extra of [2, 10, 20]) {
      for (let k = 0; k < 20; k++) {
        t.stock[IRON] = 0;
        t.stock[WOOD] = Math.min(t.capacity, (edition === 'enhanced' ? planOf(w.ai.plus, t.id).reserve[WOOD] : 0) + extra);
        const wood = t.stock[WOOD];
        economyPhase(w, t, 0);
        converted[edition] += t.stock[IRON];
        if (edition === 'enhanced') assert.equal(t.stock[WOOD], wood, 'no wood taken');
      }
    }
  }
  assert.ok(converted.classic > 0, 'Classic converts wood into iron');
  assert.equal(converted.enhanced, 0, 'Enhanced never converts, whatever the wood');
  // the Sajiki town (a lone town hall) has no school yet: its reserve covers the school
  const sj = townOf(w, SAJIKI);
  const school = ruleOf(w.ai, sj, SCHOOL)!;
  const res = planOf(w.ai.plus, sj.id).reserve;
  for (let g = 1; g <= 3; g++) assert.ok(res[g] >= school.cost[g], `good ${g}`);
});

test('gatherers: woodcutters take trees beyond the original 20 cells and region points, spread over the nearest trees', { skip }, () => {
  for (const edition of ['classic', 'enhanced'] as const) {
    const w = mission4(edition);
    steps(w, 100);
    const t = townOf(w, AMAZONS);
    // no forest region points; no tree in the square of half-size 26 around the town centre
    w.lists[0] = [];
    const wrap = (d: number) => (d > w.size / 2 ? d - w.size : d < -w.size / 2 ? d + w.size : d);
    for (const e of [...w.entities]) {
      if (e.kind !== 2 || w.rules.get(e.oid)?.cls !== 8) continue;
      const [x, y] = cell(e);
      if (Math.abs(wrap(x - t.x)) <= 26 && Math.abs(wrap(y - t.y)) <= 26) w.removeEntity(e);
    }
    // three idle woodcutters in the gang
    const s = w.ai.town(t.id)!;
    s.gangs[WOODCUTTER] = [];
    for (let k = 0; k < 3; k++) {
      const u = w.spawnUnit(t.race, WOODCUTTER, t.x + 2 + k, t.y + 4, t.id);
      w.economy.joinTown(u, t);
      u.group = Grp.Economy;
      s.gangs[WOODCUTTER].push(u.id);
    }
    t.stock[WOOD] = 0;
    if (edition === 'classic') {
      const job = w.sched.get(s.economy)!;
      job.data[0] = 0;
      runEconomy(w.ai, job);
    } else economyPhase(w, t, 0);
    const targets = s.gangs[WOODCUTTER].map(id => {
      const u = w.get(id)!, j = u.job ? w.sched.get(u.job) : undefined;
      return j && j.kind === LJ.Harvest ? j.data[HV.Target] : 0;
    });
    if (edition === 'classic') {
      assert.deepEqual(targets, [0, 0, 0], 'Classic: nothing within its search, no job');
      assert.equal(t.stock[WOOD], 2, 'Classic: the free wood instead');
    } else {
      assert.ok(targets.every(id => id > 0), 'every woodcutter has a tree');
      assert.equal(new Set(targets).size, 3, 'three different trees');
      for (const id of targets) { const [x, y] = cell(w.get(id)!); assert.ok(w.logistics.dist(x, y, t.x, t.y) > 20); }
      assert.ok(ecoOf(w.ai.plus, t.id).far[0] > 20, 'the distance is noted for warehouses and outposts');
    }
  }
});

test('site finder: a house on a plateau above the mountain height, where the original padded search finds nothing', { skip }, () => {
  const w = mission4();
  const t = townOf(w, SAJIKI);
  // the town's surroundings become a level plateau above the mountain height (heights only)
  const m = w.size - 1;
  for (let dy = -34; dy <= 34; dy++) for (let dx = -34; dx <= 34; dx++) {
    w.terrain.height[(((t.y + dy) & m) << w.bits) | ((t.x + dx) & m)] = w.mountain + 30;
  }
  const r = ruleOf(w.ai, t, HOUSE)!;
  // the original's walk around the town centre (every jitter and padding): no cell fits
  let classic = 0;
  for (let jy = -4; jy <= 4; jy += 4) for (let jx = -4; jx <= 4; jx += 4) for (let pad = 2; pad <= 4; pad++) {
    for (const [qx, qy] of siteCells(t.x + jx, t.y + jy, 50)) if (siteFits(w.ai, t, HOUSE, qx & m, qy & m, r.sizeX + pad, r.sizeY + pad)) classic++;
  }
  assert.equal(classic, 0, 'the original allows no house above the mountain height');
  const site = findSite(w.ai, t, HOUSE, null);
  assert.ok(site, 'the enhanced finder places it by the player\'s rule');
  assert.ok(w.logistics.canPlace(t, r, site![0], site![1]), 'the player\'s placement test passes');
  assert.ok(siteOk(w.ai, t, r, site![0], site![1]));
  // and it is the nearest such site to the town centre among the territory cells tested
  const d = w.logistics.dist(site![0], site![1], t.x, t.y);
  assert.ok(d < 15, `near the centre (${d})`);
});

test('outposts: wanted when wanted buildings found no site three times, or when the town is short of wood whose nearest trees lie outside the territory', { skip }, () => {
  const w = mission4();
  steps(w, 400);
  const t = townOf(w, AMAZONS);
  const p = planOf(w.ai.plus, t.id), e = ecoOf(w.ai.plus, t.id);
  e.far = [-1, -1];
  p.fails = 0;
  p.room = ROOM_WANT;   // room enough (the room rule has its own test)
  const c = census(w.ai, t);
  assert.equal(outpostWanted(w.ai.plus, t, p, c), t.population > 40 && c.all[SMALL_OUTPOST] + c.all[LARGE_OUTPOST] < Math.trunc(t.population / 20));
  p.fails = 3;
  assert.equal(outpostWanted(w.ai.plus, t, p, c), true, 'no sites: an outpost');
  assert.equal(p.goal[2], 1);
  assert.ok(w.territory.ownerAt(p.goal[0], p.goal[1]) < 0, 'toward free land');
  // the nearest wood 30 cells away, outside the territory
  p.fails = 0;
  let spot: [number, number] | null = null;
  for (const [x, y] of siteCells(t.x, t.y, 80)) if (!spot && w.territory.ownerAt(x & (w.size - 1), y & (w.size - 1)) < 0 && w.logistics.dist(x, y, t.x, t.y) === 30) spot = [x & (w.size - 1), y & (w.size - 1)];
  e.far = [30, -1]; e.farAt = [spot![0], spot![1], 0, 0];
  p.need[WOOD] = 100; t.stock[WOOD] = 5;
  assert.equal(outpostWanted(w.ai.plus, t, p, c), true, 'short of wood, wood outside: an outpost toward it');
  t.stock[WOOD] = 100;
  assert.equal(outpostWanted(w.ai.plus, t, p, c), false, 'wood not short: no outpost for it');
  t.stock[WOOD] = 5;
  assert.equal(outpostWanted(w.ai.plus, t, p, c), true);
  assert.deepEqual(p.goal, [spot![0], spot![1], 2]);
  // the planner queues or places it once the invention and the goods are there
  research(w, t, SMALL_OUTPOST);
  t.stock[WOOD] = 25; t.stock[STONE] = 25; t.stock[IRON] = 25;
  p.need[WOOD] = 100;
  const s = w.ai.town(t.id)!;
  s.build = [];
  const job = w.sched.get(s.planner)!;
  job.data[0] = 0;
  w.ai.runJob(job);
  const outposts = w.entities.filter(b => b.kind === 1 && b.town === t.id && ((b.oid & 0xffff) === SMALL_OUTPOST || (b.oid & 0xffff) === LARGE_OUTPOST));
  assert.ok(outposts.length > 0 || s.build.some(r => r[0] === SMALL_OUTPOST || r[0] === LARGE_OUTPOST), 'an outpost site or request');
  if (outposts.length) {
    const [ox, oy] = cell(outposts[0]);
    assert.ok(w.logistics.dist(ox, oy, spot![0], spot![1]) < w.logistics.dist(t.x, t.y, spot![0], spot![1]), 'on the side of the goal');
  }
  // one at a time
  const c2 = census(w.ai, t);
  if (c2.all[SMALL_OUTPOST] + c2.all[LARGE_OUTPOST] > c2.done[SMALL_OUTPOST] + c2.done[LARGE_OUTPOST]) assert.equal(outpostWanted(w.ai.plus, t, p, c2), false);
});

test('iron without the conversion (2.5): the large outpost only with its iron in stock or a mine; a town short of iron wants its first mine as its key building', { skip }, () => {
  const MINE = 50;
  const outpostOf = (w: World, t: Town): number => {
    const s = w.ai.town(t.id)!;
    const b = w.entities.find(e => e.kind === 1 && e.alive && e.town === t.id && !e.complete && ((e.oid & 0xffff) === SMALL_OUTPOST || (e.oid & 0xffff) === LARGE_OUTPOST));
    return b ? b.oid & 0xffff : s.build.find(r => r[0] === SMALL_OUTPOST || r[0] === LARGE_OUTPOST)?.[0] ?? -1;
  };
  // an outpost wanted for want of sites, both outposts researched, wood and stone in stock
  const wanting = (iron: number, mine = false): number => {
    const w = mission4();
    steps(w, 400);
    const t = townOf(w, AMAZONS);
    research(w, t, SMALL_OUTPOST); research(w, t, LARGE_OUTPOST);
    assert.equal(census(w.ai, t).done[MINE], 0, 'the town has no mine');
    if (mine) staffed(w, t, MINE);
    // no open site: the key building may be placed before its goods are in stock
    for (const b of w.entities.filter(b => b.kind === 1 && b.alive && b.town === t.id && !b.complete)) w.logistics.buildingAction(b, 'demolish');
    const p = planOf(w.ai.plus, t.id), e = ecoOf(w.ai.plus, t.id);
    e.far = [-1, -1]; p.fails = 2; p.miss = 1; p.room = ROOM_WANT; p.roomAt = w.tick;
    t.stock[WOOD] = 25; t.stock[STONE] = 25; t.stock[IRON] = iron;
    const s = w.ai.town(t.id)!;
    s.build = [];
    const job = w.sched.get(s.planner)!;
    job.data[0] = 0;
    w.ai.runJob(job);
    assert.equal(p.goal[2], 1, 'an outpost for want of sites');
    return outpostOf(w, t);
  };
  assert.equal(wanting(0), SMALL_OUTPOST, 'no iron, no mine: the small outpost');
  assert.equal(wanting(25), LARGE_OUTPOST, 'iron in stock: the large one');
  assert.equal(wanting(0, true), LARGE_OUTPOST, 'no iron but a mine: the large one');
  // the first mine: from 26 people while iron is below 10, as the key building (its goods reserved,
  // placed before they are in stock); the original's target also wants it from 26 people, but only
  // queues it with its goods in stock
  const w = mission4();
  steps(w, 400);
  const t = townOf(w, AMAZONS);
  research(w, t, MINE);
  const p = planOf(w.ai.plus, t.id), e = ecoOf(w.ai.plus, t.id);
  e.far = [-1, -1]; e.wantWh = 0; p.fails = 0; p.miss = 0; p.room = ROOM_WANT; p.roomAt = w.tick;
  const s = w.ai.town(t.id)!;
  const job = w.sched.get(s.planner)!;
  const mineWanted = (pop: number, iron: number): boolean => {
    t.population = pop; t.stock[IRON] = iron; t.stock[WOOD] = 0; t.stock[STONE] = 0;
    s.build = []; p.back = [];
    job.data[0] = 0;
    w.ai.runJob(job);
    return s.build.some(r => r[0] === MINE) || w.entities.some(b => b.kind === 1 && b.alive && b.town === t.id && (b.oid & 0xffff) === MINE);
  };
  assert.ok(w.entities.every(b => !(b.kind === 1 && b.town === t.id && (b.oid & 0xffff) === MINE)), 'no mine yet');
  for (const b of w.entities.filter(b => b.kind === 1 && b.alive && b.town === t.id && !b.complete)) w.logistics.buildingAction(b, 'demolish');
  assert.equal(mineWanted(30, 15), false, 'iron enough: not before its goods are in stock');
  assert.equal(mineWanted(20, 0), false, 'below 26 people: none');
  assert.equal(mineWanted(30, 0), true, 'short of iron: the mine, though its goods are missing');
  const mine = ruleOf(w.ai, t, MINE)!;
  assert.ok(p.reserve[WOOD] >= mine.cost[WOOD] && p.reserve[STONE] >= mine.cost[STONE], 'its goods are reserved');
});

/** fill the town's territory with completed houses until the site finder finds no place for one (margin or not) */
function fillWithHouses(w: World, t: Town): number {
  let n = 0;
  for (let site = findSite(w.ai, t, HOUSE, null); site; site = findSite(w.ai, t, HOUSE, null), n++) {
    const h = w.logistics.placeBuilding(t, HOUSE, site[0], site[1])!;
    w.logistics.complete(h);
    for (let l = 0; l < t.lists.length; l++) t.lists[l] = t.lists[l].filter(id => id !== h.id);
  }
  return n;
}
const isOutpost = (ty: number) => ty === SMALL_OUTPOST || ty === LARGE_OUTPOST;

test('room for outposts: the house sites left are counted; fewer than 8 make an outpost wanted, queued earlier the less room is left', { skip }, () => {
  // the priority: the table's 12 with room enough, then rising to 3 (right after the school) when none is left
  assert.deepEqual([-1, 20, 8, 7, 6, 5, 4, 3, 2, 1, 0].map(outpostPrio), [12, 12, 12, 10, 9, 8, 7, 6, 5, 4, 3]);
  const w = mission4();
  steps(w, 200);
  const t = townOf(w, AMAZONS);
  research(w, t, SMALL_OUTPOST);
  const room0 = houseRoom(w.ai, t, 100);
  assert.ok(room0 > ROOM_WANT, `a young town has room (${room0} house sites)`);
  assert.equal(houseRoom(w.ai, t, ROOM_WANT), ROOM_WANT, 'counted only up to the cap');
  // the count is of separate sites: placing a house at the site finder's site takes one away (or a few
  // whose ground it shares), never more than the house's own neighbourhood
  const site = findSite(w.ai, t, HOUSE, null)!;
  const h = w.logistics.placeBuilding(t, HOUSE, site[0], site[1])!;
  w.logistics.complete(h);
  const room1 = houseRoom(w.ai, t, 100);
  // (a greedy count: a house where the count placed none may leave it as it was)
  assert.ok(room1 <= room0 && room1 >= room0 - 4, `one house less room: ${room0} -> ${room1}`);
  // the wish: with fewer than 8 sites left an outpost toward free land (reason 4)
  const p = planOf(w.ai.plus, t.id), e = ecoOf(w.ai.plus, t.id);
  e.far = [-1, -1]; p.fails = 0;
  const c = census(w.ai, t);
  p.room = ROOM_WANT;
  const big = t.population > 40 && c.all[SMALL_OUTPOST] + c.all[LARGE_OUTPOST] < Math.trunc(t.population / 20);
  assert.equal(outpostWanted(w.ai.plus, t, p, c), big, 'room enough: no outpost for room');
  p.room = 3;
  assert.equal(outpostWanted(w.ai.plus, t, p, c), true, 'three house sites left: an outpost');
  assert.equal(p.goal[2], 4);
  assert.ok(w.territory.ownerAt(p.goal[0], p.goal[1]) < 0, 'toward free land');
  // the planner queues the outpost ahead of the houses (two open sites for one builder: nothing is
  // placed in this run, so the queue shows it), and moves it back when the room grows
  for (const g of [WOOD, STONE, IRON]) t.stock[g] = 25;
  const s = w.ai.town(t.id)!;
  const sites = () => w.entities.filter(b => b.kind === 1 && b.alive && b.town === t.id && !b.complete).length;
  for (let k = 0; k < 4 && sites() < 2; k++) { const q = findSite(w.ai, t, HOUSE, null)!; w.logistics.placeBuilding(t, HOUSE, q[0], q[1]); }
  const builders = w.entities.filter(u => u.kind === 0 && u.alive && u.town === t.id && (u.oid & 0xffff) === 11).length;
  assert.ok(sites() > builders && sites() <= 2 * builders, `sites ${sites()} for ${builders} builder(s)`);
  s.build = [[HOUSE, 5, 0, t.x, t.y]];
  p.room = 1; p.roomAt = w.tick; p.fails = 0; p.miss = 0;
  const job = w.sched.get(s.planner)!;
  job.data[0] = 0;
  w.ai.runJob(job);
  const req = s.build.find(r => isOutpost(r[0]));
  assert.ok(req, 'an outpost request');
  assert.equal(req![1], outpostPrio(1));
  assert.equal(s.build.indexOf(req!), 0, 'ahead of the houses');
  p.room = 6; p.roomAt = w.tick;
  job.data[0] = 0;
  w.ai.runJob(job);
  const again = s.build.find(r => isOutpost(r[0]));
  assert.equal(again?.[1], outpostPrio(6), 'the queued request follows the room');
  assert.ok(s.build.indexOf(again!) > s.build.findIndex(r => r[0] === HOUSE || r[0] === LARGE_HOUSE), 'now behind the house');
  // the room is counted by the planner itself every 500 ticks: a full territory has none
  fillWithHouses(w, t);
  p.roomAt = -1000;
  job.data[0] = 0;
  w.ai.runJob(job);
  assert.equal(p.room, 0, 'no house site left');
  assert.equal(p.roomAt, w.tick);
});

test('making room: only for an outpost with no site at all; the building nearest to the border point whose ground gives an outpost site, houses first, never the protected ones', { skip }, () => {
  const town = () => {
    const w = mission4();
    steps(w, 200);
    const t = townOf(w, AMAZONS);
    research(w, t, SMALL_OUTPOST);
    for (const g of [WOOD, STONE, IRON]) t.stock[g] = 25;
    const p = planOf(w.ai.plus, t.id), s = w.ai.town(t.id)!, e = ecoOf(w.ai.plus, t.id);
    e.far = [-1, -1];
    const job = w.sched.get(s.planner)!;
    const run = () => { job.data[0] = 0; w.ai.runJob(job); };
    const houses = () => w.entities.filter(b => b.kind === 1 && b.town === t.id && b.alive && ((b.oid & 0xffff) === HOUSE || (b.oid & 0xffff) === LARGE_HOUSE)).length;
    return { w, t, p, s, e, run, houses };
  };
  {
    // a site for the outpost still exists: a long run of misses tears nothing down
    const { w, t, p, run, houses } = town();
    p.fails = 9; p.miss = 1; p.back = [];
    const before = houses();
    run();
    assert.equal(p.fails, 10);
    assert.ok(p.goal[0] >= 0 && findSite(w.ai, t, SMALL_OUTPOST, [p.goal[0], p.goal[1]]), 'the outpost has a site');
    assert.equal(houses(), before, 'nothing torn down while the outpost has a site');
    assert.ok(p.razed < 0);
  }
  const { w, t, p, s, e, run, houses } = town();
  // the territory full: no house and no outpost fits anywhere
  fillWithHouses(w, t);
  assert.equal(houseRoom(w.ai, t, ROOM_WANT), 0);
  assert.equal(findSite(w.ai, t, SMALL_OUTPOST, null), null, 'not even an outpost fits');
  assert.ok(houses() > 8);
  // a warehouse without a site never makes room: with the outpost not offered (its invention gone),
  // the wanted warehouse fails and nothing is torn down
  const pl = w.economy.players[t.race]!, inv = ruleOf(w.ai, t, SMALL_OUTPOST)!.invention;
  const progress = pl.progress[inv];
  pl.progress[inv] = 0;
  e.wantWh = 1;
  p.fails = 9; p.miss = 1; p.back = [WAREHOUSE, w.tick + 300]; p.room = 0; p.roomAt = w.tick;
  const n0 = houses();
  run();
  assert.equal(houses(), n0, 'no demolition for a warehouse');
  pl.progress[inv] = progress;
  e.wantWh = 0;
  // the outpost: its search failed (it rests) and placements missed three evaluations in a row
  p.fails = 3; p.miss = 0;
  const c = census(w.ai, t);
  assert.equal(outpostWanted(w.ai.plus, t, p, c), true);
  const r = ruleOf(w.ai, t, SMALL_OUTPOST)!;
  const expected = roomFor(w.ai, t, r, p.goal[0], p.goal[1], true)!;
  assert.ok(expected, 'a building whose ground gives an outpost site');
  assert.equal(expected.oid & 0xffff, HOUSE, 'a house first');
  assert.ok(siteWithout(w.ai, t, r, expected), 'its ground gives a site');
  // nearer houses (to the border point toward the goal) give none
  const others = roomFor(w.ai, t, r, p.goal[0], p.goal[1], false);
  if (others) assert.ok(![SCHOOL, LAB, WAREHOUSE, 40, 39, 42, 48, 50, 61, SMALL_OUTPOST, LARGE_OUTPOST, HOUSE, LARGE_HOUSE].includes(others.oid & 0xffff), 'without houses: never a protected building');
  p.fails = 2; p.miss = 1; p.back = [SMALL_OUTPOST, w.tick + 300];
  run();
  assert.equal(p.fails, 3);
  assert.equal(p.razed, w.tick, 'a building was torn down');
  assert.equal(expected.alive, false, 'the chosen house');
  assert.ok(s.build.every(q => isOutpost(q[0]) || q[0] === SCHOOL), 'only the outpost is queued while its ground is cleared');
  // not again within 3,000 ticks
  const n1 = houses();
  p.miss = 1; p.back = [SMALL_OUTPOST, w.tick + 300];
  run();
  assert.equal(houses(), n1);
});

test('builders: a town with a site and no builder borrows one from another town, who then moves there (resettling)', { skip }, () => {
  const w = mission4();
  steps(w, 200);
  const t = townOf(w, AMAZONS);
  // a second Amazon town
  const f = w.spawnUnit(AMAZONS, FOUNDER, t.x + 3, t.y + 3, t.id);
  w.economy.joinTown(f, t);
  let site: [number, number] | null = null;
  for (const [x, y] of siteCells(t.x, t.y, 160)) if (!site && w.ai.siteValid(AMAZONS, x & (w.size - 1), y & (w.size - 1))) site = [x & (w.size - 1), y & (w.size - 1)];
  assert.ok(site && w.logistics.found(f, site[0], site[1], false));
  const t2 = w.economy.towns[w.economy.towns.length - 1];
  for (let i = 0; i < 4000 && !(w.get(t2.hall)?.active && w.ai.town(t2.id)?.planner); i++) w.step();
  assert.ok(w.get(t2.hall)?.active, 'the new town hall is active');
  // a completed warehouse and a house site in the new town, and no builder there
  research(w, t2, 41);
  const wh = findSite(w.ai, t2, 41, null)!;
  const store = w.logistics.placeBuilding(t2, 41, wh[0], wh[1])!;
  w.logistics.complete(store);
  for (let l = 0; l < t2.lists.length; l++) t2.lists[l] = t2.lists[l].filter(id => id !== store.id);
  for (const u of [...w.entities]) if (u.kind === 0 && u.town === t2.id && (u.oid & 0xffff) === 11) w.removeEntity(u);
  const hs = findSite(w.ai, t2, HOUSE, null)!;
  const house = w.logistics.placeBuilding(t2, HOUSE, hs[0], hs[1])!;
  t2.stock[WOOD] = 25; t2.stock[STONE] = 25;
  // the old town has two builders
  const extra = w.spawnUnit(AMAZONS, 11, t.x + 2, t.y + 5, t.id);
  w.economy.joinTown(extra, t);
  const p2 = planOf(w.ai.plus, t2.id);
  p2.borrow = -1000;
  const job = w.sched.get(w.ai.town(t2.id)!.planner)!;
  job.data[0] = 1;
  w.ai.runJob(job);
  assert.ok(p2.lent > 0, 'a builder is lent');
  const lent = w.get(p2.lent)!;
  assert.equal(lent.town, t.id);
  for (let i = 0; i < 12000 && lent.town !== t2.id; i++) w.step();
  assert.ok(house.complete || house.hp > 0, 'he worked on the site');
  assert.equal(lent.town, t2.id, 'he moved to the new town');
});

test('stuck sites: a site without progress for 6,000 ticks while builders and its goods are there, or that waits for iron in a town without iron or a mine, is demolished', { skip }, () => {
  const w = mission4();
  steps(w, 200);
  const t = townOf(w, AMAZONS);
  const hs = findSite(w.ai, t, HOUSE, null)!;
  const site = w.logistics.placeBuilding(t, HOUSE, hs[0], hs[1])!;
  t.stock[WOOD] = 25; t.stock[STONE] = 25;
  const p = planOf(w.ai.plus, t.id);
  const local = site.local.reduce((a, v) => a + v, 0);
  // the rule's record: unchanged since 6,000 ticks ago
  p.sites = [site.id, site.hp, site.needed.length, local, w.tick - 6000];
  assert.ok(w.entities.some(u => u.kind === 0 && u.town === t.id && (u.oid & 0xffff) === 11), 'the town has a builder');
  const job = w.sched.get(w.ai.town(t.id)!.planner)!;
  job.data[0] = 0;
  w.ai.runJob(job);
  assert.equal(site.alive, false, 'demolished');
  // a site whose goods are missing is waiting for goods, not stuck
  const hs2 = findSite(w.ai, t, HOUSE, null)!;
  const site2 = w.logistics.placeBuilding(t, HOUSE, hs2[0], hs2[1])!;
  t.stock[WOOD] = 0;
  p.sites = [site2.id, site2.hp, site2.needed.length, site2.local.reduce((a, v) => a + v, 0), w.tick - 6000];
  job.data[0] = 0;
  w.ai.runJob(job);
  assert.equal(site2.alive, true, 'kept while its wood is not in stock');
  // a site that waits for iron in a town with no iron and no mine waits for good (2.5 "Iron"): a
  // large outpost of an older save, placed while the conversion still ran
  research(w, t, LARGE_OUTPOST);
  const lo = findSite(w.ai, t, LARGE_OUTPOST, null)!;
  const site3 = w.logistics.placeBuilding(t, LARGE_OUTPOST, lo[0], lo[1])!;
  assert.ok(site3.needed.includes(IRON), 'it needs iron');
  t.stock[IRON] = 0;
  assert.equal(census(w.ai, t).done[50], 0, 'no mine');
  p.sites = [site3.id, site3.hp, site3.needed.length, site3.local.reduce((a, v) => a + v, 0), w.tick - 6000];
  job.data[0] = 0;
  w.ai.runJob(job);
  assert.equal(site3.alive, false, 'demolished: no iron will come');
  // with iron in stock (though another good is missing) it is only waiting
  const lo2 = findSite(w.ai, t, LARGE_OUTPOST, null)!;
  const site4 = w.logistics.placeBuilding(t, LARGE_OUTPOST, lo2[0], lo2[1])!;
  t.stock[IRON] = 5; t.stock[WOOD] = 0;
  p.sites = [site4.id, site4.hp, site4.needed.length, site4.local.reduce((a, v) => a + v, 0), w.tick - 6000];
  job.data[0] = 0;
  w.ai.runJob(job);
  assert.equal(site4.alive, true, 'kept while iron is in stock');
});

test('research: the whole table is scanned; nothing available stays open; another town\'s project is never doubled', { skip }, () => {
  const w = mission4();
  const t = townOf(w, AMAZONS);
  const eco = w.economy, p = eco.players[AMAZONS]!, pre = w.ai.prerequisites[AMAZONS];
  // a second Amazon town researching invention X
  const f = w.entities.find(e => e.kind === 0 && e.town === t.id && (e.oid & 0xffff) === FOUNDER && e.inside < 0)
    ?? w.spawnUnit(AMAZONS, FOUNDER, t.x + 3, t.y + 3, t.id);
  let site: [number, number] | null = null;
  for (const [x, y] of siteCells(t.x, t.y, 160)) if (!site && w.ai.siteValid(AMAZONS, x & (w.size - 1), y & (w.size - 1))) site = [x & (w.size - 1), y & (w.size - 1)];
  assert.ok(site && w.logistics.found(f, site[0], site[1], false), 'a second town');
  const t2 = eco.towns[eco.towns.length - 1];
  for (let i = 0; i < p.costs.length; i++) p.progress[i] = 0;
  const first = pickResearch(w.ai.plus, t);
  const stonemason = ruleOf(w.ai, t, 27)!.invention;
  assert.equal(first, stonemason, 'the gatherers\' inventions first');
  t2.research = first;
  const done = (i: number) => eco.researched(p, i);
  let n = 0;
  for (;;) {
    const i = pickResearch(w.ai.plus, t);
    if (i < 0) break;
    assert.notEqual(i, t2.research, 'not the other town\'s project');
    assert.ok((pre[i] ?? []).every(q => q < 0 || done(q)), 'prerequisites complete');
    p.progress[i] = p.costs[i];
    assert.ok(++n <= 200, 'the picks come to an end');
  }
  // only the other town's project (and what needs it) may be left
  for (let i = 0; i < p.costs.length; i++) {
    const open = !done(i) && i !== t2.research && (pre[i] ?? []).every(q => q < 0 || done(q));
    assert.equal(open, false, `invention ${i} left open`);
  }
  // the laboratory re-scan: a town whose first laboratory is active and that has no project picks one
  for (let i = 0; i < p.costs.length; i++) p.progress[i] = 0;
  t2.research = -1;
  const lab = w.ai.list(t, LAB)[0];
  assert.ok(lab?.active, 'the Amazon town has an active laboratory');
  t.research = -1;
  ecoOf(w.ai.plus, t.id).scan = -1000;
  economyPhase(w, t, 0);
  assert.ok(t.research >= 0, 're-scan chose a project');
  // a laboratory becoming active keeps a running project (the original replaces it)
  const running = t.research;
  w.ai.labActive(t);
  assert.equal(t.research, running);
});

test('founding: founders without a mission are released, a founder inside a building is not taken, a mission without a site releases its founder, a ship trip keeps the mission', { skip }, () => {
  const w = mission4();
  steps(w, 200);
  const t = townOf(w, AMAZONS);
  const ps = w.ai.players[AMAZONS]!;
  const x = expOf(w.ai.plus, AMAZONS);
  const f = w.spawnUnit(AMAZONS, FOUNDER, t.x + 4, t.y + 4, t.id);
  w.economy.joinTown(f, t);
  // group 54 without a mission (an earlier build's quirk): released at the think
  f.group = Grp.Founder;
  x.found = 0;
  w.ai.plus.expansionThink(ps);
  assert.ok(f.group === Grp.None || x.found !== 0, 'released (or taken by a new mission)');
  if (x.found) { w.sched.cancel(x.found); x.found = 0; f.group = Grp.None; }
  // a founder on a leisure visit inside a building is "free" by the dispatcher's test, but not taken
  const house = w.ai.list(t, HOUSE)[0];
  const others = w.entities.filter(e => e.kind === 0 && e.town === t.id && (e.oid & 0xffff) === FOUNDER && e.id !== f.id && e.inside < 0);
  for (const o of others) o.group = 99;
  w.motion.vacate(f); w.putInside(f, house); f.idle = -1;
  const job = w.sched.create(AiJob.Founding, AMAZONS, 1, [t.id, 0, 0, 0, 0]);
  x.found = job.id; x.start = w.tick;
  assert.equal(w.ai.runJob(job), 0, 'no founder outside: the mission ends');
  assert.equal(f.group, Grp.None, 'the visitor was not taken');
  // aboard a ship (add-on): the mission waits and keeps its founder
  w.logistics.leave(f);
  steps(w, 40);
  assert.ok(f.inside < 0);
  const ship = w.spawnUnit(AMAZONS, PORTER, t.x + 6, t.y + 6, t.id);   // stands in for a transport ship: a unit
  const j2 = w.sched.create(AiJob.Founding, AMAZONS, 1, [t.id, f.id, 0, 0, 0]);
  f.group = Grp.Founder;
  x.found = j2.id; x.start = w.tick;
  f.inside = ship.id;
  assert.equal(w.ai.runJob(j2), 50, 'the mission goes on');
  assert.equal(f.group, Grp.Founder);
  assert.equal(x.found, j2.id);
  f.inside = -1;
  // no site anywhere (every block owned): the mission ends and the founder is free again
  const owner = w.territory.owner.slice();
  w.territory.owner.fill(t.id);
  assert.equal(w.ai.runJob(j2), 0, 'no site: the mission ends');
  assert.equal(f.group, Grp.None, 'the founder is released');
  assert.equal(x.found, 0);
  w.territory.owner.set(owner);
  for (const o of others) o.group = Grp.None;
});

test('Enhanced snapshot round trip: the enhanced state restores, hashes the same and plays on identically', { skip }, () => {
  const a = mission4();
  steps(a, 6000);
  const plus = a.ai.plus.state;
  assert.ok(a.ai.plus.active(), 'enhanced state in use');
  assert.ok(plus.towns.some(s => s && s.plan.need && s.eco.full), 'planner and economy state filled');
  assert.ok(plus.nations.some(n => n && n.exp.landAt !== undefined), 'expansion state filled');
  const snap = JSON.parse(JSON.stringify(a.snapshot()));
  const tr = a.terrain;
  const b = World.restore({ ...tr, height: tr.height.slice(), cls: tr.cls.slice(), tile: tr.tile.slice() }, snap, a.rules, a.weapons);
  // a load leaves every research cursor at 0 (ai-diplomacy-trade.md 1.11): compare from that state
  a.ai.resetCursors();
  assert.equal(b.edition, 'enhanced');
  assert.equal(b.hash(), a.hash(), 'restored state hashes the same');
  steps(a, 3000); steps(b, 3000);
  assert.equal(b.hash(), a.hash(), 'continues identically');
  // older Enhanced saves (snapshot 27) hold the placeholder states: they load and fill in on use
  const old = JSON.parse(JSON.stringify(a.snapshot()));
  for (const s of old.ai.plus.towns) if (s) { s.eco = { v: 0 }; s.plan = { v: 0 }; }
  for (const n of old.ai.plus.nations) if (n) n.exp = { v: 0 };
  const c = World.restore({ ...tr, height: tr.height.slice(), cls: tr.cls.slice(), tile: tr.tile.slice() }, old, a.rules, a.weapons);
  steps(c, 600);
  assert.ok(c.ai.plus.state.towns.some(s => s && Array.isArray(s.plan.need) && Array.isArray(s.eco.full)), 'fields filled in');
});
