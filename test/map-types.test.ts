// Enhanced Edition map types (docs/game/enhanced-edition.md R2): the original generator, then a
// second pass of our own (src/world/map-types.ts) that adds lakes, an inland sea or a sea band;
// the free-play builder (world/free-play.ts) runs it inside the re-roll chain, saves and peers
// rebuild it from the record. With the Gold data and an add-on record the seas carry ships.
// Base tests need AN_DATA, the add-on tests AN_GOLD.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseMdb, type Mission } from '../src/formats/mission.ts';
import { parseOs } from '../src/formats/os.ts';
import { parseOdb } from '../src/formats/odb.ts';
import { generateTerrain, CLASS_TILESET, CLASS_WATER, CLASS_PATH, type Terrain } from '../src/world/terrain.ts';
import { buildGeneratedWorld } from '../src/world/free-play.ts';
import { applyMapType, components, mapTypeOf, MapType, OPEN_SEA_BODY } from '../src/world/map-types.ts';
import { AO_CLASS_SEA, AO_CLASS_WATER, AO_CLASS_BEACH, aoPickTables, type AddonTerrain } from '../src/world/addon-terrain.ts';
import { animalTypeCount } from '../src/formats/addon.ts';
import { applyFreePlay, mpMission, slotRaces, spDefaults } from '../src/client/frontend/freeplay.ts';
import type { GameSetup, Seat } from '../src/net/protocol.ts';
import { World, Kind, SUB, type Entity, type WorldSnapshot } from '../src/engine/world.ts';
import { NJ } from '../src/engine/naval.ts';
import { DATA, GOLD, HAS_GOLD, dataReader, rulesOf, setupOf } from './helpers/mission.ts';

const skip = !DATA && 'AN_DATA not set';
const skipGold = !HAS_GOLD && 'AN_GOLD data not found';
const TYPES = [MapType.Lakes, MapType.InlandSea, MapType.Coasts];

const pick = DATA ? CLASS_TILESET.map(name => parseOs(readFileSync(`${DATA}/${name}.os`)).pick) : [];
const rules = DATA ? parseOdb(readFileSync(`${DATA}/dv.odb`)) : new Map();
const hallOf = (race: number) => { const r = rules.get(((race << 16) | 40) >>> 0); return r ? { sizeX: r.sizeX, sizeY: r.sizeY, radius: r.radius || 25 } : undefined; };
const infinite = () => parseMdb(readFileSync(`${DATA}/Infinite.mdb`));
const cellOf = (e: Entity): [number, number] => [Math.floor(e.x / SUB), Math.floor(e.y / SUB)];

function fnv(h: number, v: number): number { for (let k = 0; k < 4; k++) { h ^= (v >>> (k * 8)) & 0xff; h = Math.imul(h, 0x01000193); } return h; }
function worldHash(t: Terrain, seed: number, objects: { cls: number; group: number; type: number; owner: number; x: number; y: number; z: number }[]): number {
  let h = 0x811c9dc5 | 0;
  for (const a of [t.height, t.cls, t.tile]) for (let i = 0; i < a.length; i++) h = fnv(h, a[i]);
  h = fnv(h, t.randState ?? 0); h = fnv(h, seed);
  for (const o of objects) for (const v of [o.cls, o.group, o.type, o.owner, o.x, o.y, o.z]) h = fnv(h, v);
  return h >>> 0;
}
const same = (a: ArrayLike<number>, b: ArrayLike<number>) => a.length === b.length && Array.prototype.every.call(a, (v: number, i: number) => v === b[i]);

/** a free-play record (Infinite.mdb record `player`) with the menu's parameters */
function freePlay(player: number, size: number, seed: number, mapType: number, resources = 2): Mission {
  return applyFreePlay(infinite()[player], { ...spDefaults(), size, resources, mapType }, seed);
}

/** the base world of a record, as the client builds it (main.ts loadMission) */
function baseWorld(m: Mission, player: number, humans?: number[]) {
  const g = buildGeneratedWorld(m, { player, hallOf, pick, humans });
  const w = new World(g.terrain, g.result.objects, rules, { ...setupOf(m), races: humans ? m.races.map(r => ({ ...r, computer: r.present && !humans.includes(r.race) })) : m.races, orders: [], lists: g.result.lists, edition: 'enhanced', network: !!humans });
  return { g, w };
}

// ---------------------------------------------------------------- Klassisch

test('map types: Klassisch is the original generator, bit for bit (hashes of the build before map types)', { skip }, () => {
  // [size, seed, resources, player, final seed, hash of terrain + stream + objects], recorded
  // from the free-play builder before the map types existed
  const golden: [number, number, number, number, number, number][] = [
    [0, 11, 0, 0, 28845, 0x65020d5e],
    [1, 1234, 2, 1, 1234, 0xb41aaf9],
    [2, 473942186, 1, 2, 473942186, 0x9f52da37],
    [1, 77, 1, 0, 77, 0xfc480388],
  ];
  for (const [size, seed, res, player, final, hash] of golden) {
    for (const mt of [undefined, 0]) {
      const m = applyFreePlay(infinite()[player], { ...spDefaults(), size, resources: res, mapType: mt }, seed);
      assert.equal('mapType' in m, false, 'a Klassisch record carries no map type');
      const g = buildGeneratedWorld(m, { player, hallOf, pick });
      assert.equal(g.seed, final);
      assert.equal(worldHash(g.terrain, g.seed, g.result.objects), hash, `size ${size} seed ${seed}`);
    }
  }
  // the pass itself does nothing for Klassisch or an unknown value
  const t = generateTerrain(5, 7, pick), copy = { h: t.height.slice(), c: t.cls.slice(), l: t.tile.slice() };
  for (const v of [0, -1, 4, 'x', undefined]) assert.equal(applyMapType(t, 5, v as number, pick), null);
  assert.ok(same(t.height, copy.h) && same(t.cls, copy.c) && same(t.tile, copy.l));
  assert.deepEqual([mapTypeOf(1), mapTypeOf(3), mapTypeOf(7), mapTypeOf(null)], [1, 3, 0, 0]);
});

test('map types: Klassisch with the Gold data, base and island free play, bit for bit (hashes of the build before map types)', { skip: skipGold }, () => {
  // [addon, size, seed, resources, player, multiplayer, final seed, hash incl. add-on classes and island ids]
  const golden: [boolean, number, number, number, number, number, number, number][] = [
    [false, 1, 5, 2, 0, 0, 5, 0x95da2420],
    [false, 2, 99, 0, 1, 1, 99, 0xb3c7f97d],
    [true, 1, 5, 2, 0, 0, 14530, 0x7a741169],
    [true, 2, 99, 0, 1, 1, 99, 0x73b4c530],
  ];
  const read = dataReader(GOLD);
  const pickOf = (name: string) => parseOs(read(`${name}.os`)!).pick;
  for (const [addon, size, seed, res, player, mp, final, hash] of golden) {
    const r = rulesOf(GOLD, addon);
    const hall = (race: number) => { const h = r.rules.get(((race << 16) | 40) >>> 0); return h ? { sizeX: h.sizeX, sizeY: h.sizeY, radius: h.radius || 25 } : undefined; };
    const m = applyFreePlay(parseMdb(read(addon ? 'InfiniteAO.mdb' : 'Infinite.mdb')!)[player], { ...spDefaults(), size, resources: res, addon }, seed);
    const g = buildGeneratedWorld(m, { player, hallOf: hall, pick: CLASS_TILESET.map(pickOf), humans: mp ? [player] : undefined,
      aoPick: addon ? aoPickTables(pickOf) : undefined, animalTypes: addon ? animalTypeCount(r.rules) : undefined });
    let h = 0x811c9dc5 | 0;
    for (const a of [g.terrain.height, g.terrain.cls, g.terrain.tile]) for (let i = 0; i < a.length; i++) h = fnv(h, a[i]);
    const ao = g.terrain as Partial<AddonTerrain>;
    if (ao.aoCls && ao.island) for (const a of [ao.aoCls, ao.island]) for (let i = 0; i < a.length; i++) h = fnv(h, a[i]);
    h = fnv(h, g.terrain.randState ?? 0); h = fnv(h, g.seed);
    for (const o of g.result.objects) for (const v of [o.cls, o.group, o.type, o.owner, o.x, o.y, o.z]) h = fnv(h, v);
    assert.equal(g.seed, final);
    assert.equal(h >>> 0, hash, `${addon ? 'island' : 'base'} free play, size ${size} seed ${seed}`);
  }
});

// ---------------------------------------------------------------- the pass

test('map types: deterministic, own random stream, flat water bodies, shore ring and tiles consistent', { skip }, () => {
  const tileCount = CLASS_TILESET.map(name => parseOs(readFileSync(`${DATA}/${name}.os`)).tiles.length);
  for (const type of TYPES) for (const [bits, seed] of [[7, 3], [8, 1234], [9, 21]] as const) {
    const t = generateTerrain(seed, bits, pick), orig = generateTerrain(seed, bits, pick);
    const r = applyMapType(t, seed, type, pick)!;
    const again = generateTerrain(seed, bits, pick);
    applyMapType(again, seed, type, pick);
    assert.ok(same(t.height, again.height) && same(t.cls, again.cls) && same(t.tile, again.tile), 'same seed and type, same terrain');
    assert.equal(t.randState, orig.randState, 'the original stream is untouched');
    const n = t.size, mask = n - 1, N = n * n;
    let water = 0;
    for (let i = 0; i < N; i++) {
      const c = t.cls[i];
      assert.ok(t.tile[i] < tileCount[c], 'tile inside its class set');
      if (c === CLASS_WATER) { water++; continue; }
      // every land cell with water among its 8 neighbours is `weg` (the 14 shoreline tiles)
      const x = i & mask, y = i >> t.sizeBits;
      let wet = false;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && t.cls[(((y + dy) & mask) << t.sizeBits) | ((x + dx) & mask)] === CLASS_WATER) wet = true;
      if (wet) assert.equal(c, CLASS_PATH, `shore cell ${x},${y}`);
      // height bands of the cells the pass changed (path classes aside)
      if (c < CLASS_PATH && t.height[i] !== orig.height[i]) {
        const band = t.height[i] > 250 ? 2 : t.height[i] > 200 ? 4 : t.height[i] > 130 ? 6 : 0;
        assert.equal(c & 0xfe, band);
      }
    }
    // every water body is flat (one height)
    const wc = components(n, t.sizeBits, i => t.cls[i] === CLASS_WATER, true);
    const level = new Map<number, number>();
    for (let i = 0; i < N; i++) {
      if (!wc.comp[i]) continue;
      const l = level.get(wc.comp[i]);
      if (l === undefined) level.set(wc.comp[i], t.height[i]); else assert.equal(t.height[i], l, 'flat water');
    }
    const share = water / N;
    const [lo, hi] = type === MapType.Lakes ? [0.04, 0.2] : type === MapType.InlandSea ? [0.08, 0.3] : [0.18, 0.42];
    assert.ok(share > lo && share < hi, `type ${type} ${n}: water ${(share * 100).toFixed(1)} %`);
    assert.ok(r.added > 0 && r.mainland.some(v => v === 1));
    if (type !== MapType.Lakes) assert.ok(r.islands >= 1, `type ${type} ${n}: islands`);
  }
});

test('map types: start positions on the main land mass, nature on free land of it, every size, single player and multiplayer', { skip }, () => {
  for (const type of TYPES) for (const size of [0, 1, 2]) for (const mp of [false, true]) {
    const seed = 40 + size * 7 + type;
    const player = seed % 3;
    const m0 = freePlay(player, size, seed, type);
    const m = mp ? { ...m0, races: m0.races.map(r => ({ ...r, present: r.race !== (player + 2) % 3 })) } : m0;
    const g = buildGeneratedWorld(m, { player, hallOf, pick, humans: mp ? [player, (player + 1) % 3] : undefined });
    const t = g.terrain, n = t.size, mask = n - 1;
    const lc = components(n, t.sizeBits, i => t.cls[i] !== CLASS_WATER, false);
    let main = 0;
    for (let l = 1; l < lc.size.length; l++) if (lc.size[l] > lc.size[main]) main = l;
    const at = (x: number, y: number) => ((y & mask) << t.sizeBits) | (x & mask);
    const starts = g.result.starts.filter(s => s) as [number, number][];
    assert.equal(starts.length, mp ? 2 : 3);
    for (const [x, y] of starts) {
      assert.equal(lc.comp[at(x, y)], main, 'start on the main land mass');
      // the town hall's 6 x 6 area is land
      for (let dy = 0; dy < 4; dy++) for (let dx = 0; dx < 4; dx++) assert.notEqual(t.cls[at(x - dx, y - dy)], CLASS_WATER);
    }
    const cells = new Set<number>();
    for (const o of g.result.objects) {
      if (o.cls !== 2) continue;
      const i = at(o.x, o.y);
      assert.notEqual(t.cls[i], CLASS_WATER, 'no nature in water');
      assert.equal(lc.comp[i], main, 'no nature off the main land mass (nobody can reach it)');
      assert.ok(!cells.has(i));
      cells.add(i);
    }
    assert.ok(cells.size > 200, `nature ${cells.size}`);
  }
});

test('map types: a world of each type runs (computer players, 3,000 ticks) and stays fast', { skip }, () => {
  for (const type of TYPES) {
    const m = freePlay(0, 1, 900 + type, type);
    const { w } = baseWorld({ ...m, races: m.races.map(r => ({ ...r, present: true, computer: true })) }, 0);
    const t0 = performance.now();
    for (let i = 0; i < 3000; i++) w.step();
    const ms = (performance.now() - t0) / 3000;
    assert.ok(ms < 2, `type ${type}: ${ms.toFixed(2)} ms per tick`);
    assert.ok(w.economy.towns.filter(t => t.alive).length >= 3);
    for (const e of w.entities) {
      if (e.kind === Kind.Nature || e.inside >= 0 || !e.alive) continue;
      const [x, y] = cellOf(e);
      assert.notEqual(w.terrain.cls[((y & (w.size - 1)) << w.bits) | (x & (w.size - 1))], CLASS_WATER, 'nothing stands in water');
    }
  }
});

// ---------------------------------------------------------------- saves and peers

test('map types: a save rebuilds the same terrain from its record (final or start seed) and continues identically', { skip }, () => {
  for (const type of TYPES) {
    const m = freePlay(1, 0, 4242 + type, type);   // Klein: re-rolls happen
    const { g, w } = baseWorld(m, 1);
    for (let i = 0; i < 600; i++) w.step();
    const record = g.seed !== m.seed ? { ...m, seed: g.seed } : m;
    const snap = JSON.parse(JSON.stringify(w.snapshot())) as WorldSnapshot;
    for (const r of [record, m]) {
      const stored = JSON.parse(JSON.stringify(r)) as Mission;
      assert.equal(stored.mapType, type, 'the record keeps the map type');
      const g2 = buildGeneratedWorld(stored, { player: 1, hallOf, pick });
      assert.equal(g2.seed, g.seed);
      const w2 = World.restore(g2.terrain, snap, rules, setupOf(m).weapons);
      for (const k of ['height', 'cls', 'tile'] as const) assert.ok(same(w2.terrain[k], w.terrain[k]), `terrain.${k}`);
      assert.equal(w2.hash(), w.hash());
      const w1 = World.restore(buildGeneratedWorld(stored, { player: 1, hallOf, pick }).terrain, snap, rules, setupOf(m).weapons);
      for (let i = 0; i < 300; i++) { w1.step(); w2.step(); }
      assert.equal(w2.hash(), w1.hash());
    }
  }
});

test('map types: a save made with the old site-search rule is rebuilt on its own terrain (restore)', { skip }, () => {
  // Inselmeer, Klein, Viel: the old rule (the corner of the first ring beyond the radius could win)
  // accepted seed 21261 at once, so a save of that world holds 21261; the corrected rule
  // (world-populate.md 2.3) rejects it and re-rolls. Loading the save rebuilds with the old rule
  const m = freePlay(0, 0, 21261, MapType.InlandSea, 2);
  assert.notEqual(buildGeneratedWorld(m, { player: 0, hallOf, pick }).seed, 21261, 'the corrected rule re-rolls');
  const g = buildGeneratedWorld(m, { player: 0, hallOf, pick, restore: true });
  assert.equal(g.seed, 21261, 'restored on the saved seed');
  const t = generateTerrain(21261, m.sizeBits, pick);
  applyMapType(t, 21261, MapType.InlandSea, pick);
  for (const k of ['height', 'cls', 'tile'] as const) assert.ok(same(g.terrain[k], t[k]), `terrain.${k}`);
  // a record whose seed the corrected rule accepts is not touched by restore
  const a = freePlay(0, 1, 4711, MapType.Lakes, 1), ga = buildGeneratedWorld(a, { player: 0, hallOf, pick });
  const ra = buildGeneratedWorld({ ...a, seed: ga.seed }, { player: 0, hallOf, pick, restore: true });
  assert.equal(ra.seed, ga.seed);
  assert.deepEqual(ra.result.objects, ga.result.objects);
  // a record holding a start seed (Inselmeer, Mittel, Wenig, 174231: the old chain ends on 1401,
  // the corrected one on 979): the old rule does not stop on the saved seed either, so restore
  // keeps the current chain
  const st = freePlay(0, 1, 174231, MapType.InlandSea, 0), gs = buildGeneratedWorld(st, { player: 0, hallOf, pick });
  assert.equal(gs.seed, 979);
  assert.equal(buildGeneratedWorld(st, { player: 0, hallOf, pick, restore: true }).seed, 979);
});

test('map types: multiplayer peers build the same world from the start message', { skip }, () => {
  const base = infinite()[0];
  for (const type of TYPES) {
    const setup: GameSetup = { mode: 'random', seed: 31337 + type, sizeBits: 8, resources: 1, development: 1, stock: 1, mapType: type, edition: 'enhanced' };
    const seats: Seat[] = [{ race: 0, kind: 'human', slot: 1, name: 'B' }, { race: 1, kind: 'computer' }, { race: 2, kind: 'human', slot: 0, name: 'A' }];
    const m = mpMission(base, setup, seats);
    assert.equal(m.mapType, type);
    const humans = slotRaces(seats);
    const peers = humans.map(player => baseWorld(m, player, humans));
    assert.equal(worldHash(peers[0].g.terrain, peers[0].g.seed, peers[0].g.result.objects), worldHash(peers[1].g.terrain, peers[1].g.seed, peers[1].g.result.objects));
    for (let i = 0; i < 400; i++) for (const p of peers) p.w.step();
    assert.equal(peers[0].w.hash(), peers[1].w.hash());
  }
});

// ---------------------------------------------------------------- with the add-on rules (Gold)

/** an add-on record (InfiniteAO.mdb) with a map type, as the client builds it: merged rules */
function goldWorld(type: number, seed: number, opt: { size?: number; development?: number; computer?: boolean; ai?: boolean; edition?: 'classic' | 'enhanced' } = {}) {
  const read = dataReader(GOLD);
  const base = parseMdb(read('InfiniteAO.mdb')!)[0];
  const m0 = applyFreePlay(base, { ...spDefaults(), size: opt.size ?? 1, development: opt.development ?? 2, addon: true, mapType: type }, seed);
  const m = opt.computer ? { ...m0, races: m0.races.map(r => ({ ...r, present: true, computer: true })) } : m0;
  const r = rulesOf(GOLD, true);
  const pickOf = (name: string) => parseOs(read(`${name}.os`)!).pick;
  const hall = (race: number) => { const h = r.rules.get(((race << 16) | 40) >>> 0); return h ? { sizeX: h.sizeX, sizeY: h.sizeY, radius: h.radius || 25 } : undefined; };
  const g = buildGeneratedWorld(m, { player: 0, hallOf: hall, pick: CLASS_TILESET.map(pickOf), aoPick: aoPickTables(pickOf), animalTypes: animalTypeCount(r.rules) });
  const w = new World(g.terrain, g.result.objects, r.rules, {
    races: m.races, costs: r.inventions.map(l => l.map(i => i.cost)), prerequisites: r.inventions.map(l => l.map(i => i.prerequisites)),
    goals: m.goals, weapons: r.weapons, orders: [], lists: g.result.lists, edition: opt.edition ?? 'enhanced', ai: opt.ai ?? false,
  });
  return { w, g, m, rules: r };
}

function runUntil(w: World, max: number, done: () => boolean): number {
  for (let i = 0; i < max; i++) { if (done()) return i; w.step(); }
  return done() ? max : -1;
}

/** nearest cell (to p) of the ship's sea body that lies next to island k */
function shoreCell(w: World, ship: Entity, k: number, p: [number, number]): [number, number] | null {
  const n = w.size;
  const comp = (x: number, y: number) => w.naval.seaComp[((y & (n - 1)) << w.bits) | (x & (n - 1))];
  const c = comp(...cellOf(ship));
  let best: [number, number] | null = null, bd = Infinity;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    if (comp(x, y) !== c || !w.naval.shipFree(x, y) || !w.naval.nearIsland(x, y, k)) continue;
    const d = w.logistics.dist(x, y, p[0], p[1]);
    if (d < bd) { bd = d; best = [x, y]; }
  }
  return best;
}

test('map types with the add-on rules: an add-on terrain with open sea, coastal water, island ids, base heights and fish', { skip: skipGold }, () => {
  for (const type of TYPES) {
    const { w, g } = goldWorld(type, 7);
    const t = w.terrain as AddonTerrain;
    assert.equal(w.addon, true, 'add-on mode');
    assert.equal(t.baseHeights, true);
    assert.equal(w.mountain, 250, 'the base mountain limit stays');
    const n = t.size, mask = n - 1, N = n * n;
    const bodies = components(n, t.sizeBits, i => t.cls[i] === CLASS_WATER, true);
    const fishAt = new Set(g.result.objects.filter(o => o.cls === 2).map(o => (o.y << t.sizeBits) | o.x));
    let sea = 0;
    for (let i = 0; i < N; i++) {
      const water = t.cls[i] === CLASS_WATER;
      // (the start town halls' foundations re-tiled their cells in the engine numbering only, as on add-on maps)
      if (!w.pathFlag[i]) assert.equal(CLASS_TILESET[t.cls[i]], ['weg', 'weg', 'schnee', 'rock', 'wiese', 'waldboden', 'gruenwald', 'gelbgras', 'weg', 'wasser1', 'wasser1'][t.aoCls[i]], 'same tile set in both numberings');
      if (!water) { assert.ok(t.island[i] > 0, 'land has an island id'); if (t.cls[i] === CLASS_PATH && !w.pathFlag[i]) assert.equal(t.aoCls[i], AO_CLASS_BEACH); continue; }
      assert.equal(t.island[i], 0);
      const x = i & mask, y = i >> t.sizeBits;
      let land = false;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && t.cls[(((y + dy) & mask) << t.sizeBits) | ((x + dx) & mask)] !== CLASS_WATER) land = true;
      const small = bodies.size[bodies.comp[i]] < OPEN_SEA_BODY;
      assert.equal(t.aoCls[i], land || small ? AO_CLASS_WATER : AO_CLASS_SEA, 'coastal ring and ponds animated, the rest open sea');
      if (t.aoCls[i] === AO_CLASS_SEA) { sea++; if (!fishAt.has(i)) assert.equal(w.shipBlocked[i], 0); }
    }
    assert.ok(sea > 1000, `open sea ${sea}`);
    const fish = g.result.objects.filter(o => o.cls === 2 && o.type >= 41 && o.type <= 45);
    assert.ok(fish.length > 5, `fish ${fish.length}`);
    for (const f of fish) assert.equal(t.aoCls[(f.y << t.sizeBits) | f.x], AO_CLASS_SEA, 'fish in open sea');
    // islands have their own ids; the starts share the mainland's
    const starts = (g.result.starts.filter(s => s) as [number, number][]).map(([x, y]) => w.islandAt(x, y));
    assert.equal(new Set(starts).size, 1);
    if (type !== MapType.Lakes) assert.ok(new Set(t.island).size > 2, 'islands besides the mainland');
  }
});

test('map types with the add-on rules: a harbour at the coast, a shipyard launches a transport, it carries units to an island', { skip: skipGold }, () => {
  const { w } = goldWorld(MapType.InlandSea, 7);
  // a town with a harbour site in its area
  const siteIn = (t: (typeof w.economy.towns)[number], type: number): [number, number] | null => {
    const r = w.rules.get((t.race << 16) | type)!;
    for (let dy = -25; dy <= 25; dy++) for (let dx = -25; dx <= 25; dx++) {
      const x = (t.x + dx) & (w.size - 1), y = (t.y + dy) & (w.size - 1);
      if (w.logistics.canPlace(t, r, x, y)) return [x, y];
    }
    return null;
  };
  const town = w.economy.towns.find(t => siteIn(t, 62))!;
  assert.ok(town, 'a harbour site at the coast of a start town');
  const site = siteIn(town, 62)!;
  const h = town.race;
  town.stock[1] = Math.max(town.stock[1], 25); town.stock[2] = Math.max(town.stock[2], 25);
  w.schedule({ type: 'build', player: h, town: town.id, building: 62, x: site[0], y: site[1] });
  w.step();
  assert.ok(w.entities.some(e => e.kind === Kind.Building && (e.oid & 0xffff) === 62 && cellOf(e)[0] === site[0] && cellOf(e)[1] === site[1]), 'harbour site placed');
  // a shipyard (here placed finished) trains a transport ship: it comes out on open sea
  const ry = w.rules.get((h << 16) | 63)!;
  const ys = siteIn(town, 63)!;
  assert.ok(ys, 'a shipyard site');
  const yard = w.logistics.placeBuilding(town, 63, ...ys)!;
  yard.hp = ry.hp;
  w.logistics.complete(yard);
  const old = new Set(w.entities.filter(e => w.isShip(e)).map(e => e.id));
  for (let i = 0; i < 40; i++) w.step();
  w.schedule({ type: 'train', player: h, building: yard.id, unit: 67 });
  let ship: Entity | undefined;
  assert.ok(runUntil(w, 6000, () => !!(ship = w.entities.find(e => w.isShip(e) && !old.has(e.id) && e.inside < 0))) >= 0, 'a transport ship was launched');
  assert.equal(w.naval.isSea(...cellOf(ship!)), true, 'on open sea');
  // seven units of the town board at the shore, the ship crosses to an island and unloads there
  const home = w.islandAt(town.x, town.y);
  const isl = new Map<number, number>();
  for (let i = 0; i < w.size * w.size; i++) { const v = w.island![i]; if (v && v !== home) isl.set(v, (isl.get(v) ?? 0) + 1); }
  const target = [...isl.entries()].sort((a, b) => b[1] - a[1]).find(([k]) => shoreCell(w, ship!, k, cellOf(ship!)))?.[0];
  assert.ok(target, 'an island in the same sea');
  const units = w.entities.filter(e => e.kind === Kind.Unit && e.owner === h && e.inside < 0 && !w.isShip(e) && w.islandAt(...cellOf(e)) === home).slice(0, 4);
  assert.ok(units.length >= 2);
  const pickup = shoreCell(w, ship!, home, cellOf(units[0]))!;
  w.schedule({ type: 'move', player: h, ids: [ship!.id], x: pickup[0], y: pickup[1] });
  w.step();
  assert.ok(runUntil(w, 6000, () => !ship!.path) >= 0);
  w.schedule({ type: 'order', player: h, ids: units.map(u => u.id), target: ship!.id });
  assert.ok(runUntil(w, 3000, () => ship!.passengers.length === units.length) >= 0, 'everyone aboard');
  const drop = shoreCell(w, ship!, target!, pickup)!;
  w.schedule({ type: 'move', player: h, ids: [ship!.id], x: drop[0], y: drop[1] });
  w.step();
  assert.ok(runUntil(w, 8000, () => !ship!.path) >= 0, 'the ship crossed the sea');
  assert.deepEqual(cellOf(ship!), drop);
  w.schedule({ type: 'unload', player: h, ship: ship!.id });
  w.step();
  assert.ok(runUntil(w, 400, () => units.every(u => u.inside < 0)) >= 0);
  for (const u of units) assert.equal(w.islandAt(...cellOf(u)), target, 'landed on the island');
});

test('map types with the add-on rules: the computer players build harbours and shipyards, fish and train transports', { skip: skipGold }, () => {
  // the original computer player's navy (addon.md 8) on a map type: the Enhanced computer player
  // is still being built and is measured by tools/ai-bench.ts; the naval rules are the same
  const { w } = goldWorld(MapType.InlandSea, 6, { development: 1, computer: true, ai: true, edition: 'classic' });
  const seen = new Set<string>();
  let fishing = false;
  for (let i = 0; i < 20000; i++) {
    w.step();
    if (i % 500) continue;
    for (const e of w.entities) {
      if (!e.alive) continue;
      const ty = e.oid & 0xffff;
      if (e.kind === Kind.Building && (ty === 62 || ty === 63) && e.complete) seen.add(`b${ty}`);
      if (e.kind === Kind.Unit && w.isShip(e)) { seen.add(`s${ty}`); if (ty === 64 && e.job && w.sched.get(e.job)?.kind === NJ.Fishing) fishing = true; }
    }
  }
  assert.ok(seen.has('b63'), 'a computer shipyard');
  assert.ok(seen.has('b62'), 'a computer harbour');
  assert.ok(seen.has('s67'), 'a computer transport ship');
  assert.ok(fishing, 'a computer fishing boat fished');
});

test('map types with the add-on rules: a save rebuilds the add-on terrain and continues identically', { skip: skipGold }, () => {
  const { w, m, g, rules: r } = goldWorld(MapType.Lakes, 11, { computer: true, ai: true });
  for (let i = 0; i < 800; i++) w.step();
  const snap = JSON.parse(JSON.stringify(w.snapshot())) as WorldSnapshot;
  const read = dataReader(GOLD);
  const pickOf = (name: string) => parseOs(read(`${name}.os`)!).pick;
  const hall = (race: number) => { const h = r.rules.get(((race << 16) | 40) >>> 0); return h ? { sizeX: h.sizeX, sizeY: h.sizeY, radius: h.radius || 25 } : undefined; };
  const stored = JSON.parse(JSON.stringify({ ...m, seed: g.seed })) as Mission;
  const g2 = buildGeneratedWorld(stored, { player: 0, hallOf: hall, pick: CLASS_TILESET.map(pickOf), aoPick: aoPickTables(pickOf), animalTypes: animalTypeCount(r.rules) });
  const w2 = World.restore(g2.terrain, snap, r.rules, r.weapons);
  assert.equal(w2.addon, true);
  const ta = w.terrain as AddonTerrain, tb = w2.terrain as AddonTerrain;
  for (const k of ['height', 'cls', 'tile', 'aoCls', 'island'] as const) assert.ok(same(ta[k], tb[k]), `terrain.${k}`);
  assert.ok(same(w.shipBlocked, w2.shipBlocked));
  assert.equal(w2.hash(), w.hash());
  for (let i = 0; i < 400; i++) { w.step(); w2.step(); }
  assert.equal(w2.hash(), w.hash());
});

test('map types with the add-on rules: a save restored onto an add-on terrain that no longer matches loads and runs', { skip: skipGold }, () => {
  // an old save whose rebuild gives another world (world-populate.md 2.3, "Our build") must not throw
  const { w, rules: r } = goldWorld(MapType.Lakes, 11, { computer: true, ai: true });
  for (let i = 0; i < 800; i++) w.step();
  const snap = JSON.parse(JSON.stringify(w.snapshot())) as WorldSnapshot;
  const other = goldWorld(MapType.Coasts, 12).g;
  const w2 = World.restore(other.terrain, snap, r.rules, r.weapons);
  assert.equal(w2.addon, true);
  for (let i = 0; i < 800; i++) w2.step();
  assert.equal(w2.tick, w.tick + 800);
});

test('map types with the add-on rules: harbours and shipyards only at a coast of open sea, never at a pond', { skip: skipGold }, () => {
  const { w } = goldWorld(MapType.Lakes, 7);
  const t = w.terrain as AddonTerrain, n = t.size, mask = n - 1;
  const bodies = components(n, t.sizeBits, i => t.cls[i] === CLASS_WATER, true);
  const town = w.economy.towns[0];
  const r = w.rules.get((town.race << 16) | 62)!;
  // anchors around the ponds (water bodies too small for open sea)
  const anchors = new Set<number>();
  for (let i = 0; i < n * n; i++) {
    if (!bodies.comp[i] || bodies.size[bodies.comp[i]] >= OPEN_SEA_BODY) continue;
    const x = i & mask, y = i >> t.sizeBits;
    for (let dy = -2; dy <= 4; dy++) for (let dx = -2; dx <= 4; dx++) anchors.add((((y + dy) & mask) << t.sizeBits) | ((x + dx) & mask));
  }
  const sites = () => [...anchors].filter(i => w.logistics.canPlace(town, r, i & mask, i >> t.sizeBits)).length;
  assert.equal(sites(), 0, 'no harbour at a pond');
  // the add-on's own rule (addon.md 3.1) would allow many of them: the open-sea test is ours
  delete (t as Partial<AddonTerrain>).baseHeights;
  assert.ok(sites() > 0, 'the base placement rule alone accepts pond sites');
  t.baseHeights = true;
});
