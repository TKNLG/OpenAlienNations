// Selection rings (Enhanced Edition comfort option): where they sit, how large they are, their
// colours. Spec: docs/rendering/objects.md 7.3. The last test checks the ground point against the
// real sprites (AN_DATA).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { Camera } from '../src/client/camera.ts';
import { groundOffset, ringShape, ringRadius, ringColour, ringStroke, RING_NEUTRAL, BUILDING_MARGIN, type RingSubject } from '../src/client/selection-rings.ts';
import { parseOd } from '../src/formats/od.ts';
import { parseGdIndex, decodeGdFrames } from '../src/formats/gd.ts';
import { DATA } from './helpers/mission.ts';

const unit = (type = 9, owner = 0, cls = 0): RingSubject => ({ kind: 0, type, cls, sizeX: 1, sizeY: 1, owner });
const building = (sizeX: number, sizeY: number, owner = 1): RingSubject => ({ kind: 1, type: 37, cls: 0, sizeX, sizeY, owner });
/** every footprint of the base game and the add-on (dv.odb, Addon.odb) */
const FOOTPRINTS: [number, number][] = [[1, 1], [2, 2], [3, 2], [2, 3], [3, 3], [4, 4], [3, 4], [4, 3]];

test('a 1 x 1 object stands half a cell above its sprite anchor point: the grid vertex of its cell', {}, () => {
  assert.deepEqual(groundOffset(1, 1), [0, -22]);
  const s = ringShape(unit());
  assert.equal(s.dx, 0);
  assert.equal(s.dy, -22);
  // the same for nature objects and ships, whatever their record footprint says
  assert.equal(ringShape({ kind: 2, type: 33, cls: 7, sizeX: 2, sizeY: 2, owner: -1 }).dy, -22);
  assert.equal(ringShape(unit(65, 1, 14)).dy, -22);
});

test('a building ring is centred on the footprint whose front corner is the anchor point', {}, () => {
  assert.deepEqual(groundOffset(2, 2), [0, -44]);
  assert.deepEqual(groundOffset(3, 2), [16, -55]);
  assert.deepEqual(groundOffset(2, 3), [-16, -55]);
  for (const [sx, sy] of FOOTPRINTS) {
    // the drawn footprint spans (X + 0.5 - sx .. X + 0.5) x (Y + 0.5 - sy .. Y + 0.5); relative to
    // the anchor point (X + 0.5, Y + 0.5) its corners are (0 | -sx, 0 | -sy)
    const corners = [[0, 0], [-sx, 0], [0, -sy], [-sx, -sy]].map(([x, y]) => Camera.project(x, y, 128));
    assert.deepEqual(corners[0], [0, 0], 'front corner on the anchor point');
    const cx = corners.reduce((a, c) => a + c[0], 0) / 4, cy = corners.reduce((a, c) => a + c[1], 0) / 4;
    const s = ringShape(building(sx, sy));
    assert.ok(Math.abs(s.dx - cx) < 1e-9 && Math.abs(s.dy - cy) < 1e-9, `${sx}x${sy}`);
  }
});

test('rings are ground circles: the projection\'s 64 : 44 proportions, building rings just outside the footprint corners', {}, () => {
  for (const s of [unit(), unit(34), unit(64, 0, 14), unit(67, 2, 14), building(2, 2), building(4, 3),
    { kind: 2, type: 9, cls: 8, sizeX: 1, sizeY: 1, owner: -1 }, { kind: 2, type: 29, cls: 13, sizeX: 1, sizeY: 1, owner: -1 }]) {
    const r = ringShape(s);
    assert.ok(Math.abs(r.rx / r.ry - 64 / 44) < 1e-9);
  }
  for (const [sx, sy] of FOOTPRINTS) {
    const s = ringShape(building(sx, sy));
    const inside = (x: number, y: number) => ((x - s.dx) / s.rx) ** 2 + ((y - s.dy) / s.ry) ** 2;
    for (const [x, y] of [[0, 0], [-sx, 0], [0, -sy], [-sx, -sy]]) {
      const [px, py] = Camera.project(x, y, 128);
      const v = inside(px, py);
      // every corner lies inside the ring, at the same fraction of its radius
      assert.ok(Math.abs(Math.sqrt(v) - 1 / BUILDING_MARGIN) < 1e-9, `${sx}x${sy} corner ${x},${y}: ${v}`);
    }
  }
  // a unit's ring is smaller than its cell, a ship's larger, a mount's in between
  assert.ok(ringShape(unit()).rx < 32);
  assert.ok(ringRadius(unit(34)) > ringRadius(unit()));
  // the add-on palms' root stocks reach the anchor point: a wider ring than the base game's trees
  const tree = (type: number): RingSubject => ({ kind: 2, type, cls: 8, sizeX: 1, sizeY: 1, owner: -1 });
  for (const palm of [46, 47, 48, 49]) assert.ok(ringRadius(tree(palm)) > ringRadius(tree(9)));
  assert.ok(ringShape(unit(66, 1, 14)).rx > 32);
});

test('ring colours: Amazons red, Pimmons blue, Sajiki gold, objects without a nation neutral', {}, () => {
  const [ar, ag, ab] = ringColour(0), [pr, pg, pb] = ringColour(1), [sr, sg, sb] = ringColour(2);
  assert.ok(ar > 0.9 && ar > 3 * ag && ar > 3 * ab, 'red');
  assert.ok(pb > 0.9 && pb > pr && pb > pg, 'blue');
  assert.ok(sr > 0.9 && sg > 0.7 && sb < 0.3, 'gold');
  assert.deepEqual(ringColour(-1), RING_NEUTRAL);
  assert.deepEqual(ringColour(7), RING_NEUTRAL);
  const [nr, ng, nb] = RING_NEUTRAL;
  assert.ok(Math.max(nr, ng, nb) - Math.min(nr, ng, nb) < 0.1, 'neutral is unsaturated');
});

test('stroke: thin at every zoom, a little wider when zoomed in, scaled by the device pixel ratio', {}, () => {
  let last = 0;
  for (const z of [0.25, 0.5, 1, 1.5, 2, 3]) {
    const { core, rim } = ringStroke(z);
    assert.ok(core >= 1.3 && core <= 2.6 && core >= last);
    assert.equal(rim, 1);
    last = core;
  }
  assert.equal(ringStroke(1, 2).core, ringStroke(1).core * 2);
});

// ---------------------------------------------------------------- real data

const HAS_DATA = !!DATA && existsSync(`${DATA}/dv.OD`) && existsSync(`${DATA}/dv.gd`);

test('the sprites agree: feet half a cell above the anchor point, a building\'s front corner on it', { skip: !HAS_DATA && 'AN_DATA not found' }, () => {
  const od = parseOd(new Uint8Array(readFileSync(`${DATA}/dv.OD`)));
  const b = new Uint8Array(readFileSync(`${DATA}/dv.gd`));
  const gd = parseGdIndex(b, b.length);
  /** anchor y minus the lowest opaque row (alpha > 192) of a slot's first frame */
  const lift = (id: number, slot: number) => {
    const d = od.get(id), name = d?.slots[slot];
    const e = name ? gd.byName.get(name) : undefined;
    if (!d || !e) return null;
    const px = decodeGdFrames(e, b.subarray(e.dataOffset, e.dataOffset + e.dataLength), 0)[0];
    for (let y = e.height - 1; y >= 0; y--) for (let x = 0; x < e.width; x++) if (px[(y * e.width + x) * 4 + 3] > 192) return d.anchorY - (e.top + y);
    return null;
  };
  const median = (v: number[]) => { const s = [...v].sort((a, c) => a - c); return s[s.length >> 1]; };
  // walkers of the three nations (types 9..33, standing pose facing the viewer) and standing trees
  const feet: number[] = [];
  for (let race = 0; race < 3; race++) for (let type = 9; type <= 33; type++) { const v = lift(((race << 16) | type) >>> 0, 3); if (v !== null) feet.push(v); }
  const trees: number[] = [];
  for (let type = 9; type <= 12; type++) { const v = lift(((6 << 16) | type) >>> 0, 32); if (v !== null) trees.push(v); }
  // finished buildings of the three nations
  const fronts: number[] = [];
  for (let race = 0; race < 3; race++) for (let type = 37; type <= 61; type++) { const v = lift(((race << 16) | type) >>> 0, 1); if (v !== null) fronts.push(v); }
  assert.ok(feet.length > 60 && trees.length === 4 && fronts.length > 60);
  // 22 px is the vertex; the lowest pixel of a figure is its front foot, a few px lower
  assert.ok(median(feet) >= 14 && median(feet) <= 24, `feet ${median(feet)}`);
  assert.ok(median(trees) >= 14 && median(trees) <= 24, `trees ${median(trees)}`);
  assert.ok(median(fronts) >= 0 && median(fronts) <= 8, `fronts ${median(fronts)}`);
});
