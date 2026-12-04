// The Enhanced computer player under the human rules, step 2 round 2 (docs/game/enhanced-edition.md
// 2.13 "Step 2, round 2"): the porters under the human hauling switch (no porter gang; the
// training keeps two haulers), the own luxury (crops kept for every completed luxury works, works
// that run regardless of the wood reserve, a second works by consumption), food without eating
// the stone (crop pickers for the ripe crops waiting on the farms, a farm's stone not a house's)
// and police where the criminals are (stations). Everything acts only
// with its switch; without it the routines are never
// called (the hash identity of whole worlds is checked with the benchmark, enhanced-edition.md
// section 4). Needs AN_DATA.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { DATA, rulesOf } from './helpers/mission.ts';
import { World, SUB, type Entity } from '../src/engine/world.ts';
import { HumanRule, type Town } from '../src/engine/economy.ts';
import { parseMdb } from '../src/formats/mission.ts';
import { parseOs } from '../src/formats/os.ts';
import { parseIdb } from '../src/formats/idb.ts';
import { CLASS_TILESET } from '../src/world/terrain.ts';
import { buildGeneratedWorld } from '../src/world/free-play.ts';
import { applyFreePlay, spDefaults } from '../src/client/frontend/freeplay.ts';
import { census, trainOne } from '../src/engine/ai-town.ts';
import { Grp, U, B } from '../src/engine/ai-defs.ts';
import { LJ, HV, NC } from '../src/engine/logistics.ts';
import {
  cropRing, luxWanted, luxCrops, luxTarget, luxWorks, ownLux, farmTarget, farmStone, cropsWaiting, stoneLeft,
  policeTarget, criminalsOf, dueResearch, humanPolice, cropPickers, humanPickers,
} from '../src/engine/ai-plus/needs.ts';
import { humanHauling, planOf } from '../src/engine/ai-plus/planner.ts';
import { ecoOf } from '../src/engine/ai-plus/economy.ts';
import { findSite, ruleOf } from '../src/engine/ai-plus/sites.ts';

const skip = !existsSync(`${DATA}/dv.odb`) && 'AN_DATA not set';
const RACE_DIRS = ['AMAZONS', 'PIMONS', 'SAJIKI'];
const H = HumanRule;
const WOOD = 1, CROP = 0, FOOD = 4;
/** a free-play world with three computer players (as tools/ai-bench.ts --mode ai3) */
function freePlay(humanRules: number, ai = true, seed = 1): World {
  const rules = rulesOf(DATA, false);
  const pick = CLASS_TILESET.map(name => parseOs(readFileSync(`${DATA}/${name}.os`)).pick);
  const idb = RACE_DIRS.map(d => parseIdb(readFileSync(`${DATA}/${d}/DV.idb`)));
  const hallOf = (race: number) => { const r = rules.rules.get(((race << 16) | 40) >>> 0); return r ? { sizeX: r.sizeX, sizeY: r.sizeY, radius: r.radius || 25 } : undefined; };
  const base = parseMdb(readFileSync(`${DATA}/Infinite.mdb`))[0];
  const m0 = applyFreePlay(base, spDefaults(), seed);
  const m = { ...m0, races: m0.races.map(r => ({ ...r, present: true, computer: true })) };
  const g = buildGeneratedWorld(m, { player: 0, hallOf, pick });
  return new World(g.terrain, g.result.objects, rules.rules, {
    races: m.races, costs: idb.map(l => l.map(i => i.cost)), prerequisites: idb.map(l => l.map(i => i.prerequisites)),
    goals: m.goals, weapons: rules.weapons, orders: [], lists: g.result.lists, edition: 'enhanced', humanRules, ai,
  });
}
const townOf = (w: World, race: number) => w.economy.towns.find(t => t.alive && t.race === race)!;
const steps = (w: World, n: number) => { for (let i = 0; i < n; i++) w.step(); };
const cell = (e: Entity): [number, number] => [Math.floor(e.x / SUB), Math.floor(e.y / SUB)];
const porters = (w: World, t: Town) => w.entities.filter(e => e.kind === 0 && e.alive && e.town === t.id && (e.oid & 0xffff) === U.Porter);
/** a completed building of `type` for town t at the site finder's site, staffed when `staff` */
function built(w: World, t: Town, type: number, staff = true): Entity {
  const r = ruleOf(w.ai, t, type)!, p = w.economy.players[t.race]!;
  if (r.invention >= 0) p.progress[r.invention] = p.costs[r.invention];
  const site = findSite(w.ai, t, type, null);
  assert.ok(site, `a site for ${type}`);
  const b = w.logistics.placeBuilding(t, type, site![0], site![1])!;
  w.logistics.complete(b);
  for (let l = 0; l < t.lists.length; l++) t.lists[l] = t.lists[l].filter(id => id !== b.id);
  t.workerReqs = t.workerReqs.filter(([, id]) => id !== b.id);
  if (staff) {
    const op = w.spawnUnit(t.race, r.operator, ...cell(b), t.id);
    w.economy.joinTown(op, t);
    w.motion.vacate(op); w.putInside(op, b); w.logistics.unitEntered(op, b);
  }
  return b;
}

// ---------------------------------------------------------------- hauling

test('hauling: under the switch the computer town keeps no porter gang; without it the gang hauls', { skip }, () => {
  for (const [rules, gang] of [[0, true], [H.Hauling, false], [H.Happiness | H.Food | H.Hauling, false]] as const) {
    const w = freePlay(rules);
    assert.equal(humanHauling(w.ai), !gang);
    steps(w, 3000);
    for (const race of [0, 1, 2]) {
      const t = townOf(w, race);
      const inGang = porters(w, t).filter(e => e.group === Grp.Porters).length;
      assert.equal(inGang > 0, gang, `rules ${rules}, race ${race}: ${inGang} porters in the gang`);
      assert.equal(w.logistics.haulGroup(t), gang ? Grp.Porters : Grp.None);
    }
  }
});

test('hauling: the training keeps two porters that are not promised to orders', { skip }, () => {
  const w = freePlay(H.Hauling);
  const t = townOf(w, 0), ai = w.ai, s = ai.town(t.id)!;
  const p = porters(w, t);
  assert.equal(p.length, 2, 'the free-play start: two porters');
  // a woodcutter order is wanted: with two porters nobody is taken
  s.train = [[U.Woodcutter, 0]];
  const school = built(w, t, B.School, false);
  trainOne(ai, t, s, census(ai, t), true);
  assert.equal(school.queue.length, 0, 'two porters: no order');
  assert.equal(s.train.length, 1, 'the want stays queued');
  // a third porter: the order is given
  const extra = w.spawnUnit(t.race, U.Porter, ...cell(p[0]), t.id);
  w.economy.joinTown(extra, t);
  trainOne(ai, t, s, census(ai, t), true);
  assert.equal(school.queue.length, 1, 'three porters: one order');
  // the Classic gate (without the switch's flag) still asks for a porter gang
  s.train = [[U.Woodcutter, 0]];
  trainOne(ai, t, s, census(ai, t), false);
  assert.equal(school.queue.length, 1, 'no gang: no order on the computer rules');
});

test('hauling: under the human porter rule the computer towns grow (step 1 froze them at 4 people)', { skip }, () => {
  const w = freePlay(H.Happiness | H.Food | H.Hauling, true, 1);
  steps(w, 12000);
  for (const race of [0, 1, 2]) assert.ok(townOf(w, race).population >= 12, `race ${race}: ${townOf(w, race).population} people`);
});

// ---------------------------------------------------------------- the own luxury

test('own luxury: wanted from the threshold less its lead, only with the happiness switch', { skip }, () => {
  for (const [rules, on] of [[H.Happiness, true], [H.Food | H.Hauling, false], [0, false]] as const) {
    const w = freePlay(rules, false);
    const t = townOf(w, 1);
    t.population = 24;
    assert.equal(luxWanted(w.ai, t), false);
    t.population = 25;
    assert.equal(luxWanted(w.ai, t), on, `rules ${rules}`);
  }
});

test('own luxury: the crop ring keeps two runs of crops for every completed works, also below the food goal', { skip }, () => {
  const w = freePlay(H.Happiness, false);
  const plus = w.ai.plus, t = townOf(w, 0);
  t.population = 40; t.capacity = 100;
  const works = built(w, t, B.Luxury, false);
  assert.equal(works.active, false, 'completed, not staffed: still counted');
  assert.deepEqual(luxWorks(w.ai, t), { done: 1, active: 0 });
  assert.equal(luxCrops(w.ai, t), 4);
  // between one round (8) and the goal (18): fewer crops than kept: ring 0
  t.stock[CROP] = 2; t.stock[FOOD] = 10;
  cropRing(plus, t);
  assert.equal(t.cropPct, 0);
  // the crops beyond those kept become food
  t.stock[CROP] = 6;
  cropRing(plus, t);
  assert.equal(t.cropPct, 100);
  // below one round's food: food first, every crop is converted now
  t.stock[CROP] = 10; t.stock[FOOD] = 3;
  cropRing(plus, t);
  assert.deepEqual([t.stock[CROP], t.stock[FOOD], t.cropPct], [0, 43, 100]);
  // a crop store at its capacity: the crops beyond the four are converted now, four stay
  t.capacity = 30; t.stock[CROP] = 27; t.stock[FOOD] = 10;
  cropRing(plus, t);
  assert.equal(t.stock[CROP], 22, 'the food store takes 20 food: 5 crops');
  t.capacity = 100; t.stock[CROP] = 97; t.stock[FOOD] = 10;
  cropRing(plus, t);
  assert.deepEqual([t.stock[CROP], t.stock[FOOD]], [75, 98]);
  // a full luxury store needs no crops: at the goal with crops piling up, ring 100
  t.stock[ownLux(t)] = 20; t.stock[CROP] = 7; t.stock[FOOD] = 30;
  cropRing(plus, t);
  assert.equal(t.cropPct, 100);
});

test('own luxury: a works runs regardless of the wood reserve while the own luxury is wanted', { skip }, () => {
  for (const rules of [H.Happiness, 0]) {
    const w = freePlay(rules, true);
    steps(w, 200);
    const t = townOf(w, 0);
    const b = built(w, t, B.Luxury);
    assert.equal(b.active, true);
    t.population = 30;
    const reserve = planOf(w.ai.plus, t.id).reserve[WOOD];
    t.stock[ownLux(t)] = 0; t.stock[WOOD] = Math.max(1, reserve - 2);
    const s = w.ai.town(t.id)!, job = w.sched.get(s.economy)!;
    job.data[0] = 0;
    w.ai.runJob(job);
    assert.equal(ecoOf(w.ai.plus, t.id).paused.includes(b.id), rules === 0, `rules ${rules}: paused at wood ${t.stock[WOOD]} below the reserve ${reserve}`);
  }
});

test('own luxury: the first works when the own luxury is wanted, a second by consumption once the first runs', { skip }, () => {
  const w = freePlay(H.Happiness, false);
  const t = townOf(w, 2), ai = w.ai;
  const c = census(ai, t);
  t.population = 20;
  assert.equal(luxTarget(ai, t, c).n, -1, 'not wanted yet: the original target stays');
  t.population = 26;
  assert.deepEqual(luxTarget(ai, t, c), { n: 1, prio: 12 }, 'one works ahead of the need');
  t.population = 31; t.open = [1000 + ownLux(t)];
  assert.deepEqual(luxTarget(ai, t, c), { n: 1, prio: 8 }, 'the need open, no works: the higher priority');
  c.all[B.Luxury] = 1; c.done[B.Luxury] = 1; c.active[B.Luxury] = 1;
  t.population = 40;
  assert.equal(luxTarget(ai, t, c).n, 1, '40 people: one works');
  t.population = 41; t.stock[ownLux(t)] = 0;
  assert.equal(luxTarget(ai, t, c).n, 2, '41 people, the works runs and the luxury is short: a second one');
  c.active[B.Luxury] = 0;
  assert.equal(luxTarget(ai, t, c).n, 1, 'the first one is not running');
  c.active[B.Luxury] = 1; t.stock[ownLux(t)] = 4;
  assert.equal(luxTarget(ai, t, c).n, 1, 'the works keeps up');
});

// ---------------------------------------------------------------- farms by what they bring

test('farms: ripe crops waiting are counted; once the map has no stone left, a farm only with its stone and two houses\' beyond the reserve', { skip }, () => {
  const w = freePlay(H.Happiness, false);
  const t = townOf(w, 0), ai = w.ai;
  w.economy.players[0]!.money = 100000;
  const c = census(ai, t);
  t.population = 50; t.capacity = 75; t.stock[FOOD] = 0; t.stock[CROP] = 0; t.foodRate = 0;
  assert.equal(stoneLeft(ai, t), true, 'the start: stone on the map');
  assert.equal(farmStone(ai, t), true);
  assert.equal(farmTarget(ai, t, c, 0), 1, 'short: one farm');
  // ripe crops on a farm's disc are counted (the crop pickers' measure)
  const farm = built(w, t, B.Farm);
  const base = ruleOf(ai, t, U.Farmer)!.product;
  const [fx, fy] = cell(farm);
  let placed = 0;
  for (let dy = -4; dy <= 4 && placed < 3; dy++) for (let dx = -4; dx <= 4 && placed < 3; dx++) {
    if (dx * dx + dy * dy < 4 || dx * dx + dy * dy >= 36 || w.occupied(fx + dx, fy + dy)) continue;
    const n = w.spawn({ cls: 2, group: 6, type: base, owner: -1, x: fx + dx, y: fy + dy, z: 0 });
    n.amount = 1; n.full = 1; placed++;
  }
  assert.deepEqual(cropsWaiting(ai, t), { ripe: 3, farms: 1 });
  // no stone left on the map: only with the farm's and two houses' stone beyond the reserve in stock
  for (const n of w.entities) if (n.kind === 2 && (w.rules.get(n.oid)?.cls === 13 || (n.oid & 0xffff) === 38)) n.alive = false;
  assert.equal(stoneLeft(ai, t), false);
  const stone = (ty: number) => ruleOf(ai, t, ty)!.cost[2];
  const need = stone(B.Farm) + 2 * stone(B.House) + planOf(ai.plus, t.id).reserve[2];
  t.stock[2] = need - 1;
  assert.equal(farmStone(ai, t), false);
  assert.ok(farmTarget(ai, t, census(ai, t), 0) <= census(ai, t).all[B.Farm], 'no further farm');
  t.stock[2] = need;
  assert.equal(farmStone(ai, t), true);
});

// ---------------------------------------------------------------- police where the criminals are

test('police: a station where a criminal lives, whatever the population; one more beyond three criminals per station', { skip }, () => {
  const w = freePlay(H.Happiness, false);
  const t = townOf(w, 1), ai = w.ai;
  // the budget open: money, and (round 5: never an upkeep beyond the income) an income to pay it from
  w.economy.players[1]!.money = 100000;
  t.income = 1000; t.overheads = 0;
  const c = census(ai, t);
  t.population = 12;
  assert.equal(policeTarget(ai, t, c, 0), -1, 'no criminal: no own want');
  const inv = (ty: number) => ruleOf(ai, t, ty)?.invention ?? -1;
  assert.equal(dueResearch(ai, t, inv).includes(inv(B.Police)), false);
  const p = porters(w, t)[0];
  const crook = () => { const u = w.spawnUnit(t.race, U.Criminal, ...cell(p), t.id); w.economy.joinTown(u, t); return u; };
  crook();
  assert.equal(criminalsOf(ai, t), 1);
  assert.equal(policeTarget(ai, t, c, 0), 1, 'a criminal in a town of 12: a station');
  assert.equal(dueResearch(ai, t, inv).includes(inv(B.Police)), false, 'its invention keeps its place in the order of the need thresholds');
  c.all[B.Police] = 1; c.active[B.Police] = 1;
  crook(); crook();
  assert.equal(policeTarget(ai, t, c, 0), -1, 'three criminals, one staffed station');
  crook();
  assert.equal(policeTarget(ai, t, c, 0), 2, 'four: a second station');
  c.active[B.Police] = 0;
  assert.equal(policeTarget(ai, t, c, 0), -1, 'one at a time: the first is not staffed');
  // the budget holds back the first station for a lone criminal, not for two
  w.economy.players[1]!.money = 0;
  t.income = 300; t.overheads = 290;
  c.all[B.Police] = 0; c.active[B.Police] = 0;
  assert.equal(policeTarget(ai, t, c, 0), 1, 'four criminals: regardless of the budget');
  const crooks = w.entities.filter(u => u.kind === 0 && u.alive && (u.oid & 0xffff) === U.Criminal && u.town === t.id);
  for (const u of crooks.slice(1)) w.removeEntity(u);
  assert.equal(criminalsOf(ai, t), 1);
  assert.equal(policeTarget(ai, t, c, 0), -1, 'a lone criminal: within the budget only');
  // without the switch: never
  const w0 = freePlay(0, false);
  assert.equal(humanPolice(w0.ai), false);
});

// ---------------------------------------------------------------- crop pickers

/** n ripe crops of the town's race on the disc of a farm */
function ripeCrops(w: World, t: Town, farm: Entity, n: number): Entity[] {
  const base = ruleOf(w.ai, t, U.Farmer)!.product, [fx, fy] = cell(farm), out: Entity[] = [];
  for (let dy = -4; dy <= 4 && out.length < n; dy++) for (let dx = -4; dx <= 4 && out.length < n; dx++) {
    if (dx * dx + dy * dy < 4 || dx * dx + dy * dy >= 36 || w.occupied(fx + dx, fy + dy)) continue;
    const c = w.spawn({ cls: 2, group: 6, type: base, owner: -1, x: fx + dx, y: fy + dy, z: 0 });
    c.amount = 1; c.full = 1; out.push(c);
  }
  return out;
}

test('crop pickers: one porter per 4 ripe crops waiting, at most one per farm, from 2 per farm on; they stay while any crop waits', { skip }, () => {
  const w = freePlay(H.Happiness, false);
  const t = townOf(w, 0), ai = w.ai;
  assert.equal(cropPickers(ai, t, 0), 0, 'no farm');
  const farm = built(w, t, B.Farm);
  const crops = ripeCrops(w, t, farm, 6);
  assert.equal(crops.length, 6);
  assert.equal(cropPickers(ai, t, 0), 1, 'one farm: at most one picker');
  const farm2 = built(w, t, B.Farm);
  ripeCrops(w, t, farm2, 3);
  assert.equal(cropsWaiting(ai, t).farms, 2);
  assert.equal(cropPickers(ai, t, 0), 2, '9 ripe crops at two farms: ceil(9 / 4) = 3, at most 2');
  // below 2 per farm: the pickers there stay, no new one
  for (const c of w.entities.filter(e => e.kind === 2 && e.amount > 0 && e.oid === crops[0].oid)) c.amount = 0;
  for (const c of crops.slice(0, 3)) c.amount = 1;
  assert.equal(cropsWaiting(ai, t).ripe, 3);
  assert.deepEqual([cropPickers(ai, t, 0), cropPickers(ai, t, 1), cropPickers(ai, t, 2)], [0, 1, 1]);
  for (const c of crops) c.amount = 0;
  assert.equal(cropPickers(ai, t, 2), 0, 'none waits: none');
  assert.equal(humanPickers(freePlay(0, false).ai), false, 'without the happiness switch: never');
});

test('crop pickers: the economy sends a porter of the gang to harvest a ripe crop on a farm', { skip }, () => {
  const w = freePlay(H.Happiness);
  steps(w, 300);
  const t = townOf(w, 0), ai = w.ai, s = ai.town(t.id)!;
  const farm = built(w, t, B.Farm);
  ripeCrops(w, t, farm, 8);
  for (let k = 0; k < 3; k++) { const p = w.spawnUnit(t.race, U.Porter, ...cell(farm), t.id); w.economy.joinTown(p, t); }
  const job = w.sched.get(s.economy)!;
  job.data[0] = 1; ai.runJob(job);   // gang sizes: the pickers join
  job.data[0] = 0; ai.runJob(job);   // gathering: they get their harvest orders
  const base = ruleOf(ai, t, U.Farmer)!.product;
  const picking = w.entities.filter(u => {
    if (u.kind !== 0 || !u.alive || u.town !== t.id || (u.oid & 0xffff) !== U.Porter || u.group !== Grp.Economy || !u.job) return false;
    const j = w.sched.get(u.job), n = j && j.kind === LJ.Harvest ? w.get(j.data[HV.Target]) : undefined;
    return !!n && (n.oid & 0xffff) === base;
  });
  assert.ok(picking.length >= 1, `${picking.length} porters picking crops`);
});

test('crop pickers: dead members leave the porter gang list in the picker branch', { skip }, () => {
  const w = freePlay(H.Happiness);
  steps(w, 300);
  const t = townOf(w, 0), ai = w.ai, s = ai.town(t.id)!;
  const farm = built(w, t, B.Farm);
  ripeCrops(w, t, farm, 8);
  const gang: Entity[] = [];
  for (let k = 0; k < 3; k++) { const p = w.spawnUnit(t.race, U.Porter, ...cell(farm), t.id); w.economy.joinTown(p, t); p.group = Grp.Economy; gang.push(p); }
  const job = w.sched.get(s.economy)!;
  job.data[0] = 1; ai.runJob(job);   // gang sizes: the pickers are listed
  const listed = [...(s.gangs?.[U.Porter] ?? [])];
  assert.ok(listed.length >= 2, `${listed.length} listed`);
  const dead = w.get(listed[0])!;
  w.removeEntity(dead);
  // the picker branch of the gathering is the one that runs (`send` drops dead members too)
  assert.ok(cropPickers(ai, t, 0) > 0, 'crop pickers wanted');
  job.data[0] = 0; ai.runJob(job);
  assert.deepEqual(s.gangs?.[U.Porter], listed.slice(1), 'the dead member left the list, the living stay');
  assert.ok(gang.some(u => u.id === dead.id));
});

test('crop pickers: the food gift reads the bush porters as `send` does (no gang, no bush porter)', { skip }, () => {
  const w = freePlay(H.Happiness);
  steps(w, 300);
  const t = townOf(w, 0), ai = w.ai, s = ai.town(t.id)!;
  const farm = built(w, t, B.Farm);
  ripeCrops(w, t, farm, 8);
  assert.ok(cropPickers(ai, t, 0) > 0, 'crop pickers wanted: the picker branch runs');
  // bushes within reach of the store, so only the empty gang tells the two readings apart
  const [hx, hy] = [t.x, t.y];
  const near = w.entities.filter(e => e.kind === 2 && e.alive && w.rules.get(e.oid)?.cls === NC.Bush && Math.max(Math.abs(cell(e)[0] - hx), Math.abs(cell(e)[1] - hy)) <= 30);
  assert.ok(near.length > 0, 'a bush near the town hall');
  // no gatherer of the food gangs: neither the hunters nor the bush porters find anything
  for (const ty of [U.Porter, U.Hunter]) for (const id of s.gangs?.[ty] ?? []) { const u = w.get(id); if (u) u.group = Grp.None; }
  s.gangs = { ...(s.gangs ?? {}), [U.Porter]: [], [U.Hunter]: [] };
  t.stock[CROP] = 0; t.stock[FOOD] = 0;
  const job = w.sched.get(s.economy)!;
  job.data[0] = 0; ai.runJob(job);
  assert.equal(t.stock[FOOD], 2, 'the +2 food gift (the switch for food is off)');
});

test('crop pickers: idle porters beyond the gang\'s size go back to group 0, not into the school; busy ones stay', { skip }, () => {
  const w = freePlay(H.Happiness);
  steps(w, 300);
  const t = townOf(w, 0), ai = w.ai, s = ai.town(t.id)!;
  const school = built(w, t, B.School, false);
  const gang: Entity[] = [];
  for (let k = 0; k < 3; k++) { const p = w.spawnUnit(t.race, U.Porter, ...cell(school), t.id); w.economy.joinTown(p, t); p.group = Grp.Economy; gang.push(p); }
  // one member is busy (a job of his own)
  const busy = gang[0];
  w.logistics.goInto(busy, school, 5);
  assert.ok(busy.job !== 0);
  assert.equal(cropPickers(ai, t, 0), 0, 'no crop waits: no picker wanted');
  const job = w.sched.get(s.economy)!;
  job.data[0] = 1; ai.runJob(job);
  for (const u of gang.slice(1)) {
    assert.equal(u.group, Grp.None, 'released to group 0');
    assert.equal(u.job, 0, 'not sent into the school (the original release would be)');
    assert.equal((s.gangs?.[U.Porter] ?? []).includes(u.id), false);
  }
  assert.equal(busy.group, Grp.Economy, 'the busy member stays until he is idle');
  assert.deepEqual(s.gangs?.[U.Porter], [busy.id]);
});
