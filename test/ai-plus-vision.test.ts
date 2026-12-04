// The computer nations' knowledge of the map under the vision switch and what the Enhanced computer
// player does with it (docs/game/enhanced-edition.md 2.13 "Step 2, round 4"): the switch, the discs
// (the same as a player's display of fog, fog-of-war.md 3 / 3.1), embassy and market reveals by
// relation, known towns at their last known position and dropped at the ruins, the snapshot round trip
// (also mid-interval, and a save of version 31), the targeting filter, the explorers' goals and the
// founding site on explored land. Worlds without the switch are checked for hash identity with the
// benchmark (enhanced-edition.md section 4). Needs AN_DATA.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { DATA, rulesOf } from './helpers/mission.ts';
import { World, SUB, SNAPSHOT_VERSION, type Entity, type WorldSnapshot } from '../src/engine/world.ts';
import { HumanRule, type Town } from '../src/engine/economy.ts';
import { parseMdb } from '../src/formats/mission.ts';
import { parseOs } from '../src/formats/os.ts';
import { parseIdb } from '../src/formats/idb.ts';
import { CLASS_TILESET } from '../src/world/terrain.ts';
import { buildGeneratedWorld } from '../src/world/free-play.ts';
import { applyFreePlay, spDefaults } from '../src/client/frontend/freeplay.ts';
import { B, U } from '../src/engine/ai-defs.ts';
import { Sight, SIGHT_EVERY } from '../src/engine/ai-plus/sight.ts';
import { attackTargets, scoutGoal } from '../src/engine/ai-plus/military.ts';
import { foundingSite } from '../src/engine/ai-plus/expansion.ts';
import { Vision } from '../src/client/vision.ts';

const skip = !existsSync(`${DATA}/dv.odb`) && 'AN_DATA not set';
const RACE_DIRS = ['AMAZONS', 'PIMONS', 'SAJIKI'];
const V = HumanRule.Vision;

function generated(seed: number) {
  const rules = rulesOf(DATA, false);
  const pick = CLASS_TILESET.map(name => parseOs(readFileSync(`${DATA}/${name}.os`)).pick);
  const idb = RACE_DIRS.map(d => parseIdb(readFileSync(`${DATA}/${d}/DV.idb`)));
  const hallOf = (race: number) => { const r = rules.rules.get(((race << 16) | 40) >>> 0); return r ? { sizeX: r.sizeX, sizeY: r.sizeY, radius: r.radius || 25 } : undefined; };
  const base = parseMdb(readFileSync(`${DATA}/Infinite.mdb`))[0];
  const m0 = applyFreePlay(base, spDefaults(), seed);
  const m = { ...m0, races: m0.races.map(r => ({ ...r, present: true, computer: true })) };
  const g = buildGeneratedWorld(m, { player: 0, hallOf, pick });
  return { rules, idb, m, g };
}
/** a free-play world with three computer players (as tools/ai-bench.ts --mode ai3) */
function freePlay(humanRules: number, edition: 'enhanced' | 'classic' = 'enhanced', seed = 1): World {
  const { rules, idb, m, g } = generated(seed);
  return new World(g.terrain, g.result.objects, rules.rules, {
    races: m.races, costs: idb.map(l => l.map(i => i.cost)), prerequisites: idb.map(l => l.map(i => i.prerequisites)),
    goals: m.goals, weapons: rules.weapons, orders: [], lists: g.result.lists, edition, humanRules,
  });
}
function restore(snap: WorldSnapshot, seed = 1): World {
  const { rules, g } = generated(seed);
  return World.restore(g.terrain, JSON.parse(JSON.stringify(snap)) as WorldSnapshot, rules.rules, rules.weapons);
}
const townOf = (w: World, race: number) => w.economy.towns.find(t => t.alive && t.race === race)!;
const steps = (w: World, n: number) => { for (let i = 0; i < n; i++) w.step(); };
const cell = (e: Entity): [number, number] => [Math.floor(e.x / SUB), Math.floor(e.y / SUB)];
/** a completed (and active) building of `type` for town t within d cells of (x, y) */
function placeNear(w: World, t: Town, type: number, x: number, y: number, dmax: number): Entity {
  const r = w.rules.get(((t.race << 16) | type) >>> 0)!, p = w.economy.players[t.race]!;
  if (r.invention >= 0) p.progress[r.invention] = p.costs[r.invention];
  for (let d = 1; d <= dmax; d++) for (let dy = -d; dy <= d; dy++) for (let dx = -d; dx <= d; dx++) {
    if (Math.max(Math.abs(dx), Math.abs(dy)) !== d) continue;
    const sx = (x + dx) & (w.size - 1), sy = (y + dy) & (w.size - 1);
    if (!w.logistics.canPlaceSite(t, r, sx, sy)) continue;
    const b = w.logistics.placeBuilding(t, type, sx, sy)!;
    w.logistics.complete(b);
    if (!b.active) w.logistics.activate(b);
    return b;
  }
  throw new Error(`no site for ${type}`);
}

test('vision switch: bit 64, Enhanced only; the knowledge exists only while it is set, for the computer nations', { skip }, () => {
  const on = freePlay(V);
  assert.ok(on.ai.plus.sight, 'made with the switch');
  assert.deepEqual([0, 1, 2].map(r => !!on.ai.plus.sight!.nation(r)), [true, true, true], 'one per computer nation');
  assert.equal(freePlay(0).ai.plus.sight, null, 'none without it');
  assert.equal(freePlay(HumanRule.Happiness | HumanRule.Food | HumanRule.Hauling).ai.plus.sight, null, 'none with the other switches');
  const classic = freePlay(127, 'classic');
  assert.equal(classic.humanRules, 0);
  assert.equal(classic.ai.plus.sight, null, 'Classic ignores it');
  assert.equal('sight' in freePlay(0).snapshot(), false, 'nothing stored without it');
});

test('vision: the knowledge sees what a player of the race would see (the client\'s fog), explores, and meets nobody at the start', { skip }, () => {
  const w = freePlay(V);
  const s = w.ai.plus.sight!;
  for (let race = 0; race < 3; race++) {
    const t = townOf(w, race), n = s.nation(race)!;
    assert.ok(s.inSight(race, t.x, t.y) && s.explored(race, t.x, t.y), 'its town hall in sight');
    assert.deepEqual(n.met, [-1, -1, -1], 'nobody met at the start');
    assert.equal(s.records(race).length, 0, 'no foreign town known');
    for (let o = 0; o < 3; o++) if (o !== race) assert.equal(s.inSight(race, townOf(w, o).x, townOf(w, o).y), false, 'the other start towns are far');
  }
  steps(w, 2 * SIGHT_EVERY);
  for (let race = 0; race < 3; race++) {
    const v = new Vision(w.size, w.bits);
    v.update(w, race, true);
    assert.deepEqual(s.nation(race)!.visible, v.visible, `race ${race}: the same cells as the display of fog`);
    for (let i = 0; i < v.visible.length; i++) if (v.visible[i]) assert.equal(s.nation(race)!.explored[i], 1);
  }
});

test('vision: a foreign embassy reveals with contact, a foreign market at peace; a known town stays at its last known position and is dropped at its ruins', { skip }, () => {
  const w = freePlay(V);
  const s = w.ai.plus.sight!;
  const t1 = townOf(w, 1), t2 = townOf(w, 2);
  const emb = placeNear(w, t1, B.Embassy, t1.x, t1.y, 6);
  const mkt = placeNear(w, t2, B.Market, t2.x, t2.y, 8);
  assert.ok(emb.active && mkt.active);
  w.diplomacy.setRelation(0, 1, 0); w.diplomacy.setRelation(0, 2, 1);
  s.update();
  assert.equal(s.knows(0, t1.id), false, 'no contact: the embassy stays in the fog');
  assert.equal(s.knows(0, t2.id), false, 'war: the market stays in the fog');
  w.diplomacy.setRelation(0, 1, 1); w.diplomacy.setRelation(0, 2, 3);
  s.update();
  assert.ok(s.sees(0, emb) && s.seenBuilding(0, emb), 'contact: the embassy is in sight');
  assert.ok(s.sees(0, mkt) && s.seenBuilding(0, mkt), 'peace: the market is in sight');
  const r1 = s.record(0, t1.id)!;
  assert.deepEqual([r1.race, r1.x, r1.y], [1, t1.x, t1.y], 'the town is known at its town hall\'s cell');
  assert.equal(s.nation(0)!.met[1], w.tick);
  assert.equal(s.nation(0)!.met[2], w.tick);
  // the embassy's disc (6) covers the town hall's cell when it stands close enough: the defence seen
  const [ex, ey] = cell(emb);
  assert.ok((ex - t1.x) ** 2 + (ey - t1.y) ** 2 < 36, 'the embassy stands within 6 cells of the town hall');
  assert.equal(r1.look, w.tick);
  assert.ok(r1.def >= 0);
  // the relation back at 0: out of sight, still known at its last known position
  w.diplomacy.setRelation(0, 1, 0);
  steps(w, SIGHT_EVERY - (w.tick % SIGHT_EVERY));
  assert.equal(s.sees(0, emb), false);
  assert.ok(s.knows(0, t1.id), 'out of sight, still known');
  assert.ok(s.seenBuilding(0, emb), 'a building once seen stays seen while it stands');
  // a known town whose hall's cell comes into sight without the town: the ruins, the record goes
  const rec = s.record(0, t2.id)!;
  s.nation(0)!.towns.set(9999, { ...rec, id: 9999 });   // a town that no longer exists, at a cell in sight
  s.update();
  assert.ok(s.inSight(0, rec.x, rec.y));
  assert.equal(s.knows(0, 9999), false, 'seen empty: dropped');
  assert.ok(s.knows(0, t2.id), 'the living town stays');
});

test('vision: the snapshot (version 32) keeps the knowledge, also restored between two updates; a version-31 save has none', { skip }, () => {
  const w = freePlay(V, 'enhanced', 2);
  steps(w, 4 * SIGHT_EVERY + 20);
  const snap = w.snapshot();
  assert.equal(snap.v, SNAPSHOT_VERSION);
  assert.ok(SNAPSHOT_VERSION >= 32 && snap.sight, 'stored with the switch');
  const r = restore(snap, 2);
  assert.equal(r.hash(), w.hash(), 'the same hash at once');
  assert.deepEqual(r.ai.plus.sight!.nation(1)!.explored, w.ai.plus.sight!.nation(1)!.explored);
  steps(w, 230); steps(r, 230);
  assert.equal(r.hash(), w.hash(), 'and after the next updates');
  // the knowledge is part of the hash only while the switch is set
  const b = restore(snap, 2);
  b.ai.plus.sight!.nation(0)!.explored[0] ^= 1;
  assert.notEqual(b.hash(), restore(snap, 2).hash(), 'hashed with the switch');
  const old = JSON.parse(JSON.stringify(snap)) as WorldSnapshot;
  old.v = 31; delete old.sight;
  const o = restore(old, 2);
  assert.ok(o.ai.plus.sight, 'the switch still makes a knowledge');
  assert.equal(o.ai.plus.sight!.nation(0)!.explored.some(v => v === 1), false, 'a save without one starts knowing nothing');
});

test('vision: targets only among the known towns, a defence not seen lately is not ready; without the switch every town in reach', { skip }, () => {
  const off = freePlay(0), on = freePlay(V);
  assert.ok(attackTargets(off.ai.plus, 0).length > 0, 'without the switch: the other nations\' towns');
  assert.deepEqual(attackTargets(on.ai.plus, 0), [], 'nothing known: no target');
  const t1 = townOf(on, 1), s = on.ai.plus.sight!;
  s.nation(0)!.towns.set(t1.id, { id: t1.id, race: 1, x: t1.x, y: t1.y, seen: on.tick, look: -1, def: -1 });
  assert.deepEqual(attackTargets(on.ai.plus, 0), [{ town: t1.id, def: -1 }], 'known, its town hall never in sight: a target that is not ready');
  s.record(0, t1.id)!.look = on.tick; s.record(0, t1.id)!.def = 1234;
  assert.deepEqual(attackTargets(on.ai.plus, 0), [{ town: t1.id, def: 1234 }], 'looked at: the defence seen');
});

test('vision: explorers look at a known hostile town first, then go to unexplored land on their landmass; founding sites lie on explored land', { skip }, () => {
  const w = freePlay(V);
  const s = w.ai.plus.sight!, t0 = townOf(w, 0);
  const scout = w.entities.find(e => e.kind === 0 && e.alive && (e.oid >>> 16) === 0)!;
  scout.oid = ((0 << 16) | U.Scout) >>> 0;
  const g = scoutGoal(w.ai.plus, 0, scout)!;
  assert.ok(g, 'a goal');
  assert.equal(s.explored(0, g[0], g[1]), false, 'unexplored');
  assert.ok(w.sameLand(t0.x, t0.y, g[0], g[1]), 'on its landmass');
  const t1 = townOf(w, 1);
  assert.ok(w.sameLand(t0.x, t0.y, t1.x, t1.y));
  s.nation(0)!.towns.set(t1.id, { id: t1.id, race: 1, x: t1.x, y: t1.y, seen: w.tick, look: -1, def: -1 });
  assert.equal(s.explored(0, ...scoutGoal(w.ai.plus, 0, scout)!), false, 'known, but not the rally\'s aim: unexplored land');
  w.ai.plus.nation(0).mil.aim = t1.id;
  const l = scoutGoal(w.ai.plus, 0, scout)!;
  assert.ok(w.logistics.dist(l[0], l[1], t1.x, t1.y) <= 13, 'a look at its town hall, 12 cells short');
  s.record(0, t1.id)!.look = w.tick;
  assert.equal(s.explored(0, ...scoutGoal(w.ai.plus, 0, scout)!), false, 'looked at lately: unexplored land again');
  // founding: nothing explored 35 cells out at the start, so no site; without the switch there is one
  assert.ok(foundingSite(freePlay(0).ai.plus, 0), 'a site without the switch');
  assert.equal(foundingSite(w.ai.plus, 0), null, 'none on unexplored land');
  s.nation(0)!.explored.fill(1);
  const site = foundingSite(w.ai.plus, 0)!;
  assert.ok(site && s.explored(0, site[0], site[1]), 'explored land: a site');
});

test('vision: the benchmark\'s observer is pure (the world hashes as before) and knows what the switch\'s knowledge knows', { skip }, () => {
  const w = freePlay(0), h = w.hash();
  const obs = new Sight(w, [0, 1, 2]);
  obs.update();
  steps(w, SIGHT_EVERY); obs.update();
  const ref = freePlay(0);
  steps(ref, SIGHT_EVERY);
  assert.equal(w.hash(), ref.hash(), 'the observer changes nothing');
  assert.notEqual(h, w.hash());
  const on = freePlay(V);
  const o0 = new Sight(freePlay(0), [0, 1, 2]);
  o0.update();
  for (let r = 0; r < 3; r++) assert.deepEqual(o0.nation(r)!.visible, on.ai.plus.sight!.nation(r)!.visible, 'the same rules at the start');
});
