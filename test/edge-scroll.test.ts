// Edge scrolling after the pointer left the full-screen window (side-panel.md 4.2a "Our build").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exitPoint } from '../src/client/edge-scroll.ts';

const W = 1920, H = 1080;

test('a leave position on or beyond the border is used, clamped into the window', {}, () => {
  assert.deepEqual(exitPoint({ x: 1900, y: 500 }, null, { x: 1925, y: 510 }, W, H), { x: 1919, y: 510 });
  assert.deepEqual(exitPoint({ x: 10, y: 3 }, null, { x: 12, y: -4 }, W, H), { x: 12, y: 0 });
  assert.deepEqual(exitPoint({ x: 1, y: 1 }, null, { x: -3, y: -3 }, W, H), { x: 0, y: 0 });
});

test('a fast exit is followed along the movement to the border it crosses', {}, () => {
  // last seen 60 px from the right edge, moving right and a little down: leaves on the right
  assert.deepEqual(exitPoint({ x: 1860, y: 500 }, { x: 1800, y: 490 }, null, W, H), { x: 1919, y: 509.8333333333333 });
  // moving up-left out of the top-left corner region: the top border is reached first
  assert.deepEqual(exitPoint({ x: 100, y: 40 }, { x: 110, y: 80 }, null, W, H), { x: 90, y: 0 });
  // straight down past the side panel's bottom edge
  assert.deepEqual(exitPoint({ x: 1800, y: 1050 }, { x: 1800, y: 1000 }, null, W, H), { x: 1800, y: 1079 });
});

test('a leave position inside the window continues the movement from the last position', {}, () => {
  assert.deepEqual(exitPoint({ x: 1880, y: 300 }, null, { x: 1900, y: 300 }, W, H), { x: 1919, y: 300 });
  // the leave event repeats the last position: the earlier movement gives the direction
  assert.deepEqual(exitPoint({ x: 1860, y: 400 }, { x: 1840, y: 400 }, { x: 1860, y: 400 }, W, H), { x: 1919, y: 400 });
});

test('without any movement the nearest border is taken', {}, () => {
  assert.deepEqual(exitPoint({ x: 1915, y: 600 }, null, null, W, H), { x: 1919, y: 600 });
  assert.deepEqual(exitPoint({ x: 900, y: 3 }, { x: 900, y: 3 }, null, W, H), { x: 900, y: 0 });
  assert.deepEqual(exitPoint({ x: 5, y: 700 }, null, null, W, H), { x: 0, y: 700 });
});

test('the pinned point lies in the edge band the scroll rule tests (x < 2, x >= W - 2, ...)', {}, () => {
  const band = (p: { x: number; y: number }) => p.x < 2 || p.x >= W - 2 || p.y < 2 || p.y >= H - 2;
  for (const [last, prev, leave] of [
    [{ x: 1000, y: 540 }, { x: 990, y: 541 }, null],
    [{ x: 960, y: 1070 }, { x: 961, y: 1060 }, null],
    [{ x: 300, y: 200 }, null, null],
    [{ x: 1919, y: 0 }, null, { x: 1919, y: 0 }],
  ] as const) assert.ok(band(exitPoint(last, prev, leave, W, H)));
});
