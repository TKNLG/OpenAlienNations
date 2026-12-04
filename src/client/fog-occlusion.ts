// Enhanced Edition rule D3: a static object whose footprint centre lies, on the screen, under nearer
// ground that the fog of war draws black is not drawn. Spec: docs/game/enhanced-edition.md D3 and
// docs/game/fog-of-war.md 5.2. Display only: it decides which objects go into the frame's drawn
// list, nothing in the simulation reads it.
//
// The original draws the whole ground first and every object over it (terrain-drawing.md "Draw
// order", objects.md 12), so an object behind a raised, unexplored hill shows on top of the black
// hill. Classic keeps that. The test here uses the terrain renderer's own geometry
// (terrain-renderer.ts, terrain-quads.ts): vertex (x, y) at height h is drawn at
// ((y - x) * 32, (x + y) * 22 - h), each quad (x, y) has the corners top (x, y), left (x + 1, y),
// right (x, y + 1) and bottom (x + 1, y + 1), and is drawn as the triangles (left, top, right) and
// then (left, right, bottom); later rows (larger x + y) are drawn over earlier ones. Its fog factor
// per vertex is the shader's: 1 in sight, 1/2 explored, 0 unexplored, interpolated across each
// triangle.

import { CELL_W, CELL_H } from './camera.ts';

const HALF_W = CELL_W / 2, HALF_H = CELL_H / 2;

/** the drawn ground: heights per grid vertex on the wrapping map (a `Terrain`) */
export interface FogGround { size: number; sizeBits: number; height: ArrayLike<number> }

/**
 * Below this interpolated fog factor the ground counts as drawn black. Inside an unexplored area
 * the factor is 0. On the one-quad ramp at a fog edge it is below 1/8 only in the part next to the
 * unexplored side, where the ground keeps less than 1/8 of its light: the light is at most 239, so
 * the grey level there is below 30 of 256, under 12 % of the tile's colour.
 */
export const FOG_BLACK = 1 / 8;

/** the terrain shader's fog factor of a vertex from the fog shade (Vision.shade: 255 in sight, 128 explored, 0 unexplored) */
export function fogFactor(shade: number): number {
  return shade > 191 ? 1 : shade > 64 ? 0.5 : 0;
}

/** the largest vertex height of the map: no quad can reach higher on the screen. Foundations
 *  level the ground to an average (units-and-jobs.md 6.6), so the value at load stays an upper bound */
export function groundTop(g: FogGround): number {
  let top = 0;
  const n = g.size * g.size;
  for (let i = 0; i < n; i++) if (g.height[i] > top) top = g.height[i];
  return top;
}

/**
 * True when the ground point (x, y) (cells, fractional) at height h, i.e. an object's footprint centre
 * as the client draws it, lies on the screen under a terrain quad of a nearer row (a larger x + y
 * than the point's cell) and that quad's fog factor at the point is below FOG_BLACK. Only the quad
 * drawn last over the point counts: a lit quad in front of a black one shows. Quads of the point's
 * own row and farther rows are never in front of it, and rows that even the highest ground (`top`)
 * cannot lift up to the point are not tested.
 */
export function underBlackGround(g: FogGround, top: number, shade: ArrayLike<number>, x: number, y: number, h: number): boolean {
  const mask = g.size - 1, bits = g.sizeBits;
  const bx = Math.floor(x), by = Math.floor(y);
  // everything relative to vertex (bx, by): the point on the screen, its column
  const fx = x - bx, fy = y - by;
  const px = (fy - fx) * HALF_W, py = (fx + fy) * HALF_H - h;
  const col = fy - fx;
  const vx = [0, 0, 0, 0], vy = [0, 0, 0, 0], vf = [0, 0, 0, 0];
  const last = Math.floor(fx + fy + (top - h) / HALF_H);
  // a quad (bx + i, by + j) lies in relative row k = i + j and column d = j - i; it spans the
  // screen columns d - 1 .. d + 1. Rows from the nearest down, so the first quad found over the
  // point is the one drawn last; in a row the larger d is drawn later (terrain-renderer.ts order)
  for (let k = last; k >= 1; k--) {
    for (let d = Math.floor(col + 1); d >= Math.ceil(col - 1); d--) {
      if (((k - d) & 1) !== 0) continue;
      const i = (k - d) / 2, j = (k + d) / 2;
      // corners in emit order: left (i + 1, j), top (i, j), right (i, j + 1), bottom (i + 1, j + 1)
      let minY = Infinity, maxY = -Infinity;
      for (let c = 0; c < 4; c++) {
        const ci = i + (c === 0 || c === 3 ? 1 : 0), cj = j + (c >= 2 ? 1 : 0);
        const v = (((by + cj) & mask) << bits) | ((bx + ci) & mask);
        vx[c] = (cj - ci) * HALF_W;
        vy[c] = (ci + cj) * HALF_H - g.height[v];
        vf[c] = fogFactor(shade[v]);
        if (vy[c] < minY) minY = vy[c];
        if (vy[c] > maxY) maxY = vy[c];
      }
      if (py < minY || py > maxY) continue;
      // (left, right, bottom) is drawn after (left, top, right)
      let f = fogAt(px, py, vx, vy, vf, 0, 2, 3);
      if (f < 0) f = fogAt(px, py, vx, vy, vf, 0, 1, 2);
      if (f >= 0) return f < FOG_BLACK;
    }
  }
  return false;
}

/** the interpolated fog factor at (px, py) if the triangle a, b, c covers it (edges included), else -1 */
function fogAt(px: number, py: number, vx: number[], vy: number[], vf: number[], a: number, b: number, c: number): number {
  const area = (vx[b] - vx[a]) * (vy[c] - vy[a]) - (vy[b] - vy[a]) * (vx[c] - vx[a]);
  if (area === 0) return -1;
  const wa = ((vx[b] - px) * (vy[c] - py) - (vy[b] - py) * (vx[c] - px)) / area;
  const wb = ((vx[c] - px) * (vy[a] - py) - (vy[c] - py) * (vx[a] - px)) / area;
  const wc = ((vx[a] - px) * (vy[b] - py) - (vy[a] - py) * (vx[b] - px)) / area;
  const eps = -1e-9;
  if (wa < eps || wb < eps || wc < eps) return -1;
  return wa * vf[a] + wb * vf[b] + wc * vf[c];
}

/** kinds (world `Kind`) and record behaviour classes the rule may hide */
const KIND_BUILDING = 1, KIND_NATURE = 2, CLS_ANIMAL = 7, CLS_FISH = 15;

/**
 * An object the rule may hide: a building or construction site (kind 1), or a nature object
 * (kind 2) other than an animal (class 7) or a Gold fish shoal (class 15): trees, bushes, stones,
 * crops, rubble. Never a unit or a ship (kind 0). These are the static objects of fog-of-war.md
 * 5.2 without the fish, which `Vision.isStatic` counts as static.
 */
export function occludable(kind: number, cls: number | undefined): boolean {
  return kind === KIND_BUILDING || (kind === KIND_NATURE && cls !== CLS_ANIMAL && cls !== CLS_FISH);
}

/** what the rule needs to know about the frame: edition, the local player's fog (null = none) and the ground */
export interface FogOcclusionView {
  edition: string | undefined;
  fog: { off: boolean; shade: ArrayLike<number> } | null;
  ground: FogGround;
  /** groundTop(ground) */
  top: number;
}

/**
 * The rule D3 for one object: only in the Enhanced Edition, only while fog is drawn (not with the
 * MAGICEYE cheat), only for `occludable` objects (`staticObject`). Units, animals, fish and ships
 * are never hidden by it. (x, y, h): the centre of the object's drawn footprint at the height it
 * is drawn at (main.ts behindFog).
 */
export function hiddenBehindFog(v: FogOcclusionView, staticObject: boolean, x: number, y: number, h: number): boolean {
  if (v.edition !== 'enhanced' || !v.fog || v.fog.off || !staticObject) return false;
  return underBlackGround(v.ground, v.top, v.fog.shade, x, y, h);
}
