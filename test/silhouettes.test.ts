// Unit silhouettes behind buildings and trees (Enhanced Edition comfort option "Silhouetten"):
// roles, depth, colours, the per-pixel rule, which pictures the GPU passes need, and that the
// click, box and right-click rules already reach a hidden unit. Spec: docs/rendering/objects.md 15.
// The last test checks the alpha cut against the real sprites' shadows (AN_DATA).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import {
  SilRole, SIL_CUT, SIL_OTHER, silhouetteRole, silhouetteColour, silhouetteDepth, silhouetteAt, planSilhouettes, silhouetteDraws,
  type SilDraw, type SilFragment,
} from '../src/client/silhouettes.ts';
import { RING_RGB, RING_NEUTRAL } from '../src/client/selection-rings.ts';
import {
  HIT_ALPHA, alphaMask, compositeHit, frontToBack, categoryOf, chooseSelection, targetUnderCursor, doubleClickUnit, Cat, type HitLayer,
} from '../src/client/picking.ts';
import { parseGdIndex, decodeGdFrames } from '../src/formats/gd.ts';
import { DATA } from './helpers/mission.ts';

test('roles: living units show silhouettes; buildings and nature hide them; animals, fish, dead units and effects do neither', {}, () => {
  assert.equal(silhouetteRole(0, 0, true), SilRole.Unit);
  assert.equal(silhouetteRole(0, 14, true), SilRole.Unit, 'ships');
  assert.equal(silhouetteRole(0, 0, false), SilRole.Other, 'a dying unit');
  assert.equal(silhouetteRole(1, 3, true), SilRole.Occluder, 'building or construction site');
  assert.equal(silhouetteRole(2, 8, true), SilRole.Occluder, 'tree');
  assert.equal(silhouetteRole(2, 9, true), SilRole.Occluder, 'bush, stone, crop');
  assert.equal(silhouetteRole(2, 7, true), SilRole.Other, 'animal');
  assert.equal(silhouetteRole(2, 15, true), SilRole.Other, 'Gold fish');
  assert.equal(SIL_OTHER.role, SilRole.Other);
});

test('colours are the selection rings\' nation colours; depth falls with the draw rank', {}, () => {
  for (let r = 0; r < 3; r++) assert.deepEqual(silhouetteColour(r), RING_RGB[r]);
  assert.deepEqual(silhouetteColour(-1), RING_NEUTRAL);
  const n = 50;
  for (let r = 0; r <= n; r++) {
    const d = silhouetteDepth(r, n);
    assert.ok(d > 0 && d < 1, `rank ${r}`);
    if (r) assert.ok(d < silhouetteDepth(r - 1, n), 'drawn later = nearer');
  }
  assert.equal(SIL_CUT, HIT_ALPHA, 'silhouette pixels are exactly the pixels that pick their unit');
});

test('per pixel: the frontmost picture decides; only an occluder in front shows the unit behind it', {}, () => {
  const f = (role: SilRole, rank: number, opaque = true): SilFragment => ({ role, rank, opaque });
  const U = SilRole.Unit, O = SilRole.Occluder, X = SilRole.Other;
  assert.equal(silhouetteAt([f(U, 1), f(O, 2)]), 0, 'unit behind a building');
  assert.equal(silhouetteAt([f(O, 2), f(U, 1)]), 1, 'order of the list does not matter, the rank does');
  assert.equal(silhouetteAt([f(O, 1), f(U, 2)]), -1, 'unit in front: drawn as it is');
  assert.equal(silhouetteAt([f(U, 1), f(U, 2)]), -1, 'a unit behind another unit: no ghosting in crowds');
  assert.equal(silhouetteAt([f(U, 1), f(O, 2), f(U, 3)]), -1, 'a unit in front of the building covers the pixel');
  assert.equal(silhouetteAt([f(U, 1), f(O, 2, false)]), -1, 'a building\'s shadow (alpha under the cut) hides nothing');
  assert.equal(silhouetteAt([f(U, 1, false), f(O, 2)]), -1, 'a unit\'s own shadow never becomes a silhouette');
  assert.equal(silhouetteAt([f(U, 1), f(U, 3), f(O, 5)]), 1, 'two hidden units: the frontmost one');
  assert.equal(silhouetteAt([f(U, 1), f(O, 2), f(X, 3)]), -1, 'an effect or animal in front of the building');
  assert.equal(silhouetteAt([f(U, 1), f(X, 2)]), -1, 'an animal or effect in front of a unit hides nothing');
  assert.equal(silhouetteAt([f(O, 2)]), -1);
  assert.equal(silhouetteAt([]), -1);
});

/** a picture w x h at (x, y) with a role and a draw rank among n */
const pic = (role: SilRole, rank: number, x: number, y: number, w: number, h: number, page = 0, n = 100): SilDraw =>
  ({ page, r: { u0: 0, v0: 0, u1: 1, v1: 1, w, h }, x, y, depth: silhouetteDepth(rank, n), role, rgb: [1, 0, 0] });

test('plan: only pictures that can change a pixel take part', {}, () => {
  const U = SilRole.Unit, O = SilRole.Occluder, X = SilRole.Other;
  const hall = pic(O, 10, 0, 0, 200, 200);
  assert.equal(planSilhouettes([pic(U, 5, 500, 500, 40, 60), hall]), null, 'a unit in the open: nothing runs');
  assert.equal(planSilhouettes([pic(U, 20, 50, 50, 40, 60), hall]), null, 'a unit in front of the building');
  assert.equal(planSilhouettes([pic(U, 5, 50, 50, 40, 60)]), null, 'no occluder');
  assert.equal(planSilhouettes([hall]), null, 'no unit');
  const behind = pic(U, 5, 50, 50, 40, 60), behind2 = pic(U, 8, 60, 60, 40, 60, 1);
  const front = pic(U, 20, 100, 120, 40, 60), open = pic(U, 21, 900, 900, 40, 60);
  const farTree = pic(O, 30, 600, 0, 80, 120), effect = pic(X, 25, 30, 30, 20, 20), effectBehind = pic(X, 2, 30, 30, 20, 20);
  const p = planSilhouettes([behind, hall, front, open, farTree, effect, effectBehind, behind2])!;
  assert.ok(p);
  assert.deepEqual(p.occluders, [hall], 'the far tree overlaps no unit');
  assert.deepEqual(p.hidden, [behind2, behind], 'hidden units front to back');
  assert.deepEqual(new Set(p.units), new Set([behind, behind2, front]), 'every unit touching the building, not the one in the open');
  assert.deepEqual(p.others, [effect], 'only pictures in front of the building');
  // rectangles across grid buckets and at negative coordinates
  const big = pic(O, 50, -700, -500, 900, 700), u = pic(U, 1, -650, -450, 30, 40);
  assert.deepEqual(planSilhouettes([u, big])?.hidden, [u]);
  // touching edges do not overlap
  assert.equal(planSilhouettes([pic(U, 1, 200, 0, 40, 60), hall]), null);
});

test('frame pictures: each group by its rank and role, the placement ghost in front of everything', {}, () => {
  const sprite = (x: number) => ({ page: 0, r: { u0: 0, v0: 0, u1: 1, v1: 1, w: 10, h: 10 }, x, y: 0 });
  const red = [1, 0, 0] as const;
  const groups = [[sprite(1)], [sprite(2), sprite(3)], [sprite(4)], [sprite(5)]];
  const info = [{ role: SilRole.Unit, rgb: red }, { role: SilRole.Occluder, rgb: red }, SIL_OTHER, { role: SilRole.None, rgb: red }];
  const out: SilDraw[] = [];
  silhouetteDraws(groups, info, [2, 0, 1, 3], [sprite(9)], out);
  assert.deepEqual(out.map(d => [d.x, d.role]), [[1, SilRole.Unit], [2, SilRole.Occluder], [3, SilRole.Occluder], [4, SilRole.Other], [9, SilRole.Other]]);
  assert.equal(out[0].depth, silhouetteDepth(2, 4));
  assert.equal(out[1].depth, out[2].depth, 'a building\'s garrison shares its depth');
  assert.ok(out[4].depth < Math.min(...out.slice(0, 4).map(d => d.depth)), 'ghost in front');
  assert.deepEqual(out[0].rgb, red);
});

test('picking already reaches a hidden unit: units outrank buildings and nature whatever stands in front (objects.md 8, 8.1)', {}, () => {
  const P = 0;
  // drawn list back to front: an own worker and a foreign soldier behind a foreign building, a tree in front of all
  const solid = (w: number, h: number) => alphaMask(new Uint8Array(w * h * 4).fill(255), w, h);
  type D = { id: number; kind: number; owner: number; oid: number; cls: number; alive: boolean; layers: HitLayer[]; X0: number; Y0: number };
  const drawn: D[] = [
    { id: 1, kind: 0, owner: 0, oid: 9, cls: 0, alive: true, layers: [{ mask: solid(10, 20), w: 10, h: 20, ox: -5, oy: -20 }], X0: 100, Y0: 100 },
    { id: 2, kind: 0, owner: 1, oid: (1 << 16) | 29, cls: 0, alive: true, layers: [{ mask: solid(10, 20), w: 10, h: 20, ox: -5, oy: -20 }], X0: 140, Y0: 100 },
    { id: 3, kind: 1, owner: 1, oid: (1 << 16) | 40, cls: 3, alive: true, layers: [{ mask: solid(100, 100), w: 100, h: 100, ox: -50, oy: -100 }], X0: 120, Y0: 150 },
    { id: 4, kind: 2, owner: -1, oid: (6 << 16) | 10, cls: 8, alive: true, layers: [{ mask: solid(30, 60), w: 30, h: 60, ox: -15, oy: -60 }], X0: 140, Y0: 120 },
  ];
  const hits = (x0: number, y0: number, x1: number, y1: number) => frontToBack(drawn, d => {
    const cat = categoryOf(d, d.cls, P);
    return cat !== -1 && compositeHit(d.layers, d.X0, d.Y0, 1, x0, y0, x1, y1) ? { id: d.id, cat } : null;
  });
  // a click on the building where the own worker's silhouette shows
  assert.deepEqual(chooseSelection(hits(98, 88, 102, 92), true), { cat: Cat.OwnUnit, ids: [1] });
  // a click on the tree and building where the foreign soldier's silhouette shows
  assert.deepEqual(chooseSelection(hits(138, 88, 142, 92), true), { cat: Cat.OtherUnit, ids: [2] });
  // a box over the building selects the hidden own unit
  assert.deepEqual(chooseSelection(hits(80, 60, 160, 140), false), { cat: Cat.OwnUnit, ids: [1] });
  // double click: the frontmost unit, whatever stands in front of it
  assert.equal(doubleClickUnit(hits(138, 88, 142, 92))?.id, 2);
  // right-click (and the cursor hint, which uses the same rule): attack the soldier behind the tree and building
  const info = (d: D) => ({ id: d.id, kind: d.kind, owner: d.owner, alive: d.alive, cls: d.cls });
  const at = (x: number, y: number, sel = new Set<number>()) =>
    targetUnderCursor(drawn, info, d => compositeHit(d.layers, d.X0, d.Y0, 1, x - 2, y - 2, x + 2, y + 2), P, sel);
  assert.equal(at(140, 90, new Set([1])), 2, 'foreign unit behind a tree and a building');
  assert.equal(at(100, 90, new Set([7])), 1, 'own unit behind a foreign building');
  assert.equal(at(100, 90, new Set([1])), 3, 'a selected unit is no target: the building in front');
  assert.equal(at(120, 60), 3, 'no unit there: the building');
});

const HAS_DATA = !!DATA && existsSync(`${DATA}/dv.gd`);

test('the cut lies above the sprites\' drop shadows (buildings, units, trees)', { skip: !HAS_DATA && 'AN_DATA not found' }, () => {
  const buf = readFileSync(`${DATA}/dv.gd`);
  const bytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.length);
  const idx = parseGdIndex(bytes, buf.length);
  const groups: [string, RegExp][] = [
    ['buildings', /^(PI|AZ|SA)\\BU\\[^\\]+\\(MS0|BU0)$/],
    ['units', /^(PI|AZ|SA)\\VE\\/],
    ['trees, bushes, stones', /^RS\\VE\\(BAUM|BUSCH|STEIN)/],
  ];
  for (const [name, re] of groups) {
    // shadows are black pixels with partial alpha (formats/gd.md "Pixel values")
    let shadow = 0, above = 0;
    for (const e of idx.entries.filter(x => re.test(x.name))) {
      const p = decodeGdFrames(e, bytes.subarray(e.dataOffset, e.dataOffset + e.dataLength), 0)[0];
      for (let i = 0; i < p.length; i += 4) {
        const a = p[i + 3];
        if (a === 0 || a === 255 || p[i] || p[i + 1] || p[i + 2]) continue;
        shadow++;
        if (a > SIL_CUT) above++;
      }
    }
    assert.ok(shadow > 1000, `${name}: shadows found`);
    assert.ok(above / shadow < 0.01, `${name}: ${above} of ${shadow} shadow pixels above the cut`);
  }
});
