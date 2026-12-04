// Enhanced Edition rule D3: static objects under black (unexplored) ground in front of them are not
// drawn. Spec: docs/game/enhanced-edition.md D3, docs/game/fog-of-war.md 5.2.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { underBlackGround, hiddenBehindFog, occludable, groundTop, fogFactor, FOG_BLACK, type FogGround, type FogOcclusionView } from '../src/client/fog-occlusion.ts';
import { Camera } from '../src/client/camera.ts';

const BITS = 4, N = 1 << BITS;
const at = (x: number, y: number) => ((y & (N - 1)) << BITS) | (x & (N - 1));

/** a 16 x 16 map at the base height, every vertex in sight */
function map(): { g: FogGround; height: Uint16Array; shade: Uint8Array } {
  const height = new Uint16Array(N * N).fill(128);
  const shade = new Uint8Array(N * N).fill(255);
  return { g: { size: N, sizeBits: BITS, height }, height, shade };
}
/** every vertex whose row x + y (unwrapped, from a corner at (ox, oy)) lies in r0..r1 */
function rows(r0: number, r1: number, f: (i: number) => void, ox = 0, oy = 0): void {
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const r = x + y;
    if (r >= r0 && r <= r1) f(at(x + ox, y + oy));
  }
}

// The object: a bush on cell (5, 5) (row 10), anchor point (5.5, 5.5) at the cell's height 128,
// drawn at screen y = 11 * 22 - 128 = 114. A ridge 100 high on the vertex rows 13..15 in front
// rises on the screen to 13 * 22 - 228 = 58 above the anchor's 114: the anchor lies under quad
// (7, 7), whose lower triangle (left (8, 7), right (7, 8), bottom (8, 8)) covers it.
const AX = 5.5, AY = 5.5, AH = 128;
function ridge(blackFrom = 12): { g: FogGround; height: Uint16Array; shade: Uint8Array } {
  const s = map();
  rows(13, 15, i => { s.height[i] = 228; });
  rows(blackFrom, 99, i => { s.shade[i] = 0; });
  return s;
}

test('the test geometry is the client projection: the ridge reaches above the anchor point on the screen', {}, () => {
  const [ax, ay] = Camera.project(AX, AY, AH);
  const [tx, ty] = Camera.project(7, 7, 228);
  assert.equal(ax, tx);   // same screen column
  assert.ok(ty < ay);     // the ridge's vertex is higher on the screen
});

test('an object behind a raised, unexplored ridge is under black ground', {}, () => {
  const { g, shade } = ridge();
  assert.equal(underBlackGround(g, groundTop(g), shade, AX, AY, AH), true);
});

test('the same ridge explored or in sight hides nothing', {}, () => {
  const lit = ridge(99);
  assert.equal(underBlackGround(lit.g, groundTop(lit.g), lit.shade, AX, AY, AH), false);
  const dim = ridge();
  rows(12, 99, i => { dim.shade[i] = 128; });
  assert.equal(underBlackGround(dim.g, groundTop(dim.g), dim.shade, AX, AY, AH), false);
});

test('flat ground: unexplored ground in front never covers an object', {}, () => {
  const { g, shade } = map();
  rows(11, 99, i => { shade[i] = 0; });   // everything from the next row on unexplored
  assert.equal(underBlackGround(g, groundTop(g), shade, AX, AY, AH), false);
  // the object's own corners black too (an object at the edge of the explored area)
  rows(10, 99, i => { shade[i] = 0; });
  assert.equal(underBlackGround(g, groundTop(g), shade, AX, AY, AH), false);
});

test('black ground behind an object (farther rows) is not in front of it, raised or not', {}, () => {
  const s = map();
  rows(0, 10, i => { s.shade[i] = 0; });          // unexplored behind, up to the object's own row
  rows(4, 8, i => { s.height[i] = 400; });         // and a high hill there
  assert.equal(underBlackGround(s.g, groundTop(s.g), s.shade, AX, AY, AH), false);
});

test('only the quad drawn last counts: a lit wall in front of the black ridge shows', {}, () => {
  const s = ridge();
  rows(17, 19, i => { s.height[i] = 328; s.shade[i] = 255; });   // nearer and higher, in sight
  assert.equal(underBlackGround(s.g, groundTop(s.g), s.shade, AX, AY, AH), false);
});

test('on a fog ramp only the nearly black part hides (fog factor below 1/8)', {}, () => {
  // the anchor lies in the triangle left (8, 7), right (7, 8), bottom (8, 8): on its column the
  // left-right edge is at y 102 and the bottom at 224, so the bottom corner's weight there is
  // 12 / 122 = 0.098 and the left and right corners share the rest
  const s = ridge();
  s.shade[at(8, 8)] = 255;                    // bottom in sight: 0.098 x 1 = 0.098 < 1/8
  assert.equal(underBlackGround(s.g, groundTop(s.g), s.shade, AX, AY, AH), true);
  s.shade[at(8, 7)] = 128;                    // left explored: + 0.451 x 1/2 = 0.32
  assert.equal(underBlackGround(s.g, groundTop(s.g), s.shade, AX, AY, AH), false);
  assert.equal(FOG_BLACK, 1 / 8);
});

test('the fog factor per vertex is the terrain shader\'s: in sight 1, explored 1/2, unexplored 0', {}, () => {
  assert.equal(fogFactor(255), 1);
  assert.equal(fogFactor(192), 1);
  assert.equal(fogFactor(191), 0.5);
  assert.equal(fogFactor(128), 0.5);
  assert.equal(fogFactor(65), 0.5);
  assert.equal(fogFactor(64), 0);
  assert.equal(fogFactor(0), 0);
});

test('the map wraps: a ridge across the edge covers an object near the opposite edge', {}, () => {
  // the same picture shifted by (10, 10): object on cell (15, 15), the ridge on cells 0..3
  const s = map();
  rows(13, 15, i => { s.height[i] = 228; }, 10, 10);
  rows(12, 99, i => { s.shade[i] = 0; }, 10, 10);
  assert.equal(underBlackGround(s.g, groundTop(s.g), s.shade, AX + 10, AY + 10, AH), true);
});

test('groundTop is the highest vertex; rows it cannot lift up to the point are not tested', {}, () => {
  const { g, shade } = ridge();
  assert.equal(groundTop(g), 228);
  // a bound below the ridge's height skips the ridge rows (the client always passes the real top)
  assert.equal(underBlackGround(g, 128, shade, AX, AY, AH), false);
});

test('the rule applies only in the Enhanced Edition, with fog drawn, to static objects', {}, () => {
  const { g, shade } = ridge();
  const view = (edition: string | undefined, fog: FogOcclusionView['fog']): FogOcclusionView => ({ edition, fog, ground: g, top: groundTop(g) });
  const fogOn = { off: false, shade }, magicEye = { off: true, shade };
  assert.equal(hiddenBehindFog(view('enhanced', fogOn), true, AX, AY, AH), true);
  // Classic keeps the original's picture: the object shows on the black hill
  assert.equal(hiddenBehindFog(view('classic', fogOn), true, AX, AY, AH), false);
  assert.equal(hiddenBehindFog(view(undefined, fogOn), true, AX, AY, AH), false);
  // fog off (MAGICEYE) or no fog at all: nothing changes
  assert.equal(hiddenBehindFog(view('enhanced', magicEye), true, AX, AY, AH), false);
  assert.equal(hiddenBehindFog(view('enhanced', null), true, AX, AY, AH), false);
  // units, animals and ships are never hidden by it
  assert.equal(hiddenBehindFog(view('enhanced', fogOn), false, AX, AY, AH), false);
});

test('static objects only: buildings, sites and nature but animals and fish; never units or ships', {}, () => {
  assert.equal(occludable(1, 0), true);           // building or construction site
  assert.equal(occludable(2, 8), true);           // tree
  assert.equal(occludable(2, 9), true);           // bush
  assert.equal(occludable(2, 13), true);          // stone
  assert.equal(occludable(2, 0), true);           // rubble (type 38)
  assert.equal(occludable(2, undefined), true);   // nature without a record
  assert.equal(occludable(2, 7), false);          // animal
  assert.equal(occludable(2, 15), false);         // Gold fish shoal
  assert.equal(occludable(0, 0), false);          // unit
  assert.equal(occludable(0, 14), false);         // ship
});
