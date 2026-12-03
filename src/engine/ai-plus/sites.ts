// Site finder of the Enhanced computer player (docs/game/enhanced-edition.md 2.6): instead of the
// original's padded rectangles around one anchor (ai-diplomacy-trade.md 1.5), every cell of the
// town's territory is a candidate anchor that passes the player's own placement test for the
// building (units-and-jobs.md 6.1: the real footprint grown by one cell free, the slope ring, the
// mine and farm height rules, the four territory corner blocks of economy.md 11.7) plus the
// original computer player's spacing (ai-diplomacy-trade.md 1.5 steps 3 and 6): one free cell on
// the footprint's maximum side (the player's rule already keeps it) and 1..3 free cells (one
// rand() per axis per placement) on its minimum side, so some neighbours stand close and others
// apart, as in the original's towns; no unit on the footprint (a territory without such a site is
// searched once more with the player's rule alone). Until December 2026 a fixed ring of two free
// cells on every side spread the towns out evenly. The nearest candidate to a reference point wins (the
// town centre, or the goal of a warehouse or outpost), ties in cell order; a non-mine building
// avoids mountains while level ground is left. Mines need no territory: the nearest usable
// mountain within 40 cells of the town centre (in the add-on on the town's island); nor do the
// add-on harbour and shipyard: the nearest shore site on the town's island within 64 cells.

import type { Ai } from '../ai.ts';
import type { Town } from '../economy.ts';
import type { Entity } from '../world.ts';
import type { ObjectRule } from '../../formats/odb.ts';
import { B, ring } from '../ai-defs.ts';
import { HARBOUR, SHIPYARD } from '../naval.ts';
import { discOffsets } from '../territory.ts';

/** mines are searched up to this many rings around the town centre */
export const MINE_RINGS = 40;
/** add-on harbours and shipyards (no territory flag either): up to this many rings */
const SHORE_RINGS = 64;
/** score added to a candidate on a mountain (non-mine, non-outpost): used only when nothing level is left */
const MOUNTAIN_PENALTY = 100000;

/** the record of a building type of the town's race */
export function ruleOf(ai: Ai, t: Town, type: number): ObjectRule | undefined {
  return ai.w.rules.get(((t.race << 16) | type) >>> 0);
}

/**
 * The cells of every block the town owns (economy.md 11.1), found through its territory discs, as
 * cell indices (y << bits | x), each once, in disc order then disc row order.
 */
export function territoryCells(ai: Ai, t: Town): number[] {
  const w = ai.w, ter = w.territory, rec = ter.record(t.id);
  if (!rec) return [];
  const seen = new Uint8Array(ter.half * ter.half);
  const out: number[] = [];
  const m = w.size - 1;
  for (const [bx, by, r] of rec.circles) {
    for (const [dx, dy] of discOffsets(r)) {
      const b = ter.block(bx + dx, by + dy);
      if (seen[b] || ter.owner[b] !== t.id) continue;
      seen[b] = 1;
      const cx = (b % ter.half) * 2, cy = Math.floor(b / ter.half) * 2;
      for (const [ox, oy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) out.push((((cy + oy) & m) << w.bits) | ((cx + ox) & m));
    }
  }
  return out;
}

/**
 * The enhanced site test at anchor (x, y), the footprint's maximum corner: the player's placement
 * test (`Logistics.canPlace`; for the mine, harbour and shipyard, which have no territory flag,
 * `canPlaceSite`), no unit on the footprint grown by one, and with `margin` no building cell in the
 * padded rectangle: `margin` = [mx, my] free cells on the footprint's minimum side in x and y (the
 * maximum side keeps the player's one cell); `true` = [2, 2] (the room count and the mine and shore
 * searches), `false` = the player's rule alone.
 */
export function siteOk(ai: Ai, t: Town, r: ObjectRule, x: number, y: number, margin: boolean | [number, number] = true): boolean {
  const w = ai.w, lg = w.logistics, m = w.size - 1;
  const exempt = r.type === B.Mine || (w.addon && (r.type === HARBOUR || r.type === SHIPYARD));
  if (exempt ? !lg.canPlaceSite(t, r, x, y) : !lg.canPlace(t, r, x, y)) return false;
  const sx = Math.max(1, r.sizeX), sy = Math.max(1, r.sizeY);
  const x0 = x - sx + 1, y0 = y - sy + 1;
  for (let dy = -1; dy <= sy; dy++) for (let dx = -1; dx <= sx; dx++) if (!w.motion.free(x0 + dx, y0 + dy)) {
    // nature and water were tested by the placement rule already; a unit on the cell refuses
    if (!w.occupied(x0 + dx, y0 + dy)) return false;
  }
  if (!margin) return true;
  const [mx, my] = margin === true ? [2, 2] : margin;
  for (let dy = -my; dy <= sy; dy++) for (let dx = -mx; dx <= sx; dx++) {
    if (dy >= 0 && dy < sy && dx >= 0 && dx < sx) continue;
    if (w.buildingCells[(((y0 + dy) & m) << w.bits) | ((x0 + dx) & m)]) return false;
  }
  return true;
}

/**
 * A cheap first look at a shore anchor (before the add-on's full test, `Logistics.canPlaceShore`,
 * which also looks at every unit): the footprint grown by one holds no building and no nature
 * object, between 1 and size_y + 3 land cells (addon.md 3.1), and one of them on the town's island.
 */
function shoreLikely(ai: Ai, r: ObjectRule, x: number, y: number, island: number): boolean {
  const w = ai.w, n = w.size - 1;
  const sx = Math.max(1, r.sizeX), sy = Math.max(1, r.sizeY);
  let land = 0, home = false;
  for (let dy = -sy; dy <= 1; dy++) for (let dx = -sx; dx <= 1; dx++) {
    const cx = (x + dx) & n, cy = (y + dy) & n, i = (cy << w.bits) | cx;
    if (w.buildingCells[i] || w.natureAt[i]) return false;
    if (w.terrain.cls[i] !== 11) { land++; if (w.islandAt(cx, cy) === island) home = true; }
  }
  return home && land >= 1 && land <= sy + 3;
}

/**
 * The building room a town has left (2.6 "Room for outposts"): how many houses could still be
 * placed in its territory, each with the free margin of the site finder and none on another's
 * ground. Counted greedily over the territory cells of even x and y (in territory order: a site
 * that passes `siteOk` and whose footprint grown by two touches no site counted before), stopping
 * at `cap`. Read-only.
 */
export function houseRoom(ai: Ai, t: Town, cap: number): number {
  const w = ai.w, r = ruleOf(ai, t, B.House);
  if (!r || cap <= 0) return 0;
  const m = w.size - 1;
  const sx = Math.max(1, r.sizeX), sy = Math.max(1, r.sizeY);
  const claimed = new Set<number>();
  let n = 0;
  for (const c of territoryCells(ai, t)) {
    const x = c & m, y = c >> w.bits;
    if ((x | y) & 1 || w.occupied(x, y)) continue;
    const x0 = x - sx + 1, y0 = y - sy + 1;
    let clash = false;
    for (let dy = -2; dy <= sy + 1 && !clash; dy++) for (let dx = -2; dx <= sx + 1; dx++) {
      if (claimed.has((((y0 + dy) & m) << w.bits) | ((x0 + dx) & m))) { clash = true; break; }
    }
    if (clash || !siteOk(ai, t, r, x, y)) continue;
    for (let dy = 0; dy < sy; dy++) for (let dx = 0; dx < sx; dx++) claimed.add((((y0 + dy) & m) << w.bits) | ((x0 + dx) & m));
    if (++n >= cap) break;
  }
  return n;
}

/**
 * Would tearing down building b give a site for a building of rule r (2.6 "Making room")? The
 * site finder's test (with the free margin, then the player's rule alone) on every anchor whose
 * footprint, grown by three, touches b's footprint, with b's cells counted as free. b's cells are
 * cleared for the test and restored exactly afterwards, so nothing of the world changes. Returns
 * the first such anchor (rows outer, x inner), or null.
 */
export function siteWithout(ai: Ai, t: Town, r: ObjectRule, b: Entity): [number, number] | null {
  const w = ai.w, m = w.size - 1;
  const br = w.rules.get(b.oid);
  if (!br) return null;
  const [bx, by] = ai.cell(b);
  const bsx = br.sizeX || 2, bsy = br.sizeY || 2;
  const cells: number[] = [];
  for (let dy = 0; dy < bsy; dy++) for (let dx = 0; dx < bsx; dx++) cells.push((((by - dy) & m) << w.bits) | ((bx - dx) & m));
  const saved = cells.map(i => [w.blocked[i], w.buildingCells[i]]);
  for (const i of cells) { w.blocked[i] = 0; w.buildingCells[i] = 0; }
  try {
    const sx = Math.max(1, r.sizeX), sy = Math.max(1, r.sizeY);
    for (const margin of [true, false]) {
      for (let y = by - bsy + 1 - 3; y <= by + sy - 1 + 3; y++) for (let x = bx - bsx + 1 - 3; x <= bx + sx - 1 + 3; x++) {
        if (siteOk(ai, t, r, x & m, y & m, margin)) return [x & m, y & m];
      }
    }
    return null;
  } finally {
    cells.forEach((i, k) => { w.blocked[i] = saved[k][0]; w.buildingCells[i] = saved[k][1]; });
  }
}

/**
 * A site for a building of `type` in town t, or null. `goal`: the reference point instead of the
 * town centre (warehouses near their resource, outposts toward their goal).
 */
export function findSite(ai: Ai, t: Town, type: number, goal: [number, number] | null): [number, number] | null {
  const w = ai.w, r = ruleOf(ai, t, type);
  if (!r) return null;
  const m = w.size - 1;
  if (w.addon && (type === HARBOUR || type === SHIPYARD)) {
    // the nearest shore site around the town centre, in ring order, on the town's island
    const island = w.islandAt(t.x, t.y);
    for (let k = 0; k <= SHORE_RINGS; k++) for (const [px, py] of ring(t.x, t.y, k)) {
      const x = px & m, y = py & m;
      if (shoreLikely(ai, r, x, y, island) && siteOk(ai, t, r, x, y)) return [x, y];
    }
    return null;
  }
  if (type === B.Mine) {
    // the nearest usable mountain around the town centre, in ring order; in the add-on on the
    // town's island (a mine across the water could never be reached)
    const island = w.addon ? w.islandAt(t.x, t.y) : -1;
    for (let k = 0; k <= MINE_RINGS; k++) for (const [px, py] of ring(t.x, t.y, k)) {
      const x = px & m, y = py & m;
      if (w.heightAt(x, y) <= w.mountain || w.occupied(x, y)) continue;
      if (island >= 0 && w.islandAt(x, y) !== island) continue;
      if (siteOk(ai, t, r, x, y)) return [x, y];
    }
    return null;
  }
  const cells = territoryCells(ai, t);
  if (!cells.length) return null;
  const [rx, ry] = goal ?? [t.x, t.y];
  const level = !(type === B.SmallOutpost || type === B.LargeOutpost);
  const score = new Float64Array(cells.length);
  const order: number[] = [];
  for (let i = 0; i < cells.length; i++) {
    const c = cells[i], x = c & m, y = c >> w.bits;
    if (w.occupied(x, y)) continue;
    let s = ai.dist(x, y, rx, ry);
    if (level && w.heightAt(x, y) > w.mountain) s += MOUNTAIN_PENALTY;
    score[i] = s;
    order.push(i);
  }
  order.sort((a, b) => score[a] - score[b] || cells[a] - cells[b]);
  // the original's padding: 1..3 free cells on the minimum side, drawn per placement (x first,
  // then y, as the original draws its two pad sizes); a full territory then takes the player's
  // rule alone
  const pad: [number, number] = [1 + (ai.rand() % 3), 1 + (ai.rand() % 3)];
  for (const margin of [pad, false] as const) {
    for (const i of order) {
      const c = cells[i];
      if (siteOk(ai, t, r, c & m, c >> w.bits, margin)) return [c & m, c >> w.bits];
    }
  }
  return null;
}
