// The site and area searches' ring walk (docs/formats/world-populate.md 2.3): only the centre and
// the complete rings with h x s < R can be returned; the corner of the next ring is tested (the
// callback runs) but its result is thrown away. Checked for the shared search of the two free-play
// populators (src/world/ring-walk.ts: populate.ts `search` / `areaSearch`, island-populate.ts
// `areaSearch`) and for Naval.siteSearch (computer founding sites and the founder's approach cell,
// unloading from a ship, the sail-to-coast search, the farmer's planting cell). No game data needed.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ringSearch } from '../src/world/ring-walk.ts';
import { World } from '../src/engine/world.ts';
import type { Terrain } from '../src/world/terrain.ts';

/** the walk of 2.3 written out: the centre, then per ring h the corner (cx+h, cy-h) and 2h steps
 *  each in +y, -x, -y, +x (ending on the corner again), for the rings 1..H, then the corner of
 *  ring H + 1 */
function walk(cx: number, cy: number, H: number, cornerTwice: boolean): [number, number][] {
  const out: [number, number][] = [[cx, cy]];
  for (let h = 1; h <= H; h++) {
    let x = cx + h, y = cy - h;
    out.push([x, y]);
    for (const [dx, dy] of [[0, 1], [-1, 0], [0, -1], [1, 0]])
      for (let k = 0; k < 2 * h; k++) { x += dx; y += dy; if (cornerTwice || k < 2 * h - 1 || dx !== 1) out.push([x, y]); }
  }
  out.push([cx + H + 1, cy - H - 1]);
  return out;
}

/** the last ring that can be returned: the largest h with h x s < R */
const lastRing = (R: number, s: number) => Math.ceil(R / s) - 1;

type Search = (cx: number, cy: number, R: number, test: (x: number, y: number) => boolean) => [number, number] | null;

/**
 * For a search of radius R and scale s around (cx, cy) on an n x n torus: every cell of the
 * centre and rings 1..H is found when it is the only one that fits; the corner of ring H + 1 is
 * never found although it fits and was tested; the cells are tested in walk order.
 */
function checkSearch(search: Search, n: number, cx: number, cy: number, R: number, s: number, cornerTwice: boolean, what: string): void {
  const m = n - 1, H = lastRing(R, s);
  const order = walk(cx, cy, H, cornerTwice).map(([x, y]) => [x & m, y & m] as [number, number]);
  const key = (x: number, y: number) => (y << 16) | x;
  // nothing fits: exactly the cells of the walk are tested, in its order, the corner last
  const seen: [number, number][] = [];
  assert.equal(search(cx, cy, R, (x, y) => { seen.push([x, y]); return false; }), null, `${what}: nothing fits`);
  assert.deepEqual(seen, order, `${what}: test order`);
  // every cell inside (centre, rings 1..H) wins when it is the only one that fits
  const inside = new Set<number>();
  for (let dy = -H; dy <= H; dy++) for (let dx = -H; dx <= H; dx++) {
    const x = (cx + dx) & m, y = (cy + dy) & m;
    inside.add(key(x, y));
    assert.deepEqual(search(cx, cy, R, (px, py) => px === x && py === y), [x, y], `${what}: cell (${dx}, ${dy}) is found`);
  }
  assert.equal(inside.size, (2 * H + 1) ** 2);
  // the corner of ring H + 1 fits but is never returned; the test ran on it
  const kx = (cx + H + 1) & m, ky = (cy - H - 1) & m;
  assert.ok(!inside.has(key(kx, ky)));
  let tested = 0;
  assert.equal(search(cx, cy, R, (x, y) => { if (x === kx && y === ky) { tested++; return true; } return false; }), null,
    `${what}: the corner of ring ${H + 1} is never returned`);
  assert.equal(tested, 1, `${what}: the corner of ring ${H + 1} was tested once`);
  // everything outside the rings fits as well: still nothing
  assert.equal(search(cx, cy, R, (x, y) => !inside.has(key(x, y))), null, `${what}: nothing beyond ring ${H}`);
}

test('ring search (populate.ts, island-populate.ts): the corner of the first ring with h x s >= R is tested but never returned', {}, () => {
  const n = 256, mask = n - 1;
  const cases: { what: string; R: number; s: number; H: number }[] = [
    { what: 'resource site search, radius 15 (forest, bush)', R: 15, s: 1, H: 14 },
    { what: 'resource site search, radius 25 (stone)', R: 25, s: 2, H: 12 },
    { what: 'start position area search, 9 x 9, radius 35', R: 35, s: 2, H: 17 },
    { what: 'player area search, 6 x 6, radius n/2 on a 128 map', R: 64, s: 2, H: 31 },
    { what: 'area search, 1 x 1, radius 2', R: 2, s: 1, H: 1 },
  ];
  for (const c of cases) {
    assert.equal(lastRing(c.R, c.s), c.H, c.what);
    // near the map edge, so the walk wraps
    checkSearch((cx, cy, R, fits) => ringSearch(cx, cy, R, c.s, mask, fits), n, 3, n - 2, c.R, c.s, true, c.what);
  }
});

test('ring search: the 6 x 6 player area search on a 256 map returns rings 1..63, never the corner of ring 64', {}, () => {
  const n = 256, mask = n - 1, cx = 100, cy = 100;
  let tested = 0;
  // the only fitting cell is the corner of ring 64
  assert.equal(ringSearch(cx, cy, n >> 1, 2, mask, (x, y) => { tested++; return x === cx + 64 && y === cy - 64; }), null);
  assert.equal(tested, 1 + 63 * 64 * 4 + 63 + 1, 'the centre, rings 1..63 (8h + 1 tests each), the corner of ring 64');
  // the corners of ring 63 are found
  for (const [x, y] of [[cx + 63, cy - 63], [cx + 63, cy + 63], [cx - 63, cy + 63], [cx - 63, cy - 63]])
    assert.deepEqual(ringSearch(cx, cy, n >> 1, 2, mask, (px, py) => px === x && py === y), [x, y]);
});

function flatTerrain(bits: number): Terrain {
  const n = 1 << bits;
  return { sizeBits: bits, size: n, height: new Uint16Array(n * n).fill(128), cls: new Uint8Array(n * n), tile: new Uint8Array(n * n) };
}

test('Naval.siteSearch: the corner of the first ring with h x s >= R is tested but never returned', {}, () => {
  const w = new World(flatTerrain(7), []);
  const n = w.size;
  const cases: { what: string; R: number; s: number; H: number }[] = [
    { what: 'farmer planting cell, radius 2', R: 2, s: 1, H: 1 },
    { what: 'unloading from a ship, radius 5', R: 5, s: 1, H: 4 },
    { what: 'computer founding site, radius 20', R: 20, s: 2, H: 9 },
    { what: 'founder approach cell, radius 30', R: 30, s: 2, H: 14 },
    { what: 'sail to coast, radius 32', R: 32, s: 2, H: 15 },
  ];
  for (const c of cases) {
    assert.equal(lastRing(c.R, c.s), c.H, c.what);
    // our walk tests each ring's start corner once (the original twice; the tests are pure or
    // idempotent, so the outcome is the same)
    checkSearch((cx, cy, R, fits) => w.naval.siteSearch(cx, cy, R, fits), n, n - 1, 2, c.R, c.s, false, c.what);
  }
});
