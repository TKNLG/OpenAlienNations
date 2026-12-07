// Unit silhouettes: the Enhanced Edition comfort option "Silhouetten" (settings key
// `silhouettes`). Our addition, not in the original. The part of a unit that a building or a
// nature object (tree, bush, stone, crop) in front of it hides is drawn over that object as a
// see-through shape in the unit's nation colour. Pure rules (roles, depth, colour, which pictures
// take part, the per-pixel rule as a reference); the GPU passes are in silhouette-renderer.ts.
// Spec: docs/rendering/objects.md 15.

import { HIT_ALPHA } from './picking.ts';
import { occludable } from './fog-occlusion.ts';
import { ringColour } from './selection-rings.ts';
import type { AtlasRect } from './sprites.ts';

/**
 * What a drawn picture is for the silhouettes (also its stencil value on the GPU):
 * Occluder: hides units behind it (buildings, construction sites, trees, bushes, stones, crops,
 * rubble); Unit: shows a silhouette where an occluder hides it (living units, ships included);
 * Other: neither, but covers what is behind it like any picture (animals, fish, dying units,
 * effects, projectiles, the placement ghost), so no silhouette shows through it.
 */
export const SilRole = { None: 0, Occluder: 1, Unit: 2, Other: 3 } as const;
export type SilRole = (typeof SilRole)[keyof typeof SilRole];

/**
 * Alpha cut (0..255): a picture covers a pixel, and a unit shows its silhouette there, only where
 * its alpha is above this. The same value as the click test (objects.md 8), so the drop shadows
 * (alpha about 110 for buildings, 127 for units, up to 191 at tree crowns) and ship wakes neither
 * hide a unit nor become silhouettes, and every silhouette pixel is a pixel that picks its unit.
 */
export const SIL_CUT = HIT_ALPHA;
/** opacity of a silhouette */
export const SIL_ALPHA = 0.5;

const KIND_UNIT = 0;

/** the role of a world object's picture: kind (world `Kind`), record class (+0xC0), alive flag */
export function silhouetteRole(kind: number, cls: number | undefined, alive: boolean): SilRole {
  if (kind === KIND_UNIT) return alive ? SilRole.Unit : SilRole.Other;
  return occludable(kind, cls) ? SilRole.Occluder : SilRole.Other;
}

/** a silhouette's colour (0..1 RGB): the nation colour of the selection rings (objects.md 7.3) */
export function silhouetteColour(owner: number): readonly [number, number, number] { return ringColour(owner); }

/**
 * Depth (0..1, smaller = nearer) of a picture of draw rank `rank` (0 = drawn first, at the back)
 * among `count` ranked objects; rank `count` is in front of every object (the placement ghost).
 */
export function silhouetteDepth(rank: number, count: number): number { return 1 - (rank + 1) / (count + 2); }

/** one picture for the silhouette passes: atlas page and rectangle as SpriteDraw, depth, role, colour */
export interface SilDraw {
  page: number; r: AtlasRect; x: number; y: number;
  depth: number; role: SilRole; rgb: readonly [number, number, number];
}

/** what the passes draw: the depth pass per role, and the units that may show a silhouette, front to back */
export interface SilPlan { occluders: SilDraw[]; units: SilDraw[]; others: SilDraw[]; hidden: SilDraw[]; }

/** bucket size (zoom-1 px) of the screen grid that finds overlapping pictures */
const GRID = 128;
const overlap = (a: SilDraw, b: SilDraw) => a.x < b.x + b.r.w && b.x < a.x + a.r.w && a.y < b.y + b.r.h && b.y < a.y + a.r.h;

/**
 * The pictures each pass needs, by their rectangles: an occluder is needed only if it overlaps a
 * unit behind it, which may then show a silhouette ("hidden"); the depth pass also needs every unit
 * that overlaps a needed occluder (one in front of it covers the silhouettes behind) and every other
 * picture in front of a needed occluder it overlaps. Everything else cannot change a pixel and is
 * left out, so a unit in the open costs nothing. Null when no unit is behind an occluder.
 */
export function planSilhouettes(list: readonly SilDraw[]): SilPlan | null {
  const occ: SilDraw[] = [], units: SilDraw[] = [], others: SilDraw[] = [];
  for (const d of list) {
    if (d.role === SilRole.Occluder) occ.push(d);
    else if (d.role === SilRole.Unit) units.push(d);
    else if (d.role === SilRole.Other) others.push(d);
  }
  if (!occ.length || !units.length) return null;
  const grid = new Map<number, number[]>();
  const each = (d: SilDraw, f: (bucket: number[]) => void) => {
    const x0 = Math.floor(d.x / GRID), x1 = Math.floor((d.x + d.r.w) / GRID);
    const y0 = Math.floor(d.y / GRID), y1 = Math.floor((d.y + d.r.h) / GRID);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const b = grid.get((x + 0x8000) * 0x10000 + y + 0x8000); if (b) f(b); }
  };
  occ.forEach((o, i) => {
    const x0 = Math.floor(o.x / GRID), x1 = Math.floor((o.x + o.r.w) / GRID);
    const y0 = Math.floor(o.y / GRID), y1 = Math.floor((o.y + o.r.h) / GRID);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const k = (x + 0x8000) * 0x10000 + y + 0x8000, b = grid.get(k);
      if (b) b.push(i); else grid.set(k, [i]);
    }
  });
  const needed = new Uint8Array(occ.length);
  const seen = new Int32Array(occ.length).fill(-1);
  let stamp = 0;
  // 1. occluders in front of a unit they overlap: needed; such a unit may show a silhouette
  const hidden: SilDraw[] = [];
  for (const u of units) {
    const k = stamp++;
    let behind = false;
    each(u, b => { for (const i of b) if (seen[i] !== k) { seen[i] = k; if (occ[i].depth < u.depth && overlap(occ[i], u)) { needed[i] = 1; behind = true; } } });
    if (behind) hidden.push(u);
  }
  if (!hidden.length) return null;
  // 2. what covers a needed occluder's pixels: units on either side of it, other pictures in front
  const touches = (d: SilDraw, inFront: boolean) => {
    const k = stamp++;
    let hit = false;
    each(d, b => {
      if (hit) return;
      for (const i of b) if (seen[i] !== k) { seen[i] = k; if (needed[i] && (!inFront || occ[i].depth > d.depth) && overlap(occ[i], d)) { hit = true; return; } }
    });
    return hit;
  };
  const byPage = (a: SilDraw, b: SilDraw) => a.page - b.page;
  const plan: SilPlan = {
    occluders: occ.filter((_, i) => needed[i]).sort(byPage),
    units: units.filter(u => touches(u, false)).sort(byPage),
    others: others.filter(o => touches(o, true)).sort(byPage),
    hidden: hidden.sort((a, b) => a.depth - b.depth),   // front to back: the frontmost hidden unit wins a pixel
  };
  return plan;
}

/** one picture over a pixel: its role, its draw rank (larger = drawn later, in front) and whether its alpha there is above SIL_CUT */
export interface SilFragment { role: SilRole; rank: number; opaque: boolean; }

/**
 * The rule per pixel (reference for the GPU passes): the frontmost picture that covers the pixel
 * decides. If it is an occluder, the frontmost unit covering the pixel behind it shows its
 * silhouette there (its index is returned); if it is a unit or anything else, or nothing covers
 * the pixel, no silhouette shows (-1). So a unit behind another unit, an animal or an effect
 * shows none, and a unit's visible pixels never change.
 */
export function silhouetteAt(frags: readonly SilFragment[]): number {
  let top = -1;
  for (let i = 0; i < frags.length; i++) {
    const f = frags[i];
    if (f.opaque && f.role !== SilRole.None && (top < 0 || f.rank > frags[top].rank)) top = i;
  }
  if (top < 0 || frags[top].role !== SilRole.Occluder) return -1;
  let unit = -1;
  for (let i = 0; i < frags.length; i++) {
    const f = frags[i];
    if (f.opaque && f.role === SilRole.Unit && (unit < 0 || f.rank > frags[unit].rank)) unit = i;
  }
  return unit;
}

/** a drawn object's role and colour for the silhouettes */
export interface SilInfo { role: SilRole; rgb: readonly [number, number, number]; }
/** effects, projectiles, the placement ghost */
export const SIL_OTHER: SilInfo = { role: SilRole.Other, rgb: [0, 0, 0] };

/** the part of a SpriteDraw the passes use */
export interface SilSprite { page: number; r: AtlasRect; x: number; y: number; }

/**
 * The frame's pictures for the silhouette passes, appended to `out`: the sprites of each object
 * group (`info[i]` its role and colour, `rankOf[i]` its draw rank among the groups) and the
 * pictures drawn in front of everything (the placement ghost), which count as Other.
 */
export function silhouetteDraws(groups: readonly (readonly SilSprite[])[], info: readonly SilInfo[], rankOf: ArrayLike<number>,
  front: readonly SilSprite[], out: SilDraw[]): void {
  const n = groups.length;
  for (let i = 0; i < n; i++) {
    const s = info[i];
    if (!s || s.role === SilRole.None) continue;
    const depth = silhouetteDepth(rankOf[i], n);
    for (const d of groups[i]) out.push({ page: d.page, r: d.r, x: d.x, y: d.y, depth, role: s.role, rgb: s.rgb });
  }
  const depth = silhouetteDepth(n, n);
  for (const d of front) out.push({ page: d.page, r: d.r, x: d.x, y: d.y, depth, role: SilRole.Other, rgb: SIL_OTHER.rgb });
}
