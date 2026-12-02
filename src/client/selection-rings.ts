// Selection rings: the Enhanced Edition comfort option "Auswahlringe" (settings key
// `selectionRings`). Our addition, not in the original (which tints a selected object blue,
// objects.md 7.1). Pure geometry and colours, no WebGL; drawn by ring-renderer.ts.
// Spec: docs/rendering/objects.md 7.3.

import { CELL_W, CELL_H } from './camera.ts';

/** what a ring is drawn for (picks the radius, 7.3) */
export interface RingSubject {
  /** world kind: 0 unit, 1 building, 2 nature */
  kind: number;
  /** record type (oid & 0xffff) */
  type: number;
  /** record behaviour class (+0xC0), 0 when unknown */
  cls: number;
  /** footprint in cells (buildings; anything else counts as 1 x 1) */
  sizeX: number;
  sizeY: number;
  /** owner race 0..2 (Amazons, Pimmons, Sajiki), -1 = nature */
  owner: number;
}

/** an ellipse on the screen in zoom-1 px: centre relative to the object's sprite anchor point, semi-axes */
export interface RingShape { dx: number; dy: number; rx: number; ry: number }

const SHIP_CLASS = 14, ANIMAL_CLASS = 7, TREE_CLASS = 8;
const MOUNTS = [34, 35];

/** the ring of a building passes this much outside the corners of its footprint */
export const BUILDING_MARGIN = 1.12;

/**
 * Ring radius in cells: a circle on the ground, so that the drawn ellipse has the projection's
 * 64 : 44 proportions (7.3 table).
 */
export function ringRadius(s: RingSubject): number {
  if (s.kind === 1) {
    const sx = Math.max(1, s.sizeX || 2), sy = Math.max(1, s.sizeY || 2);
    return (Math.hypot(sx, sy) / 2) * BUILDING_MARGIN;
  }
  if (s.kind === 0) {
    if (s.cls === SHIP_CLASS) return s.type === 64 || s.type === 65 ? 1.15 : 1.3;
    return MOUNTS.includes(s.type) ? 0.6 : 0.45;
  }
  if (s.cls === ANIMAL_CLASS) return 0.4;
  // the add-on palms (types 46..49) stand on wide root stocks that reach the anchor point
  if (s.cls === TREE_CLASS) return s.type >= 46 && s.type <= 49 ? 0.75 : 0.5;
  return 0.65;   // bushes, stones, crops, rubble, meat: they fill most of their cell
}

/**
 * Screen offset (zoom-1 px, same height) from an object's sprite anchor point to the centre of
 * its footprint as drawn. The anchor point is the projection of the simulation cell's centre
 * (x + 0.5, y + 0.5), but cell (x, y) is drawn centred on grid vertex (x, y) (its tile and height
 * belong to that vertex), so every picture stands on the footprint diamond whose front (bottom)
 * corner is the anchor point: x + 0.5 - sizeX .. x + 0.5 by y + 0.5 - sizeY .. y + 0.5. Its centre
 * is the anchor point moved by (-sizeX / 2, -sizeY / 2) cells; for a 1 x 1 object that is the
 * vertex (x, y), 22 px higher.
 */
export function groundOffset(sizeX: number, sizeY: number): [number, number] {
  return [(sizeX - sizeY) * (CELL_W / 4), -(sizeX + sizeY) * (CELL_H / 4)];
}

/** the ring of an object, relative to its sprite anchor point (zoom-1 px) */
export function ringShape(s: RingSubject): RingShape {
  const [sx, sy] = s.kind === 1 ? [Math.max(1, s.sizeX || 2), Math.max(1, s.sizeY || 2)] : [1, 1];
  const [dx, dy] = groundOffset(sx, sy);
  const r = ringRadius(s);
  // a ground circle of radius r: (y - x) * 32 and (x + y) * 22 give semi-axes r * 32 * sqrt 2, r * 22 * sqrt 2
  return { dx, dy, rx: r * (CELL_W / 2) * Math.SQRT2, ry: r * (CELL_H / 2) * Math.SQRT2 };
}

/** ring colour per nation (0..1 RGB): Amazons red, Pimmons blue, Sajiki gold */
export const RING_RGB: readonly (readonly [number, number, number])[] = [
  [1.0, 0.24, 0.2],     // Amazons
  [0.25, 0.68, 1.0],    // Pimmons
  [1.0, 0.8, 0.16],     // Sajiki
];
/** objects without a nation (animals, trees, stones, ...) */
export const RING_NEUTRAL: readonly [number, number, number] = [0.93, 0.92, 0.86];

export function ringColour(owner: number): readonly [number, number, number] {
  return RING_RGB[owner] ?? RING_NEUTRAL;
}

/** stroke widths in device px at a zoom: the coloured line and the dark rim on each side of it */
export function ringStroke(zoom: number, dpr = 1): { core: number; rim: number } {
  return { core: Math.min(2.6, Math.max(1.3, 1 + 0.6 * zoom)) * dpr, rim: 1 * dpr };
}
