// Enhanced Edition, add-on: computer armies that cross the water (docs/game/enhanced-edition.md 2.11).
// The naval planner's ship sends as many waiting units as it has free places, the rest wait for the
// next ship or trip (the original sends every waiting unit and drops those that do not get in,
// addon.md 8.4); in its attack phase an army gives attack orders only to the members on the target's
// island (an order on a target across the water walks a unit to its own coast), and members a ship left
// standing on another island ask for a ship again. Needs AN_GOLD.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GOLD, HAS_GOLD, dataReader, rulesOf } from './helpers/mission.ts';
import { World, SUB, type Entity } from '../src/engine/world.ts';
import { parseMdb } from '../src/formats/mission.ts';
import { parseOs } from '../src/formats/os.ts';
import { CLASS_TILESET } from '../src/world/terrain.ts';
import { aoPickTables } from '../src/world/addon-terrain.ts';
import { animalTypeCount } from '../src/formats/addon.ts';
import { buildGeneratedWorld } from '../src/world/free-play.ts';
import { applyFreePlay, spDefaults } from '../src/client/frontend/freeplay.ts';
import { Grp } from '../src/engine/ai-defs.ts';
import { NJ, ShipType } from '../src/engine/naval.ts';
import { armyRun, milNation } from '../src/engine/ai-plus/military.ts';

const skip = !HAS_GOLD && 'AN_GOLD data not found';
const HUNTER = 17;

function islandWorld(seed: number, edition: 'classic' | 'enhanced'): World {
  const read = dataReader(GOLD);
  const base = parseMdb(read('InfiniteAO.mdb')!)[0];
  const m0 = applyFreePlay(base, spDefaults(), seed);
  const m = { ...m0, races: m0.races.map(r => ({ ...r, present: true, computer: true })) };
  const rules = rulesOf(GOLD, true);
  const pickOf = (n: string) => parseOs(read(`${n}.os`)!).pick;
  const hallOf = (race: number) => { const r = rules.rules.get(((race << 16) | 40) >>> 0); return r ? { sizeX: r.sizeX, sizeY: r.sizeY, radius: r.radius || 25 } : undefined; };
  const g = buildGeneratedWorld(m, { player: 0, hallOf, pick: CLASS_TILESET.map(pickOf), aoPick: aoPickTables(pickOf), animalTypes: animalTypeCount(rules.rules) });
  return new World(g.terrain, g.result.objects, rules.rules, {
    races: m.races, costs: rules.inventions.map(l => l.map(i => i.cost)), prerequisites: rules.inventions.map(l => l.map(i => i.prerequisites)),
    goals: m.goals, weapons: rules.weapons, orders: [], lists: g.result.lists, edition,
  });
}
const cell = (e: Entity): [number, number] => [Math.floor(e.x / SUB), Math.floor(e.y / SUB)];
const jobKind = (w: World, e: Entity) => (e.job ? w.sched.get(e.job)?.kind ?? 0 : 0);
/** n free land cells of the island of (x, y) near it */
function landCells(w: World, x: number, y: number, n: number): [number, number][] {
  const out: [number, number][] = [], isl = w.islandAt(x, y);
  for (let r = 2; r < 30 && out.length < n; r++) for (let dy = -r; dy <= r && out.length < n; dy++) for (let dx = -r; dx <= r && out.length < n; dx++) {
    if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
    const cx = (x + dx) & (w.size - 1), cy = (y + dy) & (w.size - 1);
    if (w.islandAt(cx, cy) !== isl || w.occupied(cx, cy) || !w.motion.free(cx, cy)) continue;
    out.push([cx, cy]);
  }
  assert.equal(out.length, n);
  return out;
}

test('add-on: an Enhanced ship sends only as many waiting units as it has free places, the rest wait for the next trip; Classic sends all', { skip }, () => {
  for (const edition of ['classic', 'enhanced'] as const) {
    const w = islandWorld(1, edition);
    const t = w.economy.towns.find(x => x.alive)!, race = t.race;
    const coast = w.naval.spiral(t.x, t.y, 60, (x, y) => w.shipBlocked[(y << w.bits) | x] === 0)!;
    const ship = w.spawnUnit(race, ShipType.Transport, ...coast, t.id);
    assert.ok(w.naval.registerShip(race, ship));
    const units = landCells(w, t.x, t.y, 8).map(([x, y]) => w.spawnUnit(race, HUNTER, x, y, t.id));
    const other = w.economy.towns.find(x => x.alive && w.islandAt(x.x, x.y) !== w.islandAt(t.x, t.y))!;
    const req = w.naval.request(race, units.length, 0, ...cell(units[0]), other.x, other.y, 1);
    for (const u of units) w.naval.addWaiting(race, req, u);
    const pl = w.naval.planner(race)!, sh = () => pl.ships.find(s => s.id === ship.id)!;
    for (let i = 0; i < 5000 && sh().state < 3; i++) w.step();
    assert.equal(sh().state, 3, 'at the pickup: the boarding step ran');
    const sent = units.filter(u => jobKind(w, u) === NJ.Board || u.inside === ship.id).length;
    const r = pl.requests.find(x => x.id === req);
    if (edition === 'classic') {
      assert.equal(sent, 8, 'Classic: every waiting unit is sent');
      assert.ok(!r || r.state === 3, 'the request is served');
    } else {
      assert.equal(sent, 5, 'Enhanced: as many as the ship has places');
      assert.ok(r && r.state < 3 && r.waiting.length === 3, 'three still on the open request');
      assert.ok(units.filter(u => jobKind(w, u) === NJ.Wait).length === 3, 'and still waiting');
    }
  }
});

test('add-on: in its attack phase an Enhanced army gives attack orders only to the members on the target\'s island; those left at home ask for a ship again', { skip }, () => {
  const w = islandWorld(1, 'enhanced');
  w.ai.start();
  const t = w.economy.towns.find(x => x.alive)!, race = t.race;
  const foe = w.economy.towns.find(x => x.alive && w.islandAt(x.x, x.y) !== w.islandAt(t.x, t.y))!;
  w.diplomacy.setRelation(race, foe.race, 0);
  const plus = w.ai.plus, m = milNation(plus, race);
  w.ai.players[race]!.profile = 0;
  for (let i = 0; i < 160; i++) w.step();   // the army job exists
  const home = landCells(w, t.x, t.y, 8).map(([x, y]) => w.spawnUnit(race, HUNTER, x, y, t.id));
  const there = landCells(w, foe.x, foe.y, 6).slice(3).map(([x, y]) => w.spawnUnit(race, HUNTER, x, y, t.id));
  const mem = [...home, ...there];
  for (const u of mem) u.group = Grp.Army;
  Object.assign(m, { ph: 2, tgt: foe.id, tx: foe.x, ty: foe.y, sx: foe.x, sy: foe.y, mem: mem.map(u => u.id), n0: mem.length, leg: w.tick, t0: w.tick });
  armyRun(plus, w.sched.get(m.job)!);
  assert.equal(m.ph, 2, 'still attacking');
  assert.ok(home.every(u => jobKind(w, u) !== 0x08), 'no attack order for the members at home');
  assert.ok(home.every(u => jobKind(w, u) === NJ.Wait), 'they stood idle (no ship had taken them): they ask for one again');
  const pl = w.naval.planner(race)!;
  assert.ok(home.every(u => pl.requests.some(r => r.state < 3 && r.waiting.includes(u.id))), 'on an open request');
  assert.ok(there.some(u => jobKind(w, u) === 0x08), 'the members on the target\'s island attack');
});
