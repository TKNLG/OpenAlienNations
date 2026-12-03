// The Enhanced computer player under the human rules, step 2 round 3 (docs/game/enhanced-edition.md
// 2.13 "Step 2, round 3"): crops and wood carried straight to a luxury works (the player's delivery
// order), and repairs (a cap per town, expansion first, the defence first while the town is under
// attack, then the most valuable decayed building). Everything acts only with the happiness switch; without it the
// routines are never called (the hash identity of whole worlds is checked with the benchmark,
// enhanced-edition.md section 4). Needs AN_DATA.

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
import { U, B } from '../src/engine/ai-defs.ts';
import { LJ, BJ } from '../src/engine/logistics.ts';
import { humanRepairs } from '../src/engine/ai-plus/needs.ts';
import { repairTarget } from '../src/engine/ai-plus/economy.ts';
import { milTown } from '../src/engine/ai-plus/military.ts';
import { findSite, ruleOf } from '../src/engine/ai-plus/sites.ts';

const skip = !existsSync(`${DATA}/dv.odb`) && 'AN_DATA not set';
const RACE_DIRS = ['AMAZONS', 'PIMONS', 'SAJIKI'];
const H = HumanRule;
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
/** a completed building of `type` for town t at the site finder's site (not staffed) */
function built(w: World, t: Town, type: number): Entity {
  const r = ruleOf(w.ai, t, type)!, p = w.economy.players[t.race]!;
  if (r.invention >= 0) p.progress[r.invention] = p.costs[r.invention];
  const site = findSite(w.ai, t, type, null);
  assert.ok(site, `a site for ${type}`);
  const b = w.logistics.placeBuilding(t, type, site![0], site![1])!;
  w.logistics.complete(b);
  for (let l = 0; l < t.lists.length; l++) t.lists[l] = t.lists[l].filter(id => id !== b.id);
  t.workerReqs = t.workerReqs.filter(([, id]) => id !== b.id);
  return b;
}
/** the building a unit's builder job works on (undefined: none) */
function building(w: World, u: Entity): Entity | undefined {
  const j = u.job ? w.sched.get(u.job) : undefined;
  return j && !j.cancelled && j.kind === LJ.Builder ? w.get(j.data[BJ.Building]) : undefined;
}
/** a free builder of town t near building b */
function builderAt(w: World, t: Town, b: Entity): Entity {
  const u = w.spawnUnit(t.race, U.Builder, ...cell(b), t.id);
  w.economy.joinTown(u, t);
  return u;
}
/** the town's free builders taken out (the start town's builder works its first sites) */
function noBuilders(w: World, t: Town): void {
  for (const u of w.entities.filter(e => e.kind === 0 && e.alive && e.town === t.id && (e.oid & 0xffff) === U.Builder)) w.removeEntity(u);
}
/** run the economy job's phase 0 of town t (gathering, the crop ring, repairs, ...) */
function economy0(w: World, t: Town): void {
  const job = w.sched.get(w.ai.town(t.id)!.economy)!;
  job.data[0] = 0; w.ai.runJob(job);
}

// ---------------------------------------------------------------- repairs

test('repairs: only with the happiness switch; the nearest free builder repairs a building below 75 %, one at a time', { skip }, () => {
  assert.equal(humanRepairs(freePlay(0, false).ai), false);
  assert.equal(humanRepairs(freePlay(H.Food | H.Hauling, false).ai), false);
  for (const rules of [H.Happiness, 0]) {
    const w = freePlay(rules);
    steps(w, 300);
    const t = townOf(w, 0), p = w.economy.players[0]!;
    p.money = 1000;
    noBuilders(w, t);
    t.workerReqs = t.workerReqs.filter(([ty]) => ty !== U.Builder);
    const house = built(w, t, B.House), school = built(w, t, B.School);
    const max = ruleOf(w.ai, t, B.House)!.hp;
    house.hp = Math.trunc(max * 0.6);
    school.hp = Math.trunc(ruleOf(w.ai, t, B.School)!.hp * 0.8);   // above 75 %: left alone
    const a = builderAt(w, t, house), b = builderAt(w, t, school);
    economy0(w, t);
    if (!rules) { assert.equal(building(w, a), undefined, 'no switch: no repair'); continue; }
    const working = [a, b].filter(u => building(w, u) === house);
    assert.equal(working.length, 1, 'one builder on the house');
    assert.equal(working[0], a, 'the nearest one');
    // a second damaged building: still one repair at a time
    const farm = built(w, t, B.Farm);
    farm.hp = 10;
    economy0(w, t);
    assert.equal(building(w, b), undefined, 'the cap: the other builder stays free');
  }
});

test('repairs: expansion first: no repair while a site waits for a builder, and the repairer goes to the site', { skip }, () => {
  const w = freePlay(H.Happiness);
  steps(w, 300);
  const t = townOf(w, 1);
  w.economy.players[1]!.money = 1000;
  noBuilders(w, t);
  t.workerReqs = t.workerReqs.filter(([ty]) => ty !== U.Builder);
  const house = built(w, t, B.House);
  house.hp = 20;
  const u = builderAt(w, t, house);
  economy0(w, t);
  assert.equal(building(w, u), house, 'repairing');
  // a new site files its builder request: the repairer is sent there
  const site = findSite(w.ai, t, B.School, null)!;
  const s = w.logistics.placeBuilding(t, B.School, site[0], site[1])!;
  assert.ok(t.workerReqs.some(([ty, id]) => ty === U.Builder && id === s.id));
  economy0(w, t);
  assert.equal(building(w, u), s, 'the repairer builds the site');
  assert.equal(t.workerReqs.some(([ty, id]) => ty === U.Builder && id === s.id), false, 'its request is withdrawn (the player\'s order)');
});

test('repairs: under attack a damaged tower first, and a second builder only for the defence', { skip }, () => {
  const w = freePlay(H.Happiness);
  steps(w, 300);
  const t = townOf(w, 2), ai = w.ai;
  w.economy.players[2]!.money = 1000;
  noBuilders(w, t);
  t.workerReqs = t.workerReqs.filter(([ty]) => ty !== U.Builder);
  const house = built(w, t, B.House), tower = built(w, t, B.Watchtower), school = built(w, t, B.School);
  house.hp = 10;
  school.hp = 10;
  tower.hp = Math.trunc(ruleOf(ai, t, B.Watchtower)!.hp * 0.9);   // above 75 %, below 95 %
  // at peace: the most valuable decayed building (the school's cost is above the house's? the order by cost)
  assert.equal(repairTarget(ai, t, false, [], false)?.oid, [house, school].sort((x, y) => {
    const r = (e: Entity) => w.rules.get(e.oid)!.cost;
    const v = (e: Entity) => r(e)[1] + r(e)[2] + 3 * r(e)[3];
    return v(y) - v(x) || x.id - y.id;
  })[0].oid);
  assert.equal(repairTarget(ai, t, false, [], true), undefined, 'defence only, at peace: nothing');
  // under attack: the tower, though it is less damaged
  milTown(ai.plus, t.id).uat = 1;
  assert.equal(repairTarget(ai, t, true, [], false), tower);
  const a = builderAt(w, t, tower), b = builderAt(w, t, house), c = builderAt(w, t, school);
  economy0(w, t);
  milTown(ai.plus, t.id).uat = 1;
  assert.equal([a, b, c].filter(u => building(w, u) === tower).length, 1, 'one builder on the tower');
  // the second builder under attack: only for the defence (the town hall is whole), so none
  economy0(w, t);
  assert.equal([a, b, c].filter(u => building(w, u)).length, 1, 'no second repair for a house');
  // a damaged town hall: the second builder goes there
  const hall = w.get(t.hall)!;
  hall.hp = Math.trunc(ruleOf(ai, t, B.TownHall)!.hp * 0.5);
  milTown(ai.plus, t.id).uat = 1;
  economy0(w, t);
  assert.equal([a, b, c].filter(u => building(w, u) === hall).length, 1, 'the second one repairs the town hall');
});

// ---------------------------------------------------------------- crops straight to the luxury works

test('own luxury: a crop picker carrying a crop delivers it to a luxury works that asks for one (the player\'s delivery order)', { skip }, () => {
  for (const rules of [H.Happiness, 0]) {
    const w = freePlay(rules);
    steps(w, 300);
    const t = townOf(w, 0), ai = w.ai, s = ai.town(t.id)!;
    const works = built(w, t, B.Luxury);
    works.active = true;
    works.needed = [0, 0, 1];
    const u = w.spawnUnit(t.race, U.Porter, ...cell(works), t.id);
    w.economy.joinTown(u, t);
    u.group = 51;
    (s.gangs ??= {})[U.Porter] = [u.id];
    u.carryGood = 0; u.carryAmount = 1;
    const job = w.sched.get(s.economy)!;
    job.data[0] = 1; ai.runJob(job);
    const j = u.job ? w.sched.get(u.job) : undefined;
    const to = j && j.kind === LJ.Transport ? w.get(j.data[1]) : undefined;
    assert.equal(to === works, !!rules, `rules ${rules}: delivering to the works`);
    assert.deepEqual(works.needed, rules ? [0, 1] : [0, 0, 1], 'one crop entry taken');
  }
});

test('own luxury: a woodcutter carrying wood delivers it to a luxury works that asks for wood; crops wait while food is below one round', { skip }, () => {
  const w = freePlay(H.Happiness);
  steps(w, 300);
  const t = townOf(w, 1), ai = w.ai, s = ai.town(t.id)!;
  const works = built(w, t, B.Luxury);
  works.active = true;
  works.needed = [0, 1];
  const cutter = w.spawnUnit(t.race, U.Woodcutter, ...cell(works), t.id);
  const picker = w.spawnUnit(t.race, U.Porter, ...cell(works), t.id);
  for (const u of [cutter, picker]) { w.economy.joinTown(u, t); u.group = 51; }
  (s.gangs ??= {})[U.Woodcutter] = [cutter.id];
  s.gangs[U.Porter] = [picker.id];
  cutter.carryGood = 1; cutter.carryAmount = 1;
  picker.carryGood = 0; picker.carryAmount = 1;
  t.population = 40; t.stock[4] = 0;   // below one round's food (8): the crop goes to the store
  const job = w.sched.get(s.economy)!;
  job.data[0] = 1; ai.runJob(job);
  const dest = (u: Entity) => { const j = u.job ? w.sched.get(u.job) : undefined; return j && j.kind === LJ.Transport ? w.get(j.data[1]) : undefined; };
  assert.equal(dest(cutter), works, 'the wood goes to the works');
  assert.equal(dest(picker), undefined, 'food first: the crop is not taken to the works');
  assert.deepEqual(works.needed, [0]);
});
