// Founding and attacking only where a unit can walk (docs/game/enhanced-edition.md R5, 2.7, 2.9):
// on the map types of R2 without ships, a founder in Classic founds across water within the
// arrival tolerance (units-and-jobs.md 11.6, the original's quirk, kept); in the Enhanced Edition
// the order is refused, the computer player chooses founding sites on its own landmass, and its
// army and raids go only for towns and targets on the landmass of its rally. Needs AN_DATA.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseMdb } from '../src/formats/mission.ts';
import { parseOs } from '../src/formats/os.ts';
import { parseOdb } from '../src/formats/odb.ts';
import { CLASS_TILESET } from '../src/world/terrain.ts';
import { MapType } from '../src/world/map-types.ts';
import { buildGeneratedWorld } from '../src/world/free-play.ts';
import { applyFreePlay, spDefaults } from '../src/client/frontend/freeplay.ts';
import { foundingAllowed } from '../src/client/placement.ts';
import { World, SUB, type Entity } from '../src/engine/world.ts';
import { AiJob, Grp } from '../src/engine/ai-defs.ts';
import type { AiPlayer } from '../src/engine/ai.ts';
import { militaryThink, milNation } from '../src/engine/ai-plus/military.ts';
import { DATA, setupOf } from './helpers/mission.ts';

const skip = !DATA && 'AN_DATA not set';
const pick = DATA ? CLASS_TILESET.map(name => parseOs(readFileSync(`${DATA}/${name}.os`)).pick) : [];
const rules = DATA ? parseOdb(readFileSync(`${DATA}/dv.odb`)) : new Map();
const hallOf = (race: number) => { const r = rules.get(((race << 16) | 40) >>> 0); return r ? { sizeX: r.sizeX, sizeY: r.sizeY, radius: r.radius || 25 } : undefined; };
const cellOf = (e: Entity): [number, number] => [Math.floor(e.x / SUB), Math.floor(e.y / SUB)];
const FOUNDER = 10, TOWN_HALL = 40;

/** free play on a map type (base rules, no ships): race 0 a human with its lone founder */
function freePlay(type: number, seed: number, edition: 'classic' | 'enhanced', ai = false): World {
  const m0 = applyFreePlay(parseMdb(readFileSync(`${DATA}/Infinite.mdb`))[0], { ...spDefaults(), mapType: type }, seed);
  const m = { ...m0, races: m0.races.map(r => ({ ...r, present: true, computer: r.race !== 0 })) };
  const g = buildGeneratedWorld(m, { player: 0, hallOf, pick });
  return new World(g.terrain, g.result.objects, rules, { ...setupOf(m), orders: [], lists: g.result.lists, edition, ai });
}
/** the Seen map of seed 1 */
const lakes = (edition: 'classic' | 'enhanced', ai = false) => freePlay(MapType.Lakes, 1, edition, ai);
// measured on that map: an island (lake island) site and a mainland cell 9 cells from its entrance
const ISLAND_SITE: [number, number] = [189, 74], SHORE: [number, number] = [181, 71];
const founderOf = (w: World) => w.entities.find(e => e.owner === 0 && (e.oid & 0xffff) === FOUNDER)!;
const hallsOf = (w: World, race: number) => w.entities.filter(e => (e.oid & 0xffff) === TOWN_HALL && (e.oid >>> 16) === race);

test('R5: the landmass of a cell: the lake island and the mainland differ, water is 0', { skip }, () => {
  const w = lakes('enhanced');
  const [ix, iy] = ISLAND_SITE, [sx, sy] = SHORE;
  assert.ok(w.landMass(ix, iy) > 0 && w.landMass(sx, sy) > 0);
  assert.notEqual(w.landMass(ix, iy), w.landMass(sx, sy));
  assert.equal(w.sameLand(ix, iy, sx, sy), false);
  assert.equal(w.sameLand(sx, sy, ...cellOf(founderOf(w))), true, 'the founder starts on the mainland');
  let water = -1;
  for (let i = 0; i < w.size * w.size && water < 0; i++) if (w.blocked[i] && !w.landMass(i & (w.size - 1), i >> w.bits)) water = i;
  assert.ok(water >= 0, 'water cells have no landmass');
});

test('R5: Classic keeps the quirk: a founder 9 cells across the water founds the island town without a step (units-and-jobs.md 11.6)', { skip }, () => {
  const w = lakes('classic');
  const f = founderOf(w);
  w.place(f, ...SHORE);
  assert.equal(foundingAllowed(w, 0, ISLAND_SITE[0], ISLAND_SITE[1], null, f), true, 'Classic: no landmass test in the ghost');
  w.schedule({ type: 'found', player: 0, unit: f.id, x: ISLAND_SITE[0], y: ISLAND_SITE[1] });
  for (let i = 0; i < 400 && f.inside < 0; i++) w.step();
  const hall = hallsOf(w, 0)[0];
  assert.ok(hall && hall.complete && hall.active, 'the island hall is complete and active');
  assert.equal(f.inside, hall.id, 'the founder is inside it');
  assert.deepEqual(cellOf(f), SHORE, 'he never took a step');
});

test('R5: Enhanced refuses a founding on another landmass (command, ghost, right-click) and allows one on the founder\'s own', { skip }, () => {
  const w = lakes('enhanced');
  const f = founderOf(w);
  w.place(f, ...SHORE);
  const towns = w.economy.towns.length;
  assert.equal(w.logistics.foundReachable(f, ...ISLAND_SITE), false);
  assert.equal(foundingAllowed(w, 0, ISLAND_SITE[0], ISLAND_SITE[1], null, f), false, 'the ghost is red over the island');
  w.schedule({ type: 'found', player: 0, unit: f.id, x: ISLAND_SITE[0], y: ISLAND_SITE[1] });
  for (let i = 0; i < 400; i++) w.step();
  assert.equal(w.economy.towns.length, towns, 'no town was made');
  assert.equal(hallsOf(w, 0).length, 0, 'no site');
  assert.equal(f.alive, true);
  assert.deepEqual(cellOf(f), SHORE);
  // the computer player's direct founding (no placement test) obeys it too
  assert.equal(w.logistics.found(f, ISLAND_SITE[0], ISLAND_SITE[1], false), false);
  // an own town-hall site on the island (founded by a second founder standing there): the shore
  // founder's right-click on it is no founding order
  // a free island cell outside the site's pad (the footprint grown by one)
  const r = rules.get(TOWN_HALL)!, [ix, iy] = ISLAND_SITE;
  let spot: [number, number] | null = null;
  for (let rad = 2; rad < 8 && !spot; rad++) for (let dy = -rad; dy <= rad && !spot; dy++) for (let dx = -rad; dx <= rad && !spot; dx++) {
    const x = ix + dx, y = iy + dy, inPad = x >= ix - r.sizeX && x <= ix + 1 && y >= iy - r.sizeY && y <= iy + 1;
    if (!inPad && w.sameLand(x, y, ix, iy) && w.landMass(x, y) && !w.occupied(x, y) && w.motion.free(x, y)) spot = [x, y];
  }
  assert.ok(spot, 'a free island cell beside the site');
  const f2 = w.spawnUnit(0, FOUNDER, spot![0], spot![1], -1);
  w.place(f2, ...spot!);
  assert.equal(w.sameLand(...cellOf(f2), ...ISLAND_SITE), true);
  assert.equal(w.logistics.found(f2, ISLAND_SITE[0], ISLAND_SITE[1]), true, 'a founder on the island founds there');
  const site2 = hallsOf(w, 0)[0];
  assert.ok(site2 && !site2.complete);
  w.schedule({ type: 'order', player: 0, ids: [f.id], target: site2.id });
  w.step();
  assert.notEqual(f.job ? w.sched.get(f.job)?.kind : 0, 0x0e, 'no found-town job for the shore founder');
  for (let i = 0; i < 400 && f2.inside < 0; i++) w.step();
  assert.ok(f2.inside === site2.id && site2.active, 'the island founder founded the town');
  assert.equal(f.inside, -1, 'the shore founder is still outside');
  const towns2 = w.economy.towns.length;
  // a site on the mainland (outside the island town's territory) is founded as usual
  let site: [number, number] | null = null;
  for (let r = 6; r < 40 && !site; r++) for (let dx = -r; dx <= r && !site; dx++) {
    const x = SHORE[0] + dx, y = SHORE[1] - r;
    if (w.logistics.canFound(0, x, y, true) && w.sameLand(x, y, ...SHORE)) site = [x, y];
  }
  assert.ok(site, 'a mainland site');
  assert.equal(foundingAllowed(w, 0, site![0], site![1], null, f), true);
  w.schedule({ type: 'found', player: 0, unit: f.id, x: site![0], y: site![1] });
  for (let i = 0; i < 1500 && f.inside < 0; i++) w.step();
  assert.equal(w.economy.towns.length, towns2 + 1);
  const hall = w.get(f.inside);
  assert.ok(hall && hall.active && w.sameLand(...cellOf(hall), ...SHORE), 'founded on the mainland and inside');
});

test('R5: the Enhanced computer player gives up a founding mission whose site lies on another landmass', { skip }, () => {
  // the Binnenmeer map of seed 2: an island of about 540 cells 10 cells off the mainland
  const w = freePlay(MapType.InlandSea, 2, 'enhanced', true);
  // a site on the island that the computer player's site test accepts, and a mainland cell 8..12
  // from it (where the mission founds)
  const n = w.size, island = w.landMass(78, 157), main = w.landMass(...cellOf(w.entities.find(e => (e.oid & 0xffff) === TOWN_HALL)!));
  assert.ok(island > 0 && main > 0 && island !== main);
  let site: [number, number] | null = null, shore: [number, number] | null = null;
  for (let i = 0; i < n * n && !shore; i++) {
    const x = i & (n - 1), y = i >> w.bits;
    if (w.landMass(x, y) !== island || !w.ai.siteValid(1, x, y)) continue;
    for (let j = 0; j < n * n && !shore; j++) {
      const sx = j & (n - 1), sy = j >> w.bits, d = w.logistics.dist(sx, sy, x, y);
      if (d >= 8 && d <= 12 && !w.blocked[j] && w.landMass(sx, sy) === main) { site = [x, y]; shore = [sx, sy]; }
    }
  }
  assert.ok(site && shore, 'an island site with a shore cell 8..12 away');
  // a free founder of a computer town, put on that shore
  const t = w.economy.towns.find(x => x && x.alive && x.race === 1)!;
  const f = w.spawnUnit(1, FOUNDER, shore![0], shore![1], t.id);
  w.place(f, ...shore!);
  const plus = w.ai.plus, exp = plus.nation(1).exp;
  const job = w.sched.create(AiJob.Founding, 1, 1, [t.id, f.id, site![0], site![1], 1]);
  exp.found = job.id; exp.start = w.tick;
  f.group = Grp.Founder;
  const towns = w.economy.towns.length;
  for (let i = 0; i < 300; i++) w.step();
  assert.equal(w.economy.towns.length, towns, 'no town founded across the water');
  assert.notEqual(exp.found, job.id, 'the mission ended');
  assert.notEqual(f.group, Grp.Founder, 'the founder is released');
  assert.ok(exp.bad.some((v, k) => k % 2 === 0 && v === site![0] && exp.bad[k + 1] === site![1]), 'the site is marked given up');
  assert.ok(w.economy.towns.every(x => !x || !x.alive || w.landMass(x.x, x.y) === main), 'every town on the mainland');
});

// ---------------------------------------------------------------- the Enhanced army (2.9 "Reach")

const HUNTER = 17, FIGHTERS = [17, 29, 30, 31, 32, 33, 34, 35, 36];
function player(race: number, profile: number): AiPlayer {
  return { race, profile, think: 0, army: 0, armyTown: -1, armyMembers: [], lastArmy: 0, lastMission: [0, 0, 0], discovered: [], cursor: 0, started: [], founding: 0, noSite: 0 };
}

/**
 * The Binnenmeer map of seed 1 without the AI started: the human's (race 0) only town on an island
 * 37 cells from the Pimmons' town (race 1, an Enhanced computer player, profile 0), every armed
 * unit removed, race 0 hostile to race 1, race 2 at peace with it
 */
function islandEnemy() {
  const w = freePlay(MapType.InlandSea, 1, 'enhanced');
  const f = founderOf(w);
  w.place(f, 166, 93);
  w.schedule({ type: 'found', player: 0, unit: f.id, x: 165, y: 94 });
  for (let i = 0; i < 600 && f.inside < 0; i++) w.step();
  const island = w.economy.towns.find(t => t && t.alive && t.race === 0)!;
  assert.ok(island && f.inside >= 0, 'the island town');
  for (const e of [...w.entities]) if (e.kind === 0 && e.alive && e.owner >= 0 && w.ai.power(e) > 0) w.combat.die(e);
  const home = w.economy.towns.find(t => t && t.alive && t.race === 1)!;
  assert.equal(w.sameLand(home.x, home.y, island.x, island.y), false, 'another landmass');
  const ps = player(1, 0);
  w.ai.players[1] = ps;
  w.ai.startTown(home);
  w.diplomacy.setRelation(1, 0, 0);
  w.diplomacy.setRelation(1, 2, 3);
  return { w, ps, home, island, plus: w.ai.plus, m: milNation(w.ai.plus, 1) };
}

test('2.9 reach: no army, rally aim or raid against a town on another landmass; no offence wants while it is the only enemy; a reachable enemy is attacked', { skip }, () => {
  const { w, ps, home, island, plus, m } = islandEnemy();
  home.population = 60;   // large enough for offence wants (K = (P - base) / div, ADT 2.3)
  militaryThink(plus, ps);
  assert.ok(m.rx || m.ry, 'a rally point');
  assert.notEqual(m.aim, island.id, 'the rally does not face the island town');
  // a ready pool at the rally: 12 hunters (the island town has civilians to raid)
  const n = w.size, free: [number, number][] = [];
  for (let r = 0; r < 6 && free.length < 12; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    const x = (m.rx + dx) & (n - 1), y = (m.ry + dy) & (n - 1);
    if (free.length < 12 && Math.max(Math.abs(dx), Math.abs(dy)) === r && !w.occupied(x, y) && w.motion.free(x, y)) free.push([x, y]);
  }
  const army = free.map(([x, y]) => w.spawnUnit(1, HUNTER, x, y, home.id));
  for (const u of army) u.group = Grp.Army;
  militaryThink(plus, ps);
  assert.equal(m.ph, 0, 'no army launched');
  assert.equal(m.st[0], 0);
  assert.equal(m.raids.length, 0, 'no raid on the island');
  assert.ok(FIGHTERS.every(ty => !w.ai.town(home.id)!.C[ty]), 'no offence wants');
  for (let i = 0; i < 400; i++) w.step();
  assert.ok(army.every(u => !(u.job && w.sched.get(u.job)?.kind === 0x08)), 'nobody attacks');
  // the Sajiki (race 2, on the mainland) become the enemy: they are a target
  w.diplomacy.setRelation(1, 2, 0);
  militaryThink(plus, ps);
  const foe = w.economy.towns[m.aim];
  assert.ok(foe && foe.race === 2, 'the rally faces a Sajiki town');
  assert.ok(FIGHTERS.some(ty => w.ai.town(home.id)!.C[ty] > 0), 'offence wants again');
  // (the launch itself also needs a school or barracks, "stalled", which this young town lacks)
});
