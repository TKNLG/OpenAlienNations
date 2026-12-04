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
// Watchtowers stand at the border, spread out, facing what the nation does not see yet (2.6
// "Watchtowers", `towerSite`).

import type { Ai } from '../ai.ts';
import type { Town } from '../economy.ts';
import type { Entity } from '../world.ts';
import type { ObjectRule } from '../../formats/odb.ts';
import { B, ring, KIND_BUILDING } from '../ai-defs.ts';
import { HARBOUR, SHIPYARD } from '../naval.ts';
import { discOffsets } from '../territory.ts';
import { CLASS_WATER } from '../../world/terrain.ts';

/** mines are searched up to this many rings around the town centre */
export const MINE_RINGS = 40;
/** add-on harbours and shipyards (no territory flag either): up to this many rings */
const SHORE_RINGS = 64;
/** score added to a candidate on a mountain (non-mine, non-outpost): used only when nothing level is left */
const MOUNTAIN_PENALTY = 100000;
/** watchtowers (2.6): the 16 directions of 2.7 (integers at radius 30, east first, turning toward +y) */
const TOWER_DIRS: readonly (readonly [number, number])[] = [[30, 0], [28, 11], [21, 21], [11, 28], [0, 30], [-11, 28], [-21, 21], [-28, 11],
  [-30, 0], [-28, -11], [-21, -21], [-11, -28], [0, -30], [11, -28], [21, -21], [28, -11]];
/** watchtowers: border points up to this many steps out; rings up to this half-size around a border point; the value grid's step and reach */
const TOWER_STEPS = 90, TOWER_RINGS = 10, TOWER_GRID = 4, TOWER_GRID_REACH = 28;
/** the building types the watchtower rule looks at (town hall, outposts, watchtower) */
const SIGHT_TYPES: readonly number[] = [B.TownHall, B.SmallOutpost, B.LargeOutpost, B.Watchtower];
/** a tower keeps this many cells beyond the radius of another nation's outpost (whose garrison shoots within it) */
const FOE_MARGIN = 2;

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
  if (type === B.Watchtower) {
    // at the border, spread out (2.6 "Watchtowers"); the padding draws as below
    const pad: [number, number] = [1 + (ai.rand() % 3), 1 + (ai.rand() % 3)];
    return towerSite(ai, t, pad);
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

/**
 * A building the watchtower rule looks at (2.6 "Watchtowers"): cell, record radius, building type,
 * 1 for the nation's own (a sight source) else 0, and how far a tower keeps away from it (own
 * watchtower R, own town hall or outpost R / 2, another nation's outpost its radius + 2, else 0).
 */
type Sight = [number, number, number, number, number, number];

/** every town hall, outpost and watchtower (construction sites included), with its record's radius, for a tower of `race` with sight radius R; under the vision switch another nation's only once seen (2.13 round 4) */
function towerSources(ai: Ai, race: number, R: number): Sight[] {
  const w = ai.w, out: Sight[] = [], known = ai.plus.sight;
  for (const e of w.entities) {
    if (e.kind !== KIND_BUILDING || !e.alive) continue;
    const ty = e.oid & 0xffff;
    if (!SIGHT_TYPES.includes(ty)) continue;
    const [x, y] = ai.cell(e);
    const radius = w.rules.get(e.oid)?.radius ?? 0, own = (e.oid >>> 16) === race;
    if (!own && known && !known.seenBuilding(race, e) && !known.sees(race, e)) continue;
    const keep = own ? (ty === B.Watchtower ? R : Math.trunc(R / 2)) : ty === B.SmallOutpost || ty === B.LargeOutpost ? radius + FOE_MARGIN : 0;
    out.push([x, y, radius, ty, own ? 1 : 0, keep]);
  }
  return out;
}

/**
 * A watchtower site for town t (2.6 "Watchtowers"), or null. R = the tower's record radius. For
 * each of the 16 directions the border point is the first cell, stepping out from the town centre,
 * that the town does not own; a direction is left out when there is none within 90 steps, when
 * that cell is another town's of the nation (an inner border), or when it is closer than R to an
 * own watchtower. Its value: the points of a 4-cell grid closer than R to the border point that are
 * not water and outside the radius of every sight source of the nation, 2 for a point another
 * nation's town owns, else 1; value 0 is left out. By value (ties in table order), the rings of
 * half-size 0..10 around the border point give the first cell of the town that passes the site
 * test and lies at least R from every own watchtower, R / 2 from every own outpost and town hall,
 * and its radius + 2 from every outpost of another nation (sites included). `pad`: the site finder's padding for a first walk, then the player's rule
 * alone. null: the planner's check whether a site exists (the player's rule alone, nothing drawn
 * here); it stops at the first site it meets, in table order, which may not be the one a placement
 * takes, but there is one exactly when a placement finds one (a padded site also passes alone).
 * Under the vision switch (2.13 round 4) a point counts 2 when it is unexplored or the land of a
 * known foreign town, and another nation's outposts count only once seen.
 */
export function towerSite(ai: Ai, t: Town, pad: [number, number] | null): [number, number] | null {
  const w = ai.w, ter = w.territory, r = ruleOf(ai, t, B.Watchtower);
  if (!r) return null;
  const m = w.size - 1;
  const R = r.radius || 30;
  const known = ai.plus.sight;
  const all = towerSources(ai, t.race, R);
  const ownTown = (o: number) => o >= 0 && w.economy.towns[o]?.race === t.race;
  // the walk around a border point: the first cell of the town, spaced from the nation's towers,
  // outposts and halls and out of reach of other nations' outposts (`near`: those that can matter
  // there), that passes the site test
  const walk = (bx: number, by: number, near: Sight[], margin: false | [number, number]): [number, number] | null => {
    for (let h = 0; h <= TOWER_RINGS; h++) for (const [px, py] of ring(bx, by, h)) {
      const x = px & m, y = py & m;
      if (ter.ownerAt(x, y) !== t.id || w.occupied(x, y)) continue;
      if (!near.every(s => ai.dist(x, y, s[0], s[1]) >= s[5])) continue;
      if (siteOk(ai, t, r, x, y, margin)) return [x, y];
    }
    return null;
  };
  const dirs: [number, number, number, number, Sight[]][] = [];
  for (let k = 0; k < TOWER_DIRS.length; k++) {
    const [dx, dy] = TOWER_DIRS[k];
    let bx = -1, by = -1;
    for (let n = 1; n <= TOWER_STEPS; n++) {
      const x = (t.x + Math.trunc((dx * n) / 30)) & m, y = (t.y + Math.trunc((dy * n) / 30)) & m;
      if (ter.ownerAt(x, y) !== t.id) { bx = x; by = y; break; }
    }
    if (bx < 0 || ownTown(ter.ownerAt(bx, by))) continue;
    // only buildings this close to the border point can touch its value grid (closer than R to it)
    // or its rings (half-size 10, at most 15 away); the distance obeys the triangle inequality
    // within one cell, so the filter changes no result
    const near = all.filter(s => ai.dist(bx, by, s[0], s[1]) < R + Math.max(R, s[2], s[5]) + 2 * TOWER_RINGS + 2);
    if (near.some(s => s[4] && s[3] === B.Watchtower && ai.dist(bx, by, s[0], s[1]) < R)) continue;
    let v = 0;
    for (let oy = -TOWER_GRID_REACH; oy <= TOWER_GRID_REACH && !(pad === null && v > 0); oy += TOWER_GRID) {
      for (let ox = -TOWER_GRID_REACH; ox <= TOWER_GRID_REACH; ox += TOWER_GRID) {
        const x = (bx + ox) & m, y = (by + oy) & m;
        if (ai.dist(x, y, bx, by) >= R || w.terrain.cls[(y << w.bits) | x] === CLASS_WATER) continue;
        if (near.some(s => s[4] && ai.dist(x, y, s[0], s[1]) < s[2])) continue;
        const o = ter.ownerAt(x, y);
        // the vision switch (2.13 round 4): 2 for unexplored land and the land of a known foreign town
        if (known) v += (o >= 0 && !ownTown(o) && known.knows(t.race, o)) || !known.explored(t.race, x, y) ? 2 : 1;
        else v += o >= 0 && !ownTown(o) ? 2 : 1;
      }
    }
    if (v <= 0) continue;
    // the check: any direction with a site will do
    if (pad === null) { const site = walk(bx, by, near, false); if (site) return site; continue; }
    dirs.push([v, k, bx, by, near]);
  }
  dirs.sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (const [, , bx, by, near] of dirs) {
    const site = (pad && walk(bx, by, near, pad)) || walk(bx, by, near, false);
    if (site) return site;
  }
  return null;
}
