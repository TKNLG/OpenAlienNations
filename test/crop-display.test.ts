// Farm crops on screen: growth row frame 0 while growing, the growth row once at ripening (the last
// frame for one redraw), then the ripe picture; the Sajiki ripe picture loops at its own speed in
// wall-clock time; a loaded save replays the ripening animation. The simulation side is unchanged:
// a planted crop ripens exactly 599 ticks after it was made.
// Spec: docs/rendering/objects.md 2.3 and 14, docs/game/units-and-jobs.md 7.5.
// The data tests need AN_DATA (dv.OD, Pimmons.mdb 2: an active, staffed farm).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { parseOd } from '../src/formats/od.ts';
import { ObjDisplay, cropFrame, CROP_SLOT_ST, CROP_SLOT_MS, type CropRows } from '../src/client/display.ts';
import { cropRipeAt, CROP_GROWTH_TICKS } from '../src/client/looks.ts';
import { Kind, type Entity } from '../src/engine/world.ts';
import { loadMission } from './helpers/mission.ts';

const DATA = process.env.AN_DATA ?? '';
const skip = !(DATA && existsSync(`${DATA}/dv.OD`)) && 'AN_DATA not set';

const COCOA: CropRows = { stFrames: 8, stFps: 7, msFrames: 1, msSpeed: -1 };
const MUSHROOM: CropRows = { stFrames: 4, stFps: 7, msFrames: 1, msSpeed: -1 };
const MAGGOTS: CropRows = { stFrames: 6, stFps: 7, msFrames: 5, msSpeed: 7 };
const ST = (frame: number) => ({ slot: CROP_SLOT_ST, frame });
const MS = (frame: number) => ({ slot: CROP_SLOT_MS, frame });

test('crop growing: growth row frame 0 for the whole growth, whatever the time (objects.md 14.1)', {}, () => {
  const d = new ObjDisplay(() => 0);
  for (const t of [0, 100, 598.9]) assert.deepEqual(cropFrame(d, null, COCOA, t, t * 100), ST(0));
});

test('crop ripening: the growth row once, frame floor((n - 1) x elapsed / T), T = n x 10/7 ticks; last frame for one redraw', {}, () => {
  const d = new ObjDisplay(() => 0);
  const R = 1000, T = 80 / 7;   // cocoa: 8 frames at 7 fps of game time
  assert.deepEqual(cropFrame(d, R, COCOA, R, 0), ST(0));
  assert.deepEqual(cropFrame(d, R, COCOA, R + T / 7 - 0.01, 0), ST(0));
  assert.deepEqual(cropFrame(d, R, COCOA, R + T / 7 + 0.01, 0), ST(1));
  assert.deepEqual(cropFrame(d, R, COCOA, R + T / 2, 0), ST(3));
  assert.deepEqual(cropFrame(d, R, COCOA, R + T - 0.01, 0), ST(6), 'frames 0 .. n-2 while T runs');
  assert.deepEqual(cropFrame(d, R, COCOA, R + T + 0.5, 0), ST(7), 'the last frame: one redraw');
  assert.deepEqual(cropFrame(d, R, COCOA, R + T + 0.6, 10), MS(0), 'then the ripe picture');
  assert.deepEqual(cropFrame(d, R, COCOA, R + 500, 99999), MS(0), 'a still picture from then on');
  // mushrooms: 4 frames, T = 40/7 ticks
  const m = new ObjDisplay(() => 0);
  assert.deepEqual([0, 2, 4, 5.6].map(e => cropFrame(m, R, MUSHROOM, R + e, 0).frame), [0, 1, 2, 2]);
  assert.deepEqual(cropFrame(m, R, MUSHROOM, R + 6, 0), ST(3));
  assert.deepEqual(cropFrame(m, R, MUSHROOM, R + 6.1, 0), MS(0));
});

test('Sajiki crops: after the ripening animation MS0 loops at 7 fps of wall clock until removed (objects.md 2.3)', {}, () => {
  const d = new ObjDisplay(() => 0);
  const R = 50, T = 60 / 7;
  assert.deepEqual(cropFrame(d, R, MAGGOTS, R + T / 2, 0), ST(2));
  assert.deepEqual(cropFrame(d, R, MAGGOTS, R + T - 0.01, 1000), ST(4));
  assert.deepEqual(cropFrame(d, R, MAGGOTS, R + T + 0.01, 1000), ST(5));
  const at = 1100;   // the redraw that ends the animation starts the loop
  assert.deepEqual(cropFrame(d, R, MAGGOTS, R + T + 1, at), MS(0));
  // wall clock: 1000/7 ms per frame, 5 frames, independent of the game time passed
  const frames = [0, 142, 143, 286, 572, 714, 715, 1000].map(ms => cropFrame(d, R, MAGGOTS, R + T + 1 + (ms % 3), at + ms).frame);
  assert.deepEqual(frames, [0, 0, 1, 2, 4, 4, 0, 2]);
  // it keeps its phase while the game is paused (t fixed) and much later
  assert.equal(cropFrame(d, R, MAGGOTS, R + T + 1, at + 7000).frame, 4);   // 49 frames -> 49 mod 5
});

test('crop ripening off screen: when first drawn after T, the last frame once, then the ripe picture (objects.md 14.3)', {}, () => {
  const d = new ObjDisplay(() => 0);
  assert.deepEqual(cropFrame(d, null, MAGGOTS, 10, 0), ST(0), 'seen while growing');
  // not drawn while it ripened; drawn again much later
  assert.deepEqual(cropFrame(d, 609, MAGGOTS, 900, 5000), ST(5));
  assert.deepEqual(cropFrame(d, 609, MAGGOTS, 900.1, 5020), MS(0));
  assert.equal(cropFrame(d, 609, MAGGOTS, 901, 5020 + 300).frame, 2, 'the loop starts at that redraw');
});

test('crop ripening start: planting tick + 599, or the load if later (every ripe crop replays after a load)', {}, () => {
  const crop = (amount: number, growJob: number, actionTick: number) => ({ kind: Kind.Nature, amount, growJob, actionTick }) as unknown as Entity;
  assert.equal(CROP_GROWTH_TICKS, 599);
  assert.equal(cropRipeAt(crop(0, 7, 100), -Infinity), null, 'growing');
  assert.equal(cropRipeAt(crop(1, 0, 100), -Infinity), 699);
  assert.equal(cropRipeAt(crop(1, 0, 100), 5000), 5000, 'loaded at 5000: replays from the load');
  assert.equal(cropRipeAt(crop(0, 7, 4800), 5000), null, 'still growing at the load: no replay');
  assert.equal(cropRipeAt(crop(1, 0, 4800), 5000), 5399, 'ripened after the load: the normal ripening');
  // a new start (a replay) restarts the display state
  const d = new ObjDisplay(() => 0);
  cropFrame(d, 699, COCOA, 2000, 0); cropFrame(d, 699, COCOA, 2001, 0);
  assert.deepEqual(cropFrame(d, 699, COCOA, 2002, 0), MS(0));
  assert.deepEqual(cropFrame(d, 5000, COCOA, 5000, 0), ST(0));
});

test('dv.OD: the crop rows; the only base pictures with their own speed are the Sajiki crops and the explosions (objects.md 2.3, 14.2)', { skip }, () => {
  const od = parseOd(readFileSync(`${DATA}/dv.OD`));
  const row = (type: number, slot: number) => { const l = od.get((6 << 16) | type)!.layers[slot]![0]; return [l.name, l.frames, l.speed]; };
  for (let k = 0; k < 4; k++) {
    assert.deepEqual(row(17 + k, 8), [`RS\\VE\\KAKO${k + 1}\\ST0`, 8, -1]);
    assert.deepEqual(row(17 + k, 0), [`RS\\VE\\KAKO${k + 1}\\MS0`, 1, -1]);
    assert.deepEqual(row(21 + k, 8), [`RS\\VE\\PILZ${k + 1}\\ST0`, 4, -1]);
    assert.deepEqual(row(21 + k, 0), [`RS\\VE\\PILZ${k + 1}\\MS0`, 1, -1]);
    assert.deepEqual(row(25 + k, 8), [`RS\\VE\\FLEISCH${k + 1}\\ST0`, 6, -1]);
    assert.deepEqual(row(25 + k, 0), [`RS\\VE\\FLEISCH${k + 1}\\MS0`, 5, 7]);
  }
  // base actions are 0 and 4 (slots 0..7, 32..39)
  const own: string[] = [];
  for (const d of od.values()) d.layers.forEach((ls, s) => { if (ls && (s < 8 || (s >= 32 && s < 40)) && ls[0].speed !== -1) own.push(ls[0].name); });
  assert.deepEqual(own.sort(), [
    'BULLET\\VE\\EXPLOSION1\\MS0', 'BULLET\\VE\\EXPLOSION2\\MS0', 'BULLET\\VE\\EXPLOSION3\\MS0',
    'RS\\VE\\FLEISCH1\\MS0', 'RS\\VE\\FLEISCH2\\MS0', 'RS\\VE\\FLEISCH3\\MS0', 'RS\\VE\\FLEISCH4\\MS0',
  ]);
});

test('simulation: a planted crop ripens exactly 599 ticks after it was made, with no other change of its display fields (units-and-jobs.md 7.5)', { skip }, () => {
  const { world: w } = loadMission('Pimmons.mdb', 2, DATA, false);
  const known = new Set(w.entities.map(e => e.id));
  let found: Entity | undefined;
  for (let i = 0; i < 3000 && !found; i++) {
    w.step();
    found = w.entities.find(e => !known.has(e.id) && e.kind === Kind.Nature && (w.rules.get(e.oid)?.cls ?? 0) >= 10 && (w.rules.get(e.oid)?.cls ?? 0) <= 12);
  }
  assert.ok(found, 'the farmer planted a crop');
  const crop = found as Entity;
  const made = crop.actionTick;
  assert.equal(made, w.tick);
  assert.equal(cropRipeAt(crop, -Infinity), null);
  while (w.tick < made + CROP_GROWTH_TICKS - 1) { w.step(); assert.equal(crop.amount, 0); }
  assert.ok(crop.growJob, 'still growing one tick before');
  w.step();
  assert.equal(w.tick, made + CROP_GROWTH_TICKS);
  assert.equal(crop.amount, 1, 'ripe');
  assert.equal(crop.actionTick, made, 'the planting tick stays (the client derives the ripening tick from it)');
  assert.equal(cropRipeAt(crop, -Infinity), w.tick);
});
