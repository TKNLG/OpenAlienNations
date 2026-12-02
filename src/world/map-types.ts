// Enhanced Edition map types (docs/game/enhanced-edition.md R2): a deterministic second pass over
// the original generator's terrain that adds large water: several lakes, an inland sea with a few
// islands, or a sea band along two opposite map edges. Our design, not the original's.
//
// The original generator (terrain.ts) runs first, bit-exact. This pass draws only from its own
// generator (seeded from the terrain seed and the map type), never from the original stream, so
// `terrain.randState` (which the populator continues) is left as it is. Only integer arithmetic
// and the exactly rounded IEEE operations (+, -, *, /, sqrt), no trigonometry or pow: every
// multiplayer peer and every save builds the same map. With the add-on rules (Gold Edition data,
// "Seefahrt: Ja") the terrain becomes an add-on terrain with open sea, coastal water, island ids and
// fish (`addonMapType`). Spec of the steps and numbers: enhanced-edition.md R2 "Our build".

import { MsRand } from './rand.ts';
import { CLASS_PATH, CLASS_WATER, type Terrain } from './terrain.ts';
import { AO_CLASS_BEACH, AO_CLASS_SEA, AO_CLASS_WATER, labelIslands, type AddonTerrain } from './addon-terrain.ts';
import type { MapObject } from '../formats/mission.ts';

/** the Enhanced Edition's "Kartentyp" values; 0 = the original generator alone */
export const MapType = { Classic: 0, Lakes: 1, InlandSea: 2, Coasts: 3 } as const;
export const MAP_TYPE_COUNT = 4;

/** a stored or received map type, anything unknown is Klassisch */
export function mapTypeOf(v: unknown): number {
  const k = Math.trunc(Number(v));
  return k > 0 && k < MAP_TYPE_COUNT ? k : 0;
}

export interface MapTypeResult {
  /** 1 on every land cell of the largest 4-connected land mass, 0 elsewhere (start positions) */
  mainland: Uint8Array;
  /** cells that became water */
  added: number;
  /** land masses besides the mainland (islands, land enclosed by water) */
  islands: number;
}

/** our generator's seed: the terrain seed and the map type mixed (never the original's stream) */
export function mapSeed(seed: number, type: number): number {
  return (Math.imul((seed ^ 0x6d617073) >>> 0, 0x9e3779b1) + Math.imul(type, 0x85ebca6b)) >>> 0;
}

/** smoothstep on 0..1024 (fixed point), 0..1024 */
const smooth = (t: number) => (((t * t) >> 10) * (3072 - 2 * t)) >> 10;
/** smoothstep on 0..1 */
const smooth01 = (u: number) => u * u * (3 - 2 * u);

/**
 * Fractal value noise on the torus: one lattice of random values per octave (`cells` = lattice
 * spacing in cells, each a power of two dividing n), smoothstep interpolation, octave weights
 * 1, 0.6, 0.36, ...; normalised to mean 0 and standard deviation 1. Only +, -, *, / and sqrt
 * (exact IEEE operations), so every engine computes the same values.
 */
function noiseField(n: number, bits: number, rng: MsRand, cells: number[]): Float64Array {
  const out = new Float64Array(n * n);
  let w = 1;
  for (const cell of cells) {
    const g = n / cell;
    const lat = new Float64Array(g * g);
    for (let i = 0; i < lat.length; i++) lat[i] = rng.next() / 32767;
    for (let y = 0; y < n; y++) {
      const gy = Math.floor(y / cell), gy1 = (gy + 1) % g, v = smooth01((y - gy * cell) / cell);
      for (let x = 0; x < n; x++) {
        const gx = Math.floor(x / cell), gx1 = (gx + 1) % g, u = smooth01((x - gx * cell) / cell);
        const a = lat[gy * g + gx] + (lat[gy * g + gx1] - lat[gy * g + gx]) * u;
        const b = lat[gy1 * g + gx] + (lat[gy1 * g + gx1] - lat[gy1 * g + gx]) * u;
        out[(y << bits) | x] += w * (a + (b - a) * v);
      }
    }
    w *= 0.6;
  }
  // to mean 0 and standard deviation 1 (sums in cell order)
  let sum = 0;
  for (let i = 0; i < out.length; i++) sum += out[i];
  const mean = sum / out.length;
  let sq = 0;
  for (let i = 0; i < out.length; i++) sq += (out[i] - mean) * (out[i] - mean);
  const sd = Math.sqrt(sq / out.length) || 1;
  for (let i = 0; i < out.length; i++) out[i] = (out[i] - mean) / sd;
  return out;
}

/** shortest wrapped difference of two coordinates */
const wrapD = (d: number, n: number) => { d %= n; if (d < 0) d += n; return d > n >> 1 ? d - n : d; };

/**
 * Connected components of the cells with `pred` on the torus (4- or 8-connected): label per
 * cell (0 = not in a component) and the size of every label (index = label).
 */
export function components(n: number, bits: number, pred: (i: number) => boolean, eight: boolean): { comp: Int32Array; size: number[] } {
  const mask = n - 1, comp = new Int32Array(n * n), size = [0];
  const stack: number[] = [];
  for (let i = 0; i < n * n; i++) {
    if (comp[i] || !pred(i)) continue;
    const label = size.length;
    let count = 0;
    comp[i] = label;
    stack.push(i);
    while (stack.length) {
      const c = stack.pop()!;
      count++;
      const x = c & mask, y = c >> bits;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if ((!dx && !dy) || (!eight && dx && dy)) continue;
        const j = (((y + dy) & mask) << bits) | ((x + dx) & mask);
        if (!comp[j] && pred(j)) { comp[j] = label; stack.push(j); }
      }
    }
    size.push(count);
  }
  return { comp, size };
}

interface Shape {
  /** 1 = this cell becomes water */
  water: Uint8Array;
  /** water level of every water cell of the shape (-1 = take the level of its body) */
  level: Int32Array;
}

/** the noise of a map: two smooth fields that bend the shapes (domain warp) and one fine field for a ragged shore */
interface Fields { wx: Float64Array; wy: Float64Array; rough: Float64Array; }

function fields(n: number, bits: number, rng: MsRand): Fields {
  const big = [n >> 2, n >> 3, n >> 4];
  return {
    wx: noiseField(n, bits, rng, big),
    wy: noiseField(n, bits, rng, big),
    rough: noiseField(n, bits, rng, [Math.max(4, n >> 4), Math.max(4, n >> 5), 4]),
  };
}

/** a disc of a shape: centre and radius in cells */
type Lobe = [number, number, number];

/**
 * Paint the union of warped, ragged discs: a cell belongs to a lobe when its distance to the
 * lobe's centre, measured after moving the cell by the warp fields (`warp` x radius), in units of
 * the radius, plus `rough` x the fine field, is below 1. Water, or with `land` land carved back
 * out of the water; `cells` collects the new water cells.
 */
function paint(t: Terrain, s: Shape, F: Fields, lobes: Lobe[], warp: number, rough: number, land: boolean, cells?: number[]): void {
  const n = t.size, bits = t.sizeBits, mask = n - 1;
  const best = new Map<number, number>();
  for (const [cx, cy, r] of lobes) {
    const R = Math.ceil(r * (1 + warp * 3 + rough * 3)) + 2;
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
      const i = (((cy + dy) & mask) << bits) | ((cx + dx) & mask);
      const ux = dx + F.wx[i] * warp * r, uy = dy + F.wy[i] * warp * r;
      const v = Math.sqrt(ux * ux + uy * uy) / r + F.rough[i] * rough;
      const b = best.get(i);
      if (b === undefined || v < b) best.set(i, v);
    }
  }
  const order = [...best.keys()].sort((a, b) => a - b);
  for (const i of order) {
    if (best.get(i)! >= 1) continue;
    if (land) { s.water[i] = 0; continue; }
    if (!s.water[i]) cells?.push(i);
    s.water[i] = 1;
  }
}

/** a random unit direction (no trigonometry) */
function direction(rng: MsRand): [number, number] {
  for (;;) {
    const x = (rng.next() % 201) - 100, y = (rng.next() % 201) - 100, d = Math.sqrt(x * x + y * y);
    if (d >= 20 && d <= 100) return [x / d, y / d];
  }
}

/** a lobe and, with chance 1/2 (`extra` true), a smaller second lobe beside it */
function lobesAround(rng: MsRand, x: number, y: number, r: number, extra: boolean): Lobe[] {
  const out: Lobe[] = [[x, y, r]];
  if (extra && (rng.next() & 1)) {
    const [dx, dy] = direction(rng), k = 0.5 + (rng.next() % 31) / 100;
    out.push([x + Math.round(dx * r * 0.65), y + Math.round(dy * r * 0.65), Math.max(2, Math.round(r * k))]);
  }
  return out;
}

/** the p-th percentile (0..100) of the original heights of a cell list */
function percentile(t: Terrain, cells: number[], p: number): number {
  if (!cells.length) return 40;
  const h = cells.map(i => t.height[i]).sort((a, b) => a - b);
  return h[Math.min(h.length - 1, Math.trunc((h.length * p) / 100))];
}

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

/** islands in the water of a shape: `count` ragged discs of radius rMin..rMax, in open water and apart */
function addIslands(t: Terrain, rng: MsRand, s: Shape, F: Fields, count: number, rMin: number, rMax: number, ok: (x: number, y: number) => boolean): number {
  const n = t.size, bits = t.sizeBits, mask = n - 1;
  const placed: Lobe[] = [];
  for (let k = 0; k < count; k++) {
    const r = rMin + (rng.next() % (rMax - rMin + 1));
    for (let tries = 0; tries < 60; tries++) {
      const x = rng.next() & mask, y = rng.next() & mask;
      if (!ok(x, y)) continue;
      // open water all around (no land within r + 6) and apart from the other islands
      const m = r + 6;
      let clear = true;
      for (let dy = -m; dy <= m && clear; dy += 2) for (let dx = -m; dx <= m; dx += 2) {
        if (dx * dx + dy * dy > m * m) continue;
        if (!s.water[(((y + dy) & mask) << bits) | ((x + dx) & mask)]) { clear = false; break; }
      }
      if (!clear || placed.some(([px, py, pr]) => { const dx = wrapD(x - px, n), dy = wrapD(y - py, n); return dx * dx + dy * dy < (r + pr + 10) * (r + pr + 10); })) continue;
      paint(t, s, F, lobesAround(rng, x, y, r, true), 0.3, 0.1, true);
      placed.push([x, y, r]);
      break;
    }
  }
  return placed.length;
}

/** Binnenmeer: one large sea in the middle of the map (a main disc of 0.19 n and two lobes), islands in it */
function inlandSea(t: Terrain, rng: MsRand, s: Shape): void {
  const n = t.size, bits = t.sizeBits;
  const F = fields(n, bits, rng);
  const cx = (n >> 1) + (rng.next() % ((n >> 3) | 1)) - (n >> 4), cy = (n >> 1) + (rng.next() % ((n >> 3) | 1)) - (n >> 4);
  const R0 = Math.round(n * 0.23);
  const lobes: Lobe[] = [[cx, cy, R0]];
  for (let k = 0; k < 2; k++) {
    const [dx, dy] = direction(rng), off = R0 * (0.45 + (rng.next() % 26) / 100);
    lobes.push([cx + Math.round(dx * off), cy + Math.round(dy * off), Math.round(R0 * (0.5 + (rng.next() % 26) / 100))]);
  }
  const cells: number[] = [];
  paint(t, s, F, lobes, 0.25, 0.06, false, cells);
  const L = clamp(percentile(t, cells, 15), 8, 100);
  for (const i of cells) s.level[i] = L;
  const k = n === 128 ? 1 + (rng.next() % 2) : n === 256 ? 2 + (rng.next() % 3) : 4 + (rng.next() % 4);
  const [rMin, rMax] = n === 128 ? [4, 7] : n === 256 ? [6, 13] : [9, 20];
  addIslands(t, rng, s, F, k, rMin, rMax, (x, y) => s.water[(y << bits) | x] === 1);
}

/** Küsten: a sea band about 0.3 n wide along two opposite edges (one band: the map wraps), islands in it */
function coasts(t: Terrain, rng: MsRand, s: Shape): void {
  const n = t.size, bits = t.sizeBits;
  const across = rng.next() & 1;   // 0: the band runs along x = 0 (left and right edges), 1: along y = 0
  const F = fields(n, bits, rng);
  const broad = noiseField(n, bits, rng, [n >> 1, n >> 2]);
  const W0 = n * 0.15;
  const cells: number[] = [];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = (y << bits) | x;
    // the shore moves across by the warp field (0.5 W0) and the half width by +-35 % along it
    const c = (across ? y : x) + (across ? F.wy[i] : F.wx[i]) * 0.3 * W0;
    const v = Math.abs(wrapD(c, n)) / (W0 * Math.max(0.5, 1 + 0.2 * broad[i])) + F.rough[i] * 0.06;
    if (v >= 1) continue;
    s.water[i] = 1; cells.push(i);
  }
  const L = clamp(percentile(t, cells, 15), 8, 100);
  for (const i of cells) s.level[i] = L;
  const k = n === 128 ? 1 + (rng.next() % 2) : n === 256 ? 2 + (rng.next() % 3) : 4 + (rng.next() % 4);
  const [rMin, rMax] = n === 128 ? [4, 7] : n === 256 ? [5, 11] : [8, 18];
  addIslands(t, rng, s, F, k, rMin, rMax, (x, y) => s.water[(y << bits) | x] === 1);
}

/** Seen: several large lakes (radius 8..14, 10..22, 14..32 by map size), apart from each other */
function lakes(t: Terrain, rng: MsRand, s: Shape): void {
  const n = t.size, bits = t.sizeBits, mask = n - 1;
  const F = fields(n, bits, rng);
  const count = n === 128 ? 3 + (rng.next() % 2) : n === 256 ? 5 + (rng.next() % 3) : 13 + (rng.next() % 5);
  const [rMin, rMax] = n === 128 ? [8, 14] : n === 256 ? [10, 22] : [14, 32];
  const placed: Lobe[] = [];
  for (let k = 0; k < count; k++) {
    const r = rMin + (rng.next() % (rMax - rMin + 1));
    for (let tries = 0; tries < 200; tries++) {
      const x = rng.next() & mask, y = rng.next() & mask;
      if (t.height[(y << bits) | x] > 200) continue;   // not in the mountains
      if (placed.some(([px, py, pr]) => { const dx = wrapD(x - px, n), dy = wrapD(y - py, n); return dx * dx + dy * dy < (r + pr + 18) * (r + pr + 18); })) continue;
      const cells: number[] = [];
      paint(t, s, F, lobesAround(rng, x, y, r, true), 0.3, 0.08, false, cells);
      const L = clamp(percentile(t, cells, 20), 8, 120);
      for (const i of cells) s.level[i] = L;
      placed.push([x, y, r]);
      // a large lake may get an island in its middle
      if (r >= 16 && (rng.next() & 1)) {
        const ir = Math.max(3, Math.trunc(r / 5));
        paint(t, s, F, [[x + (rng.next() % 5) - 2, y + (rng.next() % 5) - 2, ir]], 0.3, 0.1, true);
      }
      break;
    }
  }
}

/** shore grading: land within this many cells of the new water is blended down to its level */
const gradeCells = (n: number) => (n === 128 ? 6 : n === 256 ? 8 : 10);

/**
 * Apply map type `type` to a freshly generated terrain (in place): water, levelled water bodies,
 * graded coasts, height bands, shore (`weg`) ring and new tiles for every cell whose class
 * changed. `pick` = the base tile lookups per class (CLASS_TILESET order). Klassisch (0) changes
 * nothing and returns null.
 */
export function applyMapType(t: Terrain, seed: number, type: number, pick: Uint8Array[]): MapTypeResult | null {
  type = mapTypeOf(type);
  if (type === MapType.Classic) return null;
  const n = t.size, bits = t.sizeBits, mask = n - 1, N = n * n;
  const rng = new MsRand(mapSeed(seed, type));
  const s: Shape = { water: new Uint8Array(N), level: new Int32Array(N).fill(-1) };
  if (type === MapType.Lakes) lakes(t, rng, s);
  else if (type === MapType.InlandSea) inlandSea(t, rng, s);
  else coasts(t, rng, s);

  const oldWater = (i: number) => t.cls[i] === CLASS_WATER;
  // clean-up: water specks of the noise go back to land, land specks become water
  {
    const wc = components(n, bits, i => s.water[i] === 1, true);
    for (let i = 0; i < N; i++) if (wc.comp[i] && wc.size[wc.comp[i]] < 30) s.water[i] = 0;
    const lc = components(n, bits, i => !s.water[i] && !oldWater(i), false);
    for (let i = 0; i < N; i++) if (lc.comp[i] && lc.size[lc.comp[i]] < 16) { s.water[i] = 1; s.level[i] = -1; }
  }

  // water bodies (8-connected, the original ponds included): a body with new water is levelled
  // flat at the lowest level of its shapes; ponds that stay apart keep their own level
  const fc = components(n, bits, i => s.water[i] === 1 || oldWater(i), true);
  const bodyLevel = new Int32Array(fc.size.length).fill(-1);
  for (let i = 0; i < N; i++) {
    if (!s.water[i]) continue;
    const b = fc.comp[i], l = s.level[i];
    if (bodyLevel[b] < 0) bodyLevel[b] = 0x7fffffff;
    if (l >= 0 && l < bodyLevel[b]) bodyLevel[b] = l;
  }
  for (let b = 1; b < bodyLevel.length; b++) if (bodyLevel[b] === 0x7fffffff) bodyLevel[b] = 40;
  const isNew = (i: number) => fc.comp[i] > 0 && bodyLevel[fc.comp[i]] >= 0;
  const oldCls = t.cls.slice(), oldHeight = t.height.slice();
  let added = 0;
  for (let i = 0; i < N; i++) {
    if (!isNew(i)) continue;
    if (t.cls[i] !== CLASS_WATER) added++;
    t.cls[i] = CLASS_WATER;
    t.height[i] = bodyLevel[fc.comp[i]];
  }

  // chamfer distance (3 straight, 4 diagonal) from the new water, carrying the nearest body's level
  const D = gradeCells(n), maxD = 3 * D + 4;
  const dist = new Int32Array(N).fill(0x7fffffff), lvl = new Int32Array(N);
  const buckets: number[][] = Array.from({ length: maxD + 1 }, () => []);
  for (let i = 0; i < N; i++) if (isNew(i)) { dist[i] = 0; lvl[i] = t.height[i]; buckets[0].push(i); }
  for (let d = 0; d <= maxD; d++) {
    const q = buckets[d];
    for (let k = 0; k < q.length; k++) {
      const c = q[k];
      if (dist[c] !== d) continue;
      const x = c & mask, y = c >> bits;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const j = (((y + dy) & mask) << bits) | ((x + dx) & mask), nd = d + (dx && dy ? 4 : 3);
        if (nd > maxD || nd >= dist[j] || t.cls[j] === CLASS_WATER) continue;
        dist[j] = nd; lvl[j] = lvl[c]; buckets[nd].push(j);
      }
    }
  }
  // land next to a pond that stayed apart keeps its height (the pond's rim, terrain-gen.md step 3)
  const pondRim = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    if (t.cls[i] !== CLASS_WATER || isNew(i)) continue;
    const x = i & mask, y = i >> bits;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) pondRim[(((y + dy) & mask) << bits) | ((x + dx) & mask)] = 1;
  }
  // grading: the shore ring at the water's level, then a smoothstep up to the original height
  for (let i = 0; i < N; i++) {
    if (t.cls[i] === CLASS_WATER || dist[i] > maxD || pondRim[i]) continue;
    const f = smooth(clamp(Math.trunc(((dist[i] - 4) * 1024) / (3 * D - 4)), 0, 1024));
    t.height[i] = lvl[i] + (((t.height[i] - lvl[i]) * f) >> 10);
  }

  // height bands of the land whose height changed (terrain-gen.md step 2 rule; path classes kept)
  for (let i = 0; i < N; i++) {
    const c = t.cls[i];
    if (c >= CLASS_PATH || t.height[i] === oldHeight[i]) continue;
    const h = t.height[i];
    const band = h > 250 ? 2 : h > 200 ? 4 : h > 130 ? 6 : 0;
    if (band !== (c & 0xfe)) t.cls[i] = band + (c & 1);
  }
  // shore: every land cell with water among its 8 neighbours is `weg` (terrain-gen.md step 3)
  for (let i = 0; i < N; i++) {
    if (t.cls[i] === CLASS_WATER || t.cls[i] === CLASS_PATH) continue;
    const x = i & mask, y = i >> bits;
    let shore = false;
    for (let dy = -1; dy <= 1 && !shore; dy++) for (let dx = -1; dx <= 1; dx++) {
      if ((dx || dy) && t.cls[(((y + dy) & mask) << bits) | ((x + dx) & mask)] === CLASS_WATER) { shore = true; break; }
    }
    if (shore) t.cls[i] = CLASS_PATH;
  }
  // a new tile from the new class's set for every cell whose class changed (rows outer, x inner)
  for (let i = 0; i < N; i++) if (t.cls[i] !== oldCls[i]) t.tile[i] = pick[t.cls[i]][rng.next() & 0xff];

  // the mainland: the largest 4-connected land mass
  const lc = components(n, bits, i => t.cls[i] !== CLASS_WATER, false);
  let best = 0;
  for (let l = 1; l < lc.size.length; l++) if (lc.size[l] > lc.size[best]) best = l;
  const mainland = new Uint8Array(N);
  for (let i = 0; i < N; i++) if (lc.comp[i] === best && best > 0) mainland[i] = 1;
  return { mainland, added, islands: Math.max(0, lc.size.length - 2) };
}

// ------------------------------------------------------------------ with the add-on rules

/** base class -> add-on class with the same tile set (docs/formats/addon.md 8.3); `weg` is beach */
const BASE_TO_AO_CLASS: readonly number[] = [4, 7, 2, 3, 5, 5, 6, 5, 7, 6, AO_CLASS_BEACH, AO_CLASS_WATER];
/** water bodies smaller than this (the original ponds) are coastal water throughout: no ship enters them */
export const OPEN_SEA_BODY = 200;
/** open-sea bodies with at least this many cells get fish */
export const FISH_BODY = 150;

/**
 * A map-type terrain played with the add-on rules (Gold Edition data, "Seefahrt: Ja"): the same
 * cells as an add-on terrain (`AddonTerrain`, integration-addon.md 1). Engine classes, heights and
 * tiles stay; the add-on class of a land cell is the one with its tile set (`weg` = beach); water
 * with land among its 8 neighbours, and every water body (8-connected) below OPEN_SEA_BODY cells,
 * is coastal water (class 10, animated, no ships), the rest open sea (class 9). Island ids label
 * the land, which here is every cell that is not water (`baseHeights`: the base generator's land
 * starts at height 0, and the base height limits stay, mountain 250).
 */
export function addonMapType(t: Terrain): AddonTerrain {
  const n = t.size, bits = t.sizeBits, mask = n - 1, N = n * n;
  const water = (i: number) => t.cls[i] === CLASS_WATER;
  const bodies = components(n, bits, water, true);
  const aoCls = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    if (!water(i)) { aoCls[i] = BASE_TO_AO_CLASS[t.cls[i]]; continue; }
    let coast = bodies.size[bodies.comp[i]] < OPEN_SEA_BODY;
    const x = i & mask, y = i >> bits;
    for (let dy = -1; dy <= 1 && !coast; dy++) for (let dx = -1; dx <= 1; dx++) {
      if ((dx || dy) && !water((((y + dy) & mask) << bits) | ((x + dx) & mask))) { coast = true; break; }
    }
    aoCls[i] = coast ? AO_CLASS_WATER : AO_CLASS_SEA;
  }
  const a: AddonTerrain = Object.assign(t, { addon: true as const, aoCls, island: new Uint8Array(N), baseHeights: true as const });
  labelIslands(a);
  return a;
}

/**
 * Fish for a map-type terrain with the add-on rules: the island populator's rule (docs/formats/
 * addon.md 10.2.5: every open-sea body gets max(1, size / 50, 100, 200 by resources) fish of types
 * 41..45 on random cells of the body without an object), here for 4-connected open-sea bodies of
 * at least FISH_BODY cells, in label order, from our own generator. Returns the fish objects.
 */
export function mapTypeFish(t: AddonTerrain, seed: number, type: number, resources: number, objects: readonly MapObject[]): MapObject[] {
  const n = t.size, bits = t.sizeBits, mask = n - 1;
  const rng = new MsRand(mapSeed(seed ^ 0x46495348, type));   // "FISH"
  const taken = new Set<number>();
  for (const o of objects) taken.add(((o.y & mask) << bits) | (o.x & mask));
  const sea = components(n, bits, i => t.aoCls[i] === AO_CLASS_SEA, false);
  const cellsOf: number[][] = sea.size.map(() => []);
  for (let i = 0; i < n * n; i++) if (sea.comp[i]) cellsOf[sea.comp[i]].push(i);
  const div = [50, 100, 200][Math.max(0, Math.min(2, resources | 0))];
  const out: MapObject[] = [];
  for (let l = 1; l < sea.size.length; l++) {
    const cells = cellsOf[l];
    if (cells.length < FISH_BODY) continue;
    let count = Math.max(1, Math.trunc(cells.length / div));
    for (let tries = 0; count > 0 && tries < 20 * cells.length; tries++) {
      const i = cells[((rng.next() << 15) | rng.next()) % cells.length];
      if (taken.has(i)) continue;
      taken.add(i);
      out.push({ cls: 2, group: 6, type: 41 + (rng.next() % 5), owner: -1, x: i & mask, y: i >> bits, z: t.height[i] });
      count--;
    }
  }
  return out;
}
