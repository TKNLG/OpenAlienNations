// The computer player's look across the water under the vision switch (docs/game/enhanced-edition.md
// 2.13 "Step 2, round 6"): a free ship of the nation (a warship on its patrol, else a transport the naval
// planner holds idle) sails to a cell from which its own sight covers the town hall of a target across
// the water, waits there for the knowledge's update and goes back; the look is the knowledge's own
// (`Sight.update`). The explorer want counts only a look a scout can walk to. Island worlds need AN_GOLD.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { DATA, GOLD, HAS_GOLD, dataReader, rulesOf } from './helpers/mission.ts';
import { World, SUB, type Entity, type WorldSnapshot } from '../src/engine/world.ts';
import { HumanRule, type Town } from '../src/engine/economy.ts';
import { parseMdb } from '../src/formats/mission.ts';
import { parseOs } from '../src/formats/os.ts';
import { parseIdb } from '../src/formats/idb.ts';
import { CLASS_TILESET } from '../src/world/terrain.ts';
import { aoPickTables } from '../src/world/addon-terrain.ts';
import { animalTypeCount } from '../src/formats/addon.ts';
import { buildGeneratedWorld } from '../src/world/free-play.ts';
import { applyFreePlay, spDefaults } from '../src/client/frontend/freeplay.ts';
import { AiJob, U } from '../src/engine/ai-defs.ts';
import { NJ, ShipType } from '../src/engine/naval.ts';
import { scoutLook, shipLookNow, militaryThink } from '../src/engine/ai-plus/military.ts';

const skip = !existsSync(`${DATA}/dv.odb`) && 'AN_DATA not set';
const skipGold = !HAS_GOLD && 'AN_GOLD data not found';
const V = HumanRule.Vision;
const RACE_DIRS = ['AMAZONS', 'PIMONS', 'SAJIKI'];
/** the explore job's data slots of a look trip: target town id + 1, start tick (ai-plus/military.ts) */
const LT_TOWN = 4, LT_START = 5;

/** island free play (tools/ai-bench.ts --addon --mode ai3): the generated map and its setup */
function islandGen(seed: number) {
  const read = dataReader(GOLD);
  const base = parseMdb(read('InfiniteAO.mdb')!)[0];
  const m0 = applyFreePlay(base, spDefaults(), seed);
  const m = { ...m0, races: m0.races.map(r => ({ ...r, present: true, computer: true })) };
  const rules = rulesOf(GOLD, true);
  const pickOf = (n: string) => parseOs(read(`${n}.os`)!).pick;
  const hallOf = (race: number) => { const r = rules.rules.get(((race << 16) | 40) >>> 0); return r ? { sizeX: r.sizeX, sizeY: r.sizeY, radius: r.radius || 25 } : undefined; };
  const g = buildGeneratedWorld(m, { player: 0, hallOf, pick: CLASS_TILESET.map(pickOf), aoPick: aoPickTables(pickOf), animalTypes: animalTypeCount(rules.rules) });
  return { m, rules, g };
}
function islandWorld(seed: number, humanRules: number): World {
  const { m, rules, g } = islandGen(seed);
  return new World(g.terrain, g.result.objects, rules.rules, {
    races: m.races, costs: rules.inventions.map(l => l.map(i => i.cost)), prerequisites: rules.inventions.map(l => l.map(i => i.prerequisites)),
    goals: m.goals, weapons: rules.weapons, orders: [], lists: g.result.lists, edition: 'enhanced', humanRules,
  });
}
/** a land free play with three computer players */
function landWorld(seed: number, humanRules: number): World {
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
    goals: m.goals, weapons: rules.weapons, orders: [], lists: g.result.lists, edition: 'enhanced', humanRules,
  });
}

const cell = (e: Entity): [number, number] => [Math.floor(e.x / SUB), Math.floor(e.y / SUB)];
/** a free land cell of the town's island near its town hall */
function landCell(w: World, t: Town): [number, number] {
  for (let r = 3; r < 20; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    const x = (t.x + dx) & (w.size - 1), y = (t.y + dy) & (w.size - 1);
    if (w.islandAt(x, y) === w.islandAt(t.x, t.y) && !w.occupied(x, y) && w.motion.free(x, y)) return [x, y];
  }
  throw new Error('no free cell');
}
const shipFree = (w: World, x: number, y: number) => w.shipBlocked[((y & (w.size - 1)) << w.bits) | (x & (w.size - 1))] === 0;
const sea = (w: World, x: number, y: number) => w.naval.seaComp[((y & (w.size - 1)) << w.bits) | (x & (w.size - 1))];
const wrap = (w: World, d: number) => { const n = w.size; return ((d % n) + n + n / 2) % n - n / 2; };
const d2 = (w: World, ax: number, ay: number, bx: number, by: number) => wrap(w, ax - bx) ** 2 + wrap(w, ay - by) ** 2;

/**
 * For the looker `race`: a town of another race on another island, a cell a ship may use within sight r
 * of its town hall (with a cell's margin) and a start cell in the same sea 16..30 cells from that town
 * hall (out of the ship's sight); or, `inland`, a town whose town hall no ship cell within r sees
 */
function setting(w: World, race: number, r: number, inland = false): { t: Town; start: [number, number] } | null {
  const mine = w.economy.towns.filter(t => t.alive && t.race === race);
  for (const t of w.economy.towns) {
    if (!t.alive || t.race === race || mine.some(o => w.islandAt(o.x, o.y) === w.islandAt(t.x, t.y))) continue;
    let look: [number, number] | null = null;
    for (let dy = 1 - r; dy < r && !look; dy++) for (let dx = 1 - r; dx < r; dx++) if (dx * dx + dy * dy < (r - 1) * (r - 1) && shipFree(w, t.x + dx, t.y + dy)) { look = [t.x + dx, t.y + dy]; break; }
    if (inland) {
      let any = false;
      for (let dy = 1 - r; dy < r; dy++) for (let dx = 1 - r; dx < r; dx++) if (dx * dx + dy * dy < r * r && shipFree(w, t.x + dx, t.y + dy)) any = true;
      if (!any) return { t, start: [0, 0] };
      continue;
    }
    if (!look) continue;
    for (let rr = 16; rr <= 30; rr++) for (let a = 0; a < 64; a++) {
      const x = (t.x + Math.round(rr * Math.cos(a / 10))) & (w.size - 1), y = (t.y + Math.round(rr * Math.sin(a / 10))) & (w.size - 1);
      if (shipFree(w, x, y) && sea(w, x, y) === sea(w, look[0], look[1]) && d2(w, x, y, t.x, t.y) >= (r + 2) ** 2) return { t, start: [x, y] };
    }
  }
  return null;
}

/** a world with the looker's warship (Pimmons, sight 10) or transport ready at a start cell, the target known and never looked at */
function ready(kind: 'warship' | 'transport', humanRules: number = V, inland = false) {
  const looker = 1;
  for (let seed = 1; seed <= 12; seed++) {
    const w = islandWorld(seed, humanRules);
    const r = w.rules.get(((looker << 16) | (kind === 'warship' ? ShipType.Light : ShipType.Transport)) >>> 0)!.radius;
    const s = setting(w, looker, r, inland);
    if (!s) continue;
    const home = w.economy.towns.find(t => t.alive && t.race === looker)!;
    const ps = w.ai.players[looker]!;
    ps.profile = 0;   // a personality that attacks first
    // a transport makes towns across the water reachable (2.9 "Reach"); kept busy (no trip) unless it is the looker
    const at = inland ? w.naval.spiral(home.x, home.y, 60, (x, y) => shipFree(w, x, y))! : s.start;
    const tr = w.spawnUnit(looker, ShipType.Transport, ...at, home.id);
    w.naval.registerShip(looker, tr);
    let ship = tr;
    if (kind === 'warship') {
      w.naval.planner(looker)!.ships.find(x => x.id === tr.id)!.state = 4;
      ship = w.spawnUnit(looker, ShipType.Light, ...s.start, home.id);
      w.logistics.assign(ship, AiJob.Explore, 1, [0, 0, 0, 0]);
    }
    const sight = w.ai.plus.sight;
    if (sight) sight.nation(looker)!.towns.set(s.t.id, { id: s.t.id, race: s.t.race, x: s.t.x, y: s.t.y, seen: w.tick, look: -1, def: -1 });
    return { w, looker, ship, target: s.t, r, seed };
  }
  throw new Error('no island world with a setting');
}

test('round 6: a warship sails to a cell from which its own sight covers the town hall across the water; the look is the knowledge\'s; then it patrols again', { skip: skipGold }, () => {
  const { w, looker, ship, target, r } = ready('warship');
  const id = shipLookNow(w.ai.plus, looker);
  assert.equal(id, ship.id, 'the warship takes the trip');
  const j = w.sched.get(ship.job)!;
  assert.equal(j.kind, AiJob.Explore);
  assert.equal(j.data[LT_TOWN], target.id + 1, 'the trip is for the target');
  assert.ok(ship.path && d2(w, ship.goalX, ship.goalY, target.x, target.y) < r * r, 'its way ends within its sight of the town hall');
  assert.equal(shipLookNow(w.ai.plus, looker), ship.id, 'one trip at a time');
  const start = j.data[LT_START];
  const rec = () => w.ai.plus.sight!.record(looker, target.id)!;
  let t = 0;
  while (rec().look < start && t++ < 6000) w.step();
  assert.ok(rec().look >= start, 'the knowledge has a look at the town hall');
  assert.ok(d2(w, ...cell(ship), target.x, target.y) < r * r, 'made by the ship standing within its sight');
  assert.ok(rec().def >= 0, 'with the defence seen');
  for (let k = 0; k < 200 && (w.sched.get(ship.job)?.data[LT_TOWN] ?? 0) > 0; k++) w.step();
  const pj = w.sched.get(ship.job)!;
  assert.equal(pj.kind, AiJob.Explore, 'the warship keeps its patrol');
  assert.equal(pj.data[LT_TOWN], 0, 'the trip is over');
  assert.equal(shipLookNow(w.ai.plus, looker), -1, 'looked at lately: no new trip');
});

test('round 6: an idle transport of the naval planner takes the trip when no warship can; a request takes it back at once; after the look it sails home and the job ends', { skip: skipGold }, () => {
  const a = ready('transport');
  assert.equal(shipLookNow(a.w.ai.plus, a.looker), a.ship.id, 'the idle transport takes the trip');
  assert.equal(a.w.sched.get(a.ship.job)!.kind, AiJob.Explore);
  // the planner needs it: a request takes it at once (the trip ends, no army waits for a look)
  const home = a.w.economy.towns.find(t => t.alive && t.race === a.looker)!;
  const req = a.w.naval.request(a.looker, 1, 0, home.x, home.y, a.target.x, a.target.y, 1);
  assert.ok(req > 0);
  assert.equal(a.w.sched.get(a.ship.job)!.kind, NJ.Sail, 'sailing for the request');
  assert.equal(shipLookNow(a.w.ai.plus, a.looker), -1, 'a transport working for the planner is not free');
  // another world: the trip runs to its end
  const b = ready('transport');
  shipLookNow(b.w.ai.plus, b.looker);
  const start = b.w.sched.get(b.ship.job)!.data[LT_START];
  const rec = () => b.w.ai.plus.sight!.record(b.looker, b.target.id)!;
  let t = 0;
  while ((rec().look < start || b.ship.job) && t++ < 8000) b.w.step();
  assert.ok(rec().look >= start, 'looked at');
  assert.equal(b.ship.job, 0, 'the explore job ended');
  const bh = b.w.economy.towns.find(x => x.alive && x.race === b.looker)!;
  assert.ok(b.ship.path && d2(b.w, b.ship.goalX, b.ship.goalY, bh.x, bh.y) < d2(b.w, ...cell(b.ship), bh.x, bh.y), 'sailing back toward its town');
});

test('round 6: no trip to a town hall no ship can see from the sea, none without the switch', { skip: skipGold }, () => {
  const a = ready('transport', V, true);
  assert.equal(shipLookNow(a.w.ai.plus, a.looker), -1, 'inland: no trip');
  const b = ready('warship', HumanRule.Happiness | HumanRule.Food | HumanRule.Hauling);
  assert.equal(b.w.ai.plus.sight, null);
  assert.equal(shipLookNow(b.w.ai.plus, b.looker), -1, 'without the switch: no trip');
});

test('round 6: an explorer is carried across the water to look at a town hall no ship can see; the look is his', { skip: skipGold }, () => {
  const { w, looker, target } = ready('transport', V, true);
  const home = w.economy.towns.find(t => t.alive && t.race === looker)!;
  const [sx, sy] = landCell(w, home);
  const scout = w.spawnUnit(looker, U.Scout, sx, sy, home.id);
  w.logistics.assign(scout, AiJob.Explore, 1, [0, 0, 0, 0]);
  const m = w.ai.plus.nation(looker).mil;
  m.exp.push(scout.id);
  militaryThink(w.ai.plus, w.ai.players[looker]!);
  assert.equal(m.aim, target.id, 'the rally faces the town no ship can see');
  assert.equal(shipLookNow(w.ai.plus, looker), -1, 'no ship trip');
  assert.equal(w.sched.get(scout.job)?.kind, NJ.Wait, 'the explorer waits for a ship');
  const pl = w.naval.planner(looker)!;
  assert.ok(pl.requests.some(r => r.state < 3 && r.waiting.includes(scout.id) && w.islandAt(r.dx, r.dy) === w.islandAt(target.x, target.y)), 'on a request to the town\'s island');
  assert.ok(scoutLook(w.ai.plus, looker), 'a look an explorer makes: one explorer stays wanted');
  const rec = () => w.ai.plus.sight!.record(looker, target.id)!;
  const start = w.tick;
  let t = 0, landed = -1;
  while (rec().look < start && t++ < 15000) {
    w.step();
    if (landed < 0 && scout.alive && scout.inside < 0 && w.islandAt(...cell(scout)) === w.islandAt(target.x, target.y)) landed = w.tick;
  }
  assert.ok(landed > 0, 'put ashore on the town\'s island');
  assert.ok(rec().look >= start, 'the town hall looked at');
  assert.ok(d2(w, ...cell(scout), target.x, target.y) < 15 * 15, 'by the scout (sight 15)');
});

test('round 6: a scout leaving a building is no explorer on his way across the water (the explorer want still sends a free scout)', { skip: skipGold }, () => {
  const w = islandWorld(1, V);
  const race = 1, home = w.economy.towns.find(t => t.alive && t.race === race)!;
  home.population = 30;
  const a = w.spawnUnit(race, U.Scout, ...landCell(w, home), home.id);
  const b = w.spawnUnit(race, U.Scout, ...landCell(w, home), home.id);
  // b leaves the town hall (the leave job 0x0D, the same kind as a ship's leave job)
  b.job = w.sched.create(NJ.LeaveShip, b.id, 10, [home.hall, 0, 0]).id;
  militaryThink(w.ai.plus, w.ai.players[race]!);
  assert.equal(w.sched.get(a.job)?.kind, AiJob.Explore, 'the free scout is sent exploring');
  assert.ok(w.ai.plus.nation(race).mil.exp.includes(a.id));
});

test('round 6: a look trip survives a save in the middle (the explore job\'s data), the same hash after it', { skip: skipGold }, () => {
  const { w, looker, ship, seed } = ready('warship');
  shipLookNow(w.ai.plus, looker);
  for (let i = 0; i < 120; i++) w.step();
  assert.ok((w.sched.get(ship.job)?.data[LT_TOWN] ?? 0) > 0, 'on its trip');
  const snap = JSON.parse(JSON.stringify(w.snapshot())) as WorldSnapshot;
  const r = World.restore(islandGen(seed).g.terrain, snap, w.rules, w.weapons);
  assert.equal(r.hash(), w.hash(), 'the same hash at once');
  assert.equal(r.sched.get(ship.job)?.data[LT_TOWN], w.sched.get(ship.job)?.data[LT_TOWN], 'the trip restored');
  for (let i = 0; i < 400; i++) { w.step(); r.step(); }
  assert.equal(r.hash(), w.hash(), 'the same course after it');
});

test('round 6: the explorer want counts only a look a scout can walk to (island: across the water, none; land: kept)', { skip: skipGold }, () => {
  // island: the rally faces a town across the water that needs a look, nothing is left to explore
  const { w, looker, target } = ready('transport');
  const sight = w.ai.plus.sight!;
  sight.nation(looker)!.explored.fill(1);
  const home = w.economy.towns.find(t => t.alive && t.race === looker)!;
  home.population = 30;
  // (the explorers are decided before the rally in the think: the second think sees the aim)
  militaryThink(w.ai.plus, w.ai.players[looker]!);
  militaryThink(w.ai.plus, w.ai.players[looker]!);
  assert.equal(w.ai.plus.nation(looker).mil.aim, target.id, 'the rally faces the town across the water');
  assert.equal(scoutLook(w.ai.plus, looker), undefined, 'no look a scout can walk to');
  assert.equal(w.ai.town(home.id)!.C[U.Scout], 0, 'no explorer wanted');
  // land: a hostile town on the same landmass that needs a look keeps the explorer wanted
  if (!existsSync(`${DATA}/dv.odb`)) return;
  const l = landWorld(1, V);
  const ls = l.ai.plus.sight!;
  const lt = l.economy.towns.find(t => t.alive && t.race === 0)!, other = l.economy.towns.find(t => t.alive && t.race === 1)!;
  l.ai.players[0]!.profile = 0;
  ls.nation(0)!.towns.set(other.id, { id: other.id, race: 1, x: other.x, y: other.y, seen: l.tick, look: -1, def: -1 });
  ls.nation(0)!.explored.fill(1);
  lt.population = 30;
  militaryThink(l.ai.plus, l.ai.players[0]!);
  militaryThink(l.ai.plus, l.ai.players[0]!);
  assert.equal(l.ai.plus.nation(0).mil.aim, other.id);
  assert.ok(scoutLook(l.ai.plus, 0), 'a look a scout can walk to');
  assert.equal(l.ai.town(lt.id)!.C[U.Scout], 1, 'an explorer wanted');
});

void skip;
