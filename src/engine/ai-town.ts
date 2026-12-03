// Computer towns: the planner (0x32), economy (0x33) and military (0x34) jobs.
// Spec: docs/game/ai-diplomacy-trade.md 1.3 to 1.11, 2.2 and 4.6 (section numbers below).
// Integration: docs/architecture/integration-ai.md.

import type { Job } from './scheduler.ts';
import type { Entity } from './world.ts';
import type { Town } from './economy.ts';
import type { Ai } from './ai.ts';
import { Grp, U, B, TYPES, KIND_UNIT, KIND_BUILDING, KIND_NATURE, ring } from './ai-defs.ts';
import { ShipType, HARBOUR, SHIPYARD, type Planner } from './naval.ts';
import { needsTerritory } from './territory.ts';

/** the AI state of one computer town (saved with the game) */
export interface AiTown {
  town: number;
  /** job ids of the planner, economy and military jobs (0 = none) */
  planner: number; economy: number; military: number;
  /** extra wants per object type (1.3): A economy gangs and merchants, B defence, C strategy and planner */
  A: number[]; B: number[]; C: number[];
  /** build queue: [type, priority, fixed anchor 0/1, x, y], sorted by priority (1.5) */
  build: number[][];
  /** training queue: [type, priority] (1.6) */
  train: number[][];
  /**
   * The town's type lists in the original's order (1.5, 1.7): creation order, except buildings the
   * AI moved to the back of their list (training round robin, outpost anchors). Flat pairs
   * [building id, order key]; buildings not listed have the key id x 65536.
   */
  moved: number[];
  /**
   * Intruder records (2.2): one entry per cell step of another nation's unit inside the town's
   * area and per strike on the town's units, in recording order, duplicates kept
   */
  intruders: number[];
  /** military: under attack flag and defence reserve percent (2.2) */
  underAttack: number; reserve: number;
  /**
   * Economy gangs (1.8) by unit type, members in join order; dead members stay listed (and
   * counted) until a successful gathering search drops them
   */
  gangs: Record<string, number[]>;
  /** porter gang (1.10), members in join order */
  porters: number[];
}

export function newTownState(town: number, width = TYPES): AiTown {
  const z = () => new Array<number>(width).fill(0);
  return { town, planner: 0, economy: 0, military: 0, A: z(), B: z(), C: z(), build: [], train: [], moved: [], intruders: [], underAttack: 0, reserve: 0, gangs: {}, porters: [] };
}

/** build priorities (table `004afee8`, 1.5) */
export const BUILD_PRIO: Record<number, number> = {
  55: 2, 46: 4, 37: 5, 38: 5, 41: 7, 54: 7, 61: 7, 39: 8, 45: 9, 50: 11, 48: 12, 52: 12, 53: 12,
  43: 13, 49: 13, 56: 13, 42: 14, 44: 14, 57: 14, 60: 14, 47: 15, 51: 16, 58: 16, 59: 16,
  // add-on (table 0x4BD078, docs/game/addon.md 8.1)
  62: 8, 63: 4,
};
/** unit priorities (1.6) */
export function unitPrio(t: number): number {
  switch (t) {
    case 9: return 1;
    case 11: return 2;
    case 19: case 27: return 3;
    case 14: return 5;
    case 23: return 6;
    case 13: case 25: return 10;
    case 17: case 21: return 12;
    case 29: return 13;
    case 10: case 26: return 15;
    case 64: return 12;   // add-on ships (addon.md 8.1): fishing boat 12, warships 14, transport 4
    case 67: return 4;
    default: return 14;
  }
}
/** essential workers per race (1.6 step 1) */
export const ESSENTIAL = [[U.Woodcutter, U.Stonemason, U.Builder], [U.Stonemason, U.Woodcutter, U.Builder], [U.Builder, U.Stonemason, U.Woodcutter]];
/** gang factors wood / stone per race (1.8) */
export const GANG_FACTOR = [[4, 2], [2, 4], [3, 3]];
const WOOD = 1, STONE = 2, IRON = 3, FOOD = 4;
/** nature classes (odb.md 4) */
const NC = { Animal: 7, Tree: 8, Bush: 9, Stone: 13 } as const;

// ---------------------------------------------------------------- census

/** one pass over the town's objects */
export interface Census {
  /** buildings of each type: all (incl. sites), complete, active */
  all: number[]; done: number[]; active: number[];
  /** units of each type */
  units: number[];
  /** buildings (incl. sites) whose operator is that unit type */
  opBld: number[];
  sites: number; completed: number;
  /** all porters of the town (any group, inside or outside); free porters and builders of group 0 (section 0) */
  porters: number; freePorters: number; freeBuilders: number;
  /** porters in the town's porter gang (group 50, 1.10) */
  gang: number;
}

export function census(ai: Ai, t: Town): Census {
  const W = ai.w.typeWidth;
  const z = () => new Array<number>(W).fill(0);
  const c: Census = { all: z(), done: z(), active: z(), units: z(), opBld: z(), sites: 0, completed: 0, porters: 0, freePorters: 0, freeBuilders: 0, gang: 0 };
  for (const e of ai.w.entities) {
    if (e.town !== t.id || (e.oid >>> 16) !== t.race || !e.alive) continue;
    const ty = e.oid & 0xffff;
    if (ty >= W) continue;
    if (e.kind === KIND_BUILDING) {
      c.all[ty]++;
      if (e.complete) { c.done[ty]++; c.completed++; } else c.sites++;
      if (e.active) c.active[ty]++;
      const op = ai.w.rules.get(e.oid)?.operator ?? -1;
      if (op >= 0 && op < W) c.opBld[op]++;
    } else if (e.kind === KIND_UNIT) {
      c.units[ty]++;
      if (ty === U.Porter) { c.porters++; if (e.group === Grp.Porters) c.gang++; if (ai.free(e)) c.freePorters++; }
      else if (ty === U.Builder && ai.free(e)) c.freeBuilders++;
    }
  }
  return c;
}

export const pending = (t: Town, type: number) => t.pending[type] ?? 0;

/** the town's jobs only run while it lives and its town hall is active (0045ff30) */
export function aliveTown(ai: Ai, job: Job, slot: 'planner' | 'economy' | 'military'): { t: Town; s: AiTown } | null {
  const t = ai.w.economy.town(job.owner);
  const s = ai.town(job.owner);
  if (!s || s[slot] !== job.id) return null;
  const hall = t ? ai.w.get(t.hall) : undefined;
  if (!t || !t.alive || !hall || !hall.active) { s[slot] = 0; return null; }
  return { t, s };
}

// ---------------------------------------------------------------- planner (0x32, 1.3)

export function runPlanner(ai: Ai, job: Job): number {
  const live = aliveTown(ai, job, 'planner');
  if (!live) return 0;
  const { t, s } = live;
  let c = census(ai, t);
  if ((job.data[0] & 1) === 0) buildTargets(ai, t, s, c);
  else { porterGang(ai, t); c = census(ai, t); trainingNeeds(ai, t, s, c); }
  job.data[0] = (job.data[0] + 1) & 1;
  if (placeOne(ai, t, s, c)) c = census(ai, t);
  trainOne(ai, t, s, c);
  return 50;
}

/** building targets (1.4, `0046b490`) */
function buildTargets(ai: Ai, t: Town, s: AiTown, c: Census): void {
  const tg = classicTargets(ai, t, s, c);
  if (!tg) return;
  for (const ty of buildingTypes(ai, t.race)) {
    const target = tg[ty] + s.C[ty];
    if (c.all[ty] < target && c.all[ty] === c.done[ty]) queueBuild(ai, t, s, c, ty);
  }
}

/**
 * The target table of 1.4 (`0046b490`) without the queueing: null while the town has more sites
 * than twice its builders (nothing is planned), else the target per building type. Draws the
 * urgent-need rand() as the original does (before the queueing's draws). The Enhanced planner
 * starts from these targets too.
 */
export function classicTargets(ai: Ai, t: Town, s: AiTown, c: Census): number[] | null {
  const builders = c.units[U.Builder] + pending(t, U.Builder);
  if (c.sites > 2 * builders) return null;
  const w = ai.w, eco = w.economy, p = eco.players[t.race]!;
  const P = Math.max(1, t.population);
  const W = ai.w.typeWidth;
  const tg = new Array<number>(W).fill(0);
  const res = (ty: number) => w.rules.get(((t.race << 16) | ty) >>> 0)?.residents ?? 0;
  // housing from the type lists, construction sites included (1.4)
  const H = c.all[B.House] * res(B.House) + c.all[B.LargeHouse] * res(B.LargeHouse);
  const N = c.completed;
  // a new house: H < 150, O > 50 %, and the porter share under 50 %, or the free share under 5 %, or
  // no free porter, or (a free builder, P < 70 and at most 19 free places in both the stone and the
  // wood store) (1.4 house rule)
  const houseRule = () => houseWanted(H, P, c.porters, c.freePorters, c.freeBuilders, t.capacity - t.stock[STONE], t.capacity - t.stock[WOOD]);
  // N is compared with 1, 2, 3 and 4 only; 0 (never seen in a living town) takes the last branches
  if (N === 1) tg[B.School] = 1;
  else if (N === 2) { tg[B.School] = 1; tg[B.House] = 1; }
  else if (N === 3) { tg[B.School] = 1; tg[B.House] = 1; s.C[B.Lab] = 1; }
  else if (N === 4) { tg[B.School] = 1; tg[B.House] = 2; }
  else if (c.porters * 10 < t.population) {
    // porter shortage: keep everything as it is, one more house (applied to every race, see doc)
    for (let ty = 0; ty < W; ty++) tg[ty] = c.all[ty];
    tg[B.House] = c.all[B.House] + 1;
  } else {
    const firstTown = p.towns.find(id => eco.towns[id]?.alive) === t.id;
    tg[B.School] = 1;
    tg[B.House] = c.all[B.House] + (houseRule() ? 1 : 0);
    tg[B.LargeHouse] = c.all[B.LargeHouse];
    tg[B.Mine] = P > 60 ? 2 : P >= 26 ? 1 : 0;
    tg[B.Warehouse] = c.all[B.Mine] + (P > 25 ? 2 : P >= 16 ? 1 : 0);
    tg[B.Armoury] = c.all[B.Mine];
    tg[B.Farm] = P > 40 ? 2 : P >= 26 ? 1 : 0;
    tg[B.Luxury] = c.all[B.Farm];
    tg[B.Barracks] = P > 15 ? 1 : 0;
    tg[B.Embassy] = P > 15 && firstTown ? 1 : 0;
    // (the police row, P >= 18: 1, is written after the urgent need, below)
    tg[B.Market] = P > 20 ? 1 : 0;
    tg[B.Bank] = t.income > 110 ? 1 : 0;
    tg[B.Library] = t.researchSpent > 100 ? 1 : 0;
    tg[B.Watchtower] = Math.trunc(P / 20);
    tg[B.CreatureYard] = P > 40 && (t.id & 1) === 1 ? 1 : 0;
    tg[B.MageTower] = P > 40 && (t.id & 1) === 0 ? 1 : 0;
    if (w.addon) { tg[HARBOUR] = P > 19 ? 1 : 0; tg[SHIPYARD] = P > 14 ? 1 : 0; }   // addon.md 8.1
    // outposts while the area is small for the number of buildings
    if (w.territory.area(t.id) < (c.completed + c.sites) * 20 + 40) {
      if (w.logistics.menuState(t, B.LargeOutpost) === 1) tg[B.LargeOutpost] = c.all[B.LargeOutpost] + 1;
      else tg[B.SmallOutpost] = c.all[B.SmallOutpost] + 1;
    }
    // the most urgent need (`0045a290`: the first entry of the town's need list if its threshold is
    // below the population, `urgentNeed`): rand() is drawn first, then with chance 1/30 one more
    // building of that type when every existing one is active
    const need = urgentNeed(t);
    if (need >= 0) {
      const roll = ai.rand() % 30;
      if (roll === 0 && need < W && c.all[need] === c.active[need]) tg[need] = c.all[need] + 1;
    }
    // the police row comes after the urgent need (`0x46b9e8` after `0x46b7f3`): it replaces what an
    // urgent police station set, so the draw is spent and the target stays 1 (1.4)
    tg[B.Police] = P >= 18 ? 1 : 0;
  }
  return tg;
}

/**
 * The house rule (1.4, `0046b490` from `0x46b87d`): H housing places (type lists, sites included),
 * P = max(1, population), porters (all), free porters and free builders of group 0, free places in
 * the stone and the wood store. Occupancy O = P x 100 / H (H < 2 counts as 1).
 */
export function houseWanted(H: number, P: number, porters: number, freePorters: number, freeBuilders: number, stoneSpace: number, woodSpace: number): boolean {
  const O = Math.trunc((P * 100) / Math.max(1, H));
  if (!(H < 150 && O > 50)) return false;
  return Math.trunc((porters * 100) / P) < 50 || Math.trunc((freePorters * 100) / P) < 5 || freePorters === 0 ||
    (freeBuilders > 0 && P < 70 && stoneSpace <= 19 && woodSpace <= 19);
}

/**
 * The most urgent need (1.4, `economy.md` 5.3, `0045a290`): the type of the first entry of the
 * town's need list (sorted by current threshold, lowest first) if its threshold is strictly below
 * the population, else -1. Only the first entry is looked at; the open-needs set and the luxuries
 * are not read, so it is never a luxury, and it does not matter whether the need is open.
 */
export function urgentNeed(t: Town): number {
  const first = t.needs[0];
  return first && first.threshold < t.population ? first.type : -1;
}

/**
 * The race's building list and unit list (1.4, 1.6): the records of the race in `dv.odb` **file
 * order** (the rule table keeps it). Shipped data: buildings 37..61 in type order; units 9..36 in
 * type order for the Sajiki, with 33 before 32 for Amazons and Pimmons. Records that are not made
 * in a building (town hall, criminal) are in the original's lists too, but their targets and
 * wants are never above their counts, so they are left out here.
 */
export function buildingTypes(ai: Ai, race: number): number[] {
  return [...ai.w.rules.values()].filter(r => r.group === race && r.kind === KIND_BUILDING && r.madeAt >= 37 && r.type < ai.w.typeWidth)
    .map(r => r.type);
}
export function unitTypes(ai: Ai, race: number): number[] {
  return [...ai.w.rules.values()].filter(r => r.group === race && r.kind === KIND_UNIT && r.madeAt >= 37 && r.type < ai.w.typeWidth && r.type !== U.Criminal)
    .map(r => r.type);
}

/**
 * Snapping (1.5, `0046ac30`): an explicit anchor is always replaced by the nearest block of the
 * town's territory border list, converted to its cell (2 x block), inside or outside alike;
 * distance wrapped max + min/2, strict "<" so the first border block wins ties. No territory
 * record (or an empty border list): (-1, -1), wrapped.
 */
export function snap(ai: Ai, t: Town, x: number, y: number): [number, number] {
  const ter = ai.w.territory, rec = ter.record(t.id);
  if (!rec || !rec.border.length) return [ai.mask(-1), ai.mask(-1)];
  let best = rec.border[0], bd = Infinity;
  for (const b of rec.border) {
    const bx = (b % ter.half) * 2, by = Math.floor(b / ter.half) * 2;
    const d = ai.dist(x, y, bx, by);
    if (d < bd) { bd = d; best = b; }
  }
  return [ai.mask((best % ter.half) * 2), ai.mask(Math.floor(best / ter.half) * 2)];
}

/** nearest region point of a list to the town (first wins ties), or null */
function nearestPoint(ai: Ai, t: Town, list: [number, number][]): [number, number] | null {
  let best: [number, number] | null = null, bd = Infinity;
  for (const [x, y] of list) { const d = ai.dist(x, y, t.x, t.y); if (d < bd) { bd = d; best = [x, y]; } }
  return best;
}

function firstBuilding(ai: Ai, t: Town, type: number): Entity | undefined {
  return ai.list(t, type)[0];
}

/**
 * The explicit anchor of an outpost, watchtower or warehouse request (1.5 "Where"), snapped.
 * `count`: the town's count of the type (sites included); `sign`: the outpost / tower draw (+-1).
 */
export function anchor(ai: Ai, t: Town, ty: number, count: number, sign: number): [number, number] {
  let x = t.x, y = t.y;
  if (ty === B.SmallOutpost || ty === B.LargeOutpost) {
    if ((count & 1) === 0) x += 50 * sign; else y += 50 * sign;
  } else if (ty === B.Watchtower) {
    if ((count & 1) === 0) { x += 50 * sign; y += 50 * sign; } else { x += 50 * sign; y -= 50 * sign; }
  } else if (ty === B.Warehouse) {
    // count 0 / 1: the nearest point of the region list (Amazons forest first, the others stone
    // first), cell (0, 0) for an empty list; count 2+: the first mine, else the town centre
    if (count < 2) [x, y] = nearestPoint(ai, t, ai.points((t.race === 0) === (count === 0) ? 0 : 1)) ?? [0, 0];
    else { const mine = firstBuilding(ai, t, B.Mine); if (mine) [x, y] = ai.cell(mine); }
  }
  return snap(ai, t, x, y);
}

/**
 * Queue a build request (1.5 "Queue"): sorted by priority, newest first among equals. The
 * "already queued" test is made for the requested type only, before the house substitution, so
 * large-house requests can pile up next to each other and next to a house request.
 */
export function queueBuild(ai: Ai, t: Town, s: AiTown, c: { all: number[] }, type: number): void {
  const lg = ai.w.logistics;
  // outposts and watchtowers draw their sign before the menu-state and "already queued" tests (1.5)
  const sign = type === B.SmallOutpost || type === B.LargeOutpost || type === B.Watchtower ? (ai.rand() % 2 === 0 ? 1 : -1) : 1;
  if (s.build.some(r => r[0] === type) || lg.menuState(t, type) !== 1) return;
  let ty = type;
  // house substitution: a large house with chance 2/3
  if (type === B.House && lg.menuState(t, B.LargeHouse) === 1 && t.population > 20 && ai.rand() % 3 !== 0) ty = B.LargeHouse;
  const fixed = ty === B.SmallOutpost || ty === B.LargeOutpost || ty === B.Watchtower || ty === B.Warehouse ? 1 : 0;
  const [x, y] = fixed ? anchor(ai, t, ty, c.all[ty], sign) : [t.x, t.y];
  // the AI build queue asks the build-menu check, which tops a shipyard's goods up (addon.md 3.5)
  if (ty === SHIPYARD && ai.w.addon && ai.w.gold.shipyardTopUp) {
    const r = ai.w.rules.get(((t.race << 16) | ty) >>> 0);
    if (r) lg.topUp(t, r);
  }
  const prio = BUILD_PRIO[ty] ?? 16;
  const i = s.build.findIndex(r => r[1] >= prio);
  const req = [ty, prio, fixed, x, y];
  if (i < 0) s.build.push(req); else s.build.splice(i, 0, req);
}

/**
 * The cells of the planner's site search around an anchor, in test order (1.5 step 5): the
 * anchor, then the square rings of half-size h while 2 x h is below the radius (radius 10: h up
 * to 4, 81 cells; radius 50: h up to 24, 2,401 cells). The original also tests each ring's start
 * corner a second time and the corner of the first ring beyond, whose result it throws away;
 * neither changes the outcome, so they are not walked here.
 */
export function* siteCells(ax: number, ay: number, radius: number): Generator<[number, number]> {
  for (let h = 0; 2 * h < radius; h++) yield* ring(ax, ay, h);
}

/**
 * The planner's site test at a candidate cell Q (1.5 steps 4 and 5): the rectangle of padX x padY
 * cells whose maximum corner is Q holds no unit, building, nature object or water, no height
 * above the mountain limit (except for the mine and the two outposts) and, for the mine, only
 * such heights; the heights of the one-cell border around that rectangle differ by at most 64;
 * and, for every type with the territory flag (not the mine), the blocks Q div 2 and
 * Q div 2 - pad div 2 of both axes are the town's.
 */
export function siteFits(ai: Ai, t: Town, type: number, qx: number, qy: number, padX: number, padY: number): boolean {
  const w = ai.w;
  const mountainsOk = type === B.Mine || type === B.SmallOutpost || type === B.LargeOutpost;
  const x0 = qx - padX + 1, y0 = qy - padY + 1;
  for (let dy = 0; dy < padY; dy++) for (let dx = 0; dx < padX; dx++) {
    const x = x0 + dx, y = y0 + dy;
    if (w.occupied(x, y) || !w.motion.free(x, y)) return false;
    const h = w.heightAt(x, y);
    if (!mountainsOk && h > w.mountain) return false;
    if (type === B.Mine && h <= w.mountain) return false;
  }
  let lo = Infinity, hi = -Infinity;
  for (let dy = -1; dy <= padY; dy++) for (let dx = -1; dx <= padX; dx++) {
    if (dy > -1 && dy < padY && dx > -1 && dx < padX) continue;
    const h = w.heightAt(x0 + dx, y0 + dy);
    if (h < lo) lo = h;
    if (h > hi) hi = h;
  }
  if (hi - lo > 64) return false;
  return !needsTerritory(type, w.addon) || w.territory.ownsCorners(t.id, ai.mask(qx), ai.mask(qy), padX, padY);
}

/** place at most one building (1.5 placement step, `0046c1a0`); true if a site was created */
function placeOne(ai: Ai, t: Town, s: AiTown, c: Census): boolean {
  if (!s.build.length || c.sites > c.units[U.Builder] + pending(t, U.Builder)) return false;
  const [type, , fixed, fx, fy] = s.build.shift()!;
  const w = ai.w;
  const r = w.rules.get(((t.race << 16) | type) >>> 0);
  if (!r) return false;
  const sx = Math.max(1, r.sizeX), sy = Math.max(1, r.sizeY);
  const padY = sy + 2 + (ai.rand() % 3), padX = sx + 2 + (ai.rand() % 3);
  let ax = fx, ay = fy, radius = 10;
  if (!fixed) {
    radius = 2 * ai.radius(t);
    // the town's outpost lists (sites included); the one used goes to the back of its own list
    const smalls = ai.list(t, B.SmallOutpost), larges = ai.list(t, B.LargeOutpost);
    let base: Entity | undefined;
    if (smalls.length && ai.rand() % 2 === 1) base = smalls[0];
    else if (larges.length) base = larges[0];
    if (base) ai.moveToBack(t, base);
    [ax, ay] = base ? ai.cell(base) : [t.x, t.y];
    ax += 4 - (ai.rand() % 9);
    ay += 4 - (ai.rand() % 9);
  }
  // Q is the padded rectangle's maximum corner; the building's anchor (its footprint's maximum
  // corner) is Q - (1, 1): one free cell on the maximum side, 1..3 on the minimum side (1.5 steps 5, 6)
  const shore = w.addon && (type === HARBOUR || type === SHIPYARD);
  for (const [qx, qy] of siteCells(ax, ay, radius)) {
    const bx = ai.mask(qx - 1), by = ai.mask(qy - 1);
    if (shore) {
      // harbour / shipyard: the shore site test with the padded rectangle (addon.md 3.1, 8.1)
      if (!(w.logistics.canPlaceShore(t, r, bx, by, [padX, padY]) && w.logistics.canPlace(t, r, bx, by))) continue;
      return !!w.logistics.placeBuilding(t, type, bx, by);
    }
    if (!siteFits(ai, t, type, qx, qy, padX, padY)) continue;
    // created as it is: nothing is tested again between the search and the creation (step 6)
    return !!w.logistics.placeSite(t, type, bx, by);
  }
  return false;
}

/** unit training needs (1.6, `0046b0f0`) */
function trainingNeeds(ai: Ai, t: Town, s: AiTown, c: Census): void {
  const w = ai.w, p = w.economy.players[t.race]!;
  const have = (ty: number) => c.units[ty] + pending(t, ty);
  const queued = (ty: number) => s.train.some(r => r[0] === ty);
  for (const ty of ESSENTIAL[t.race] ?? ESSENTIAL[0]) {
    if (have(ty) > 0) continue;
    let pick: number = ty;
    const inv = w.rules.get(((t.race << 16) | ty) >>> 0)?.invention ?? -1;
    if (inv >= 0 && !w.economy.researched(p, inv) && have(U.Scholar) === 0) pick = U.Scholar;
    if (!queued(pick)) s.train.unshift([pick, 0]);
    return;
  }
  if (s.train.length && s.train[0][1] === 0) return;
  // add-on: the naval planner's ships first (addon.md 8.5); its claim counts join every want
  const pl = w.addon ? w.naval.planner(t.race) : null;
  if (pl && navalNeeds(ai, t, s, pl)) return;
  const P = t.population;
  for (const ty of unitTypes(ai, t.race)) {
    let want = c.opBld[ty] + s.C[ty] + s.B[ty] + s.A[ty] + (pl?.claim[ty] ?? 0) - pending(t, ty) - c.units[ty];
    if (ty === U.Builder) want += 1 + (P > 20 ? 1 : 0);
    if (want <= 0 || queued(ty)) continue;
    const prio = unitPrio(ty);
    const i = s.train.findIndex(r => r[1] >= prio);
    if (i < 0) s.train.push([ty, prio]); else s.train.splice(i, 0, [ty, prio]);
  }
}

/**
 * The porter gang (1.10, `0046aed0`, every 100 ticks, before the training needs): wanted size n =
 * 2 below 6 porters, else min(10, porters / 2). Free group-0 porters join (town-list order), but
 * n / 4 + 1 of them stay outside when n > 2; a surplus is released (group 0). Only the gang hauls
 * in a computer town (logistics `haulGroup`); the other porters are the trainees (1.7).
 */
export function porterGang(ai: Ai, t: Town): void {
  const s = ai.town(t.id);
  const gang = s ? (s.porters ??= []) : [];
  syncList(ai, t, gang, U.Porter, Grp.Porters);
  // dead members are removed first
  for (let k = gang.length - 1; k >= 0; k--) if (!ai.w.get(gang[k])?.alive) gang.splice(k, 1);
  const free: Entity[] = [];
  let p = 0;
  for (const e of ai.w.entities) {
    if (e.kind !== KIND_UNIT || e.town !== t.id || (e.oid & 0xffff) !== U.Porter || (e.oid >>> 16) !== t.race || !e.alive) continue;
    p++;
    if (ai.free(e)) free.push(e);
  }
  const n = p < 6 ? 2 : Math.min(10, p >> 1);
  if (gang.length < n) {
    const reserve = n > 2 ? (n >> 2) + 1 : 0;
    let left = free.length;
    for (const e of free) {
      if (gang.length >= n || left <= reserve) break;
      e.group = Grp.Porters;
      gang.push(e.id);
      left--;
    }
  }
  // the surplus leaves from the front: the porter that joined first (`0046aed0`)
  while (gang.length > n) { const e = ai.w.get(gang.shift()!); if (e) e.group = Grp.None; }
}

/**
 * Keep a gang list (join order) in step with the units: dead or vanished members stay (the
 * original's lists hold them until a run drops them); living members that are no longer in the
 * group (or changed town or type) leave; living group members missing from the list (saves
 * from before version 20, units grouped elsewhere) are appended in town-list order.
 */
export function syncList(ai: Ai, t: Town, ids: number[], type: number, group: number): void {
  const w = ai.w;
  const member = (e: Entity) => e.kind === KIND_UNIT && e.town === t.id && (e.oid & 0xffff) === type && (e.oid >>> 16) === t.race &&
    e.alive && e.group === group;
  const keep = ids.filter(id => { const e = w.get(id); return !e || !e.alive || member(e); });
  const have = new Set(keep);
  for (const e of w.entities) if (!have.has(e.id) && member(e)) keep.push(e.id);
  ids.length = 0;
  ids.push(...keep);
}

/**
 * Training execution (1.7, `0046c670`): at most one order per run. `human`: the Enhanced computer
 * player under the human hauling switch (enhanced-edition.md 2.13, "Step 2, round 2"), which keeps
 * no porter gang: its porters haul and are the trainees, so the gate is a free group-0 porter while
 * at least HAUL_MIN haulers stay (`haulers`: group-0 porters not promised to queued orders; a town
 * that trains its last porters away hauls nothing and freezes), and the schools are flushed only when no porter of the town is
 * outside a building (nobody left to haul a trainee's goods).
 */
export function trainOne(ai: Ai, t: Town, s: AiTown, c: Census, human = false): void {
  const w = ai.w;
  if (human) {
    if (!porterOutside(ai, t)) flushSchools(ai, t);
    // every trainee is one of the porters that haul: an order needs a free porter and leaves at
    // least HAUL_MIN haulers (the gang's minimum of 2)
    if (c.freePorters < 1 || haulers(ai, t) - 1 < HAUL_MIN) return;
  } else if (c.freePorters < 1 || c.gang < 1) {
    // the gate: a free group-0 porter (the trainee) and a non-empty porter gang
    if (c.gang < 2) flushSchools(ai, t);
    return;
  }
  while (s.train.length) {
    const [type] = s.train.shift()!;
    const r = w.rules.get(((t.race << 16) | type) >>> 0);
    if (!r) continue;
    // the first building of the town's list that is not a site and passes the order check; the
    // check does not test the 5-order limit, so a full building silently refuses and the request
    // is consumed all the same; the building goes to the back of the list (round robin)
    for (const b of ai.list(t, r.madeAt)) {
      if (!b.complete || w.logistics.trainState(t, b, type) !== 1) continue;
      w.logistics.train(b, type);
      ai.moveToBack(t, b);
      return;
    }
  }
}

/** under the human hauling switch: haulers kept back from training (trainOne) and from the bush porters (ai-plus economy) */
export const HAUL_MIN = 2;

/**
 * The porters that haul in a town under the human hauling switch: its porters of group 0 (not the
 * bush porters of group 51), less those promised to queued training orders (every trainee is a
 * porter until his training ends).
 */
export function haulers(ai: Ai, t: Town): number {
  let n = 0;
  for (const e of ai.w.entities) if (e.kind === KIND_UNIT && e.town === t.id && e.alive && e.group === Grp.None && (e.oid & 0xffff) === U.Porter && (e.oid >>> 16) === t.race) n++;
  for (const k of Object.keys(t.pending)) if (Number(k) !== U.Porter) n -= t.pending[Number(k)] ?? 0;
  return n;
}

/** a porter of the town outside every building (alive) */
function porterOutside(ai: Ai, t: Town): boolean {
  for (const e of ai.w.entities) if (e.kind === KIND_UNIT && e.town === t.id && e.alive && e.inside < 0 && (e.oid & 0xffff) === U.Porter && (e.oid >>> 16) === t.race) return true;
  return false;
}

/**
 * No free porter or no gang, and fewer than 2 gang porters: every completed school queues one
 * porter order per occupant not covered by its orders (1.7 third bullet, I: flushes stuck
 * occupants back out as porters).
 */
function flushSchools(ai: Ai, t: Town): void {
  const lg = ai.w.logistics;
  for (const b of ai.list(t, B.School)) {
    if (!b.complete) continue;
    for (let k = lg.trainees(b).length - b.queue.length; k > 0; k--) if (!lg.train(b, U.Porter)) break;
  }
}

/**
 * The naval planner's part of the training needs (addon.md 8.5, `004740c0`): for 65, 66, 67 the
 * town's ungrouped ships of that type are registered (build count first, then claim count, one
 * walk over the town's list); a type whose build count stays above 0 is put at the front of the
 * training queue (priority 0) unless queued, and the training needs end there for this phase.
 */
export function navalNeeds(ai: Ai, t: Town, s: AiTown, pl: Planner): boolean {
  const w = ai.w;
  let naval = false;
  for (const ty of [ShipType.Light, ShipType.Heavy, ShipType.Transport]) {
    for (const e of w.entities) {
      if (pl.build[ty] <= 0 && pl.claim[ty] <= 0) break;
      if (e.kind !== KIND_UNIT || e.town !== t.id || (e.oid & 0xffff) !== ty || (e.oid >>> 16) !== t.race || !e.alive || e.group !== Grp.None) continue;
      w.naval.registerShip(t.race, e);
    }
    if (pl.build[ty] <= 0) continue;
    naval = true;
    if (!s.train.some(r => r[0] === ty)) s.train.unshift([ty, 0]);
  }
  return naval;
}

// ---------------------------------------------------------------- economy (0x33, 1.8)

export function runEconomy(ai: Ai, job: Job): number {
  const live = aliveTown(ai, job, 'economy');
  if (!live) return 0;
  const { t, s } = live;
  // Gold: skipped while the town has no storage capacity (addon.md 10.4)
  if (ai.w.gold.aiCapacitySkip && t.capacity === 0) return 50;
  // research is chosen by the laboratory's activation and the project's completion themselves
  // (1.11, `Ai.labActive` / `Ai.researchDone`), not here
  const phase = job.data[0] % 3;
  if (phase === 0) { gather(ai, t, s); sliders(ai, t); }
  else if (phase === 1) gangs(ai, t, s);
  else markets(ai, t, s);
  job.data[0] = (phase + 1) % 3;
  return 50;
}

/** the gang list of a unit type (1.8): member ids in join order, dead members included */
export function gangIds(ai: Ai, t: Town, s: AiTown, type: number): number[] {
  s.gangs ??= {};
  const ids = (s.gangs[type] ??= []);
  syncList(ai, t, ids, type, Grp.Economy);
  return ids;
}

/** the living members of a gang, in join order */
export function gangOf(ai: Ai, t: Town, s: AiTown, type: number): Entity[] {
  const out: Entity[] = [];
  for (const id of gangIds(ai, t, s, type)) { const e = ai.w.get(id); if (e && e.alive) out.push(e); }
  return out;
}

/**
 * Resize a gang (`0046ea30`): while its count (dead members included) is below n, the next free
 * unit of the type (town-list order) joins at the end; while above, the first entry (the member
 * that joined first) leaves: group 0 and, if the town has a school, a go-into job to the first
 * school of the town's list, first run after 5 ticks (1.8). Returns the list.
 */
export function resize(ai: Ai, t: Town, s: AiTown, type: number, n: number): number[] {
  const g = gangIds(ai, t, s, type);
  if (g.length < n) {
    for (const e of ai.w.entities) {
      if (g.length >= n) break;
      if (e.kind === KIND_UNIT && e.town === t.id && (e.oid & 0xffff) === type && (e.oid >>> 16) === t.race && e.alive && ai.free(e)) {
        e.group = Grp.Economy;
        g.push(e.id);
      }
    }
  }
  while (g.length > n) {
    const e = ai.w.get(g.shift()!);
    if (!e) continue;
    e.group = Grp.None;
    if (!e.alive) continue;
    // Gold (addon.md 8.2): a fishing boat goes into the first shipyard when the town has a
    // harbour and a shipyard, else gets nothing; every other type (warships too) into the first school
    if (ai.w.addon && type === ShipType.Fishing) {
      const yard = ai.list(t, SHIPYARD)[0];
      if (yard && ai.list(t, HARBOUR).length) ai.w.logistics.goInto(e, yard, 5);
      continue;
    }
    const school = ai.list(t, B.School)[0];
    if (school) ai.w.logistics.goInto(e, school, 5);
  }
  return g;
}

/** gang sizes (phase 1, `0046ebc0`) */
function gangs(ai: Ai, t: Town, s: AiTown): void {
  const P = t.population;
  const g = P >= 16 ? 2 : 1;
  const [fw, fs] = GANG_FACTOR[t.race] ?? [3, 3];
  const wood = Math.max(1, Math.trunc((fw * g) / 2)), stone = Math.max(1, Math.trunc((fs * g) / 2));
  const hunters = Math.min(3, Math.trunc(P / 10));
  s.A[U.Woodcutter] = wood; s.A[U.Stonemason] = stone; s.A[U.Hunter] = hunters;
  resize(ai, t, s, U.Woodcutter, wood);
  resize(ai, t, s, U.Stonemason, stone);
  // bush porters only while the hunter gang is empty after its resize (its count: dead members
  // too); from free group-0 porters, not the porter gang
  const h = resize(ai, t, s, U.Hunter, hunters);
  resize(ai, t, s, U.Porter, h.length ? 0 : Math.min(2, Math.trunc(P / 5)));
  if (ai.w.addon) {
    // add-on gangs (addon.md 8.2): one fishing boat, one wandering warship above 20 people
    s.A[ShipType.Fishing] = 1;
    s.A[ShipType.Light] = P > 20 ? 1 : 0;
    resize(ai, t, s, ShipType.Fishing, s.A[ShipType.Fishing]);
    resize(ai, t, s, ShipType.Light, s.A[ShipType.Light]);
    for (const e of gangOf(ai, t, s, ShipType.Light)) {
      if (e.job === 0 && e.inside < 0) ai.w.logistics.assign(e, 0x28, 1 + (ai.rand() % 5), [0, 0, 0, 0]);
    }
  }
}

/**
 * Gathering orders and free goods (phase 0, `0046e6b0`, `0046e260`): for wood, stone and food
 * with room in the stock, the nearest object in the square of half-size 20 around the town
 * centre, else around the nearest region points (at most 59 cells away, half-size 10 around
 * each); every living gang member without a job gets a harvest job with auto-continue on it,
 * first run after 5 ticks; dead members leave the gang list then (1.8).
 */
function gather(ai: Ai, t: Town, s: AiTown): void {
  const w = ai.w, eco = w.economy;
  const cap = t.capacity;
  const wanted = (good: number) => t.stock[good] < cap - 5;
  const want = [NC.Tree, NC.Stone, NC.Animal, NC.Bush].filter(cl => wanted(cl === NC.Tree ? WOOD : cl === NC.Stone ? STONE : FOOD));
  // living nature objects up to 69 cells from the centre (a superset of every square searched),
  // per class; no test of the amount left or of reservations (`00449a30`)
  const near: Record<number, Entity[]> = {};
  if (want.length) {
    for (const cl of want) near[cl] = [];
    for (const e of w.entities) {
      if (e.kind !== KIND_NATURE || !e.alive) continue;
      const cl = w.rules.get(e.oid)?.cls ?? -1;
      const l = near[cl];
      if (!l) continue;
      const [ex, ey] = ai.cell(e);
      if (Math.abs(ai.wrap(ex - t.x)) <= 69 && Math.abs(ai.wrap(ey - t.y)) <= 69) l.push(e);
    }
  }
  // the square |dx|, |dy| <= r, scanned row by row (dy, then dx, from -r up); nearest by
  // max + min / 2, the first cell in scan order on a tie
  const nearest = (l: Entity[], x: number, y: number, r: number): Entity | null => {
    let best: Entity | null = null, bd = 0, by = 0, bx = 0;
    for (const e of l) {
      const [ex, ey] = ai.cell(e);
      const dx = ai.wrap(ex - x), dy = ai.wrap(ey - y);
      if (Math.abs(dx) > r || Math.abs(dy) > r) continue;
      const a = Math.abs(dx), b = Math.abs(dy);
      const d = Math.max(a, b) + (Math.min(a, b) >> 1);
      if (!best || d < bd || (d === bd && (dy < by || (dy === by && dx < bx)))) { best = e; bd = d; by = dy; bx = dx; }
    }
    return best;
  };
  const find = (cl: number): Entity | null => {
    const l = near[cl];
    if (!l) return null;
    const hit = nearest(l, t.x, t.y, 20);
    if (hit) return hit;
    const list = ai.points(cl === NC.Stone ? 1 : cl === NC.Bush ? 2 : 0)
      .map(([x, y], i) => ({ x, y, i, d: ai.dist(x, y, t.x, t.y) }))
      .filter(p => p.d <= 59)
      .sort((a, b) => a.d - b.d || a.i - b.i);
    for (const pt of list) { const h = nearest(l, pt.x, pt.y, 10); if (h) return h; }
    return null;
  };
  const send = (type: number, cl: number): boolean => {
    if (!wanted(cl === NC.Tree ? WOOD : cl === NC.Stone ? STONE : FOOD)) return false;
    // "nothing found" at once when the gang list is empty (its count includes dead members)
    const g = gangIds(ai, t, s, type);
    if (!g.length) return false;
    const obj = find(cl);
    if (!obj) return false;
    // the list walk: dead members leave it; a living member without a job gets the harvest job
    // through the job hand-out (`00465650`, delay 5; a leisure visitor inside is ejected first).
    // Ours skips a member inside a building other than on a leisure visit (rare).
    for (let k = 0; k < g.length;) {
      const u = w.get(g[k]);
      if (!u || !u.alive) { g.splice(k, 1); continue; }
      const visiting = u.inside >= 0 && u.idle === -1 && w.get(u.inside)?.kind === KIND_BUILDING;
      if (u.job === 0 && (u.inside < 0 || visiting) && w.logistics.canHarvest(u, obj)) w.logistics.startHarvest(u, obj, true, 5);
      k++;
    }
    return true;
  };
  // AI fishing (addon.md 8.3): each boat of the gang gets new grounds on a random water cell
  if (w.addon && eco.space(t, FOOD) > 5) {
    for (const boat of gangOf(ai, t, s, ShipType.Fishing)) {
      if (boat.inside >= 0) continue;
      let x = 0, y = 0, water = false;
      for (let k = 0; k < 41 && !water; k++) {
        x = ai.rand() % w.size; y = ai.rand() % w.size;
        water = w.islandAt(x, y) === 0;
      }
      if (water) w.naval.startFishing(boat, x, y, 5);
    }
  }
  const woodOk = send(U.Woodcutter, NC.Tree);
  const stoneOk = send(U.Stonemason, NC.Stone);
  const huntOk = send(U.Hunter, NC.Animal);
  const bushOk = send(U.Porter, NC.Bush);
  // free goods for the computer (1.8)
  let woodGift = false;
  if (eco.space(t, WOOD) > 5 && !woodOk && t.stock[WOOD] === 0) { t.stock[WOOD] = Math.min(2, cap); woodGift = true; }
  if (eco.space(t, STONE) > 5 && !stoneOk && t.stock[STONE] === 0) t.stock[STONE] = Math.min(2, cap);
  if (eco.space(t, FOOD) > 5 && !huntOk && !bushOk) eco.addGood(t, FOOD, 2);
  if (eco.space(t, IRON) > 5 && t.stock[WOOD] >= 2 && gangIds(ai, t, s, U.Woodcutter).length && !woodGift && ai.rand() % 10 !== 0) {
    t.stock[IRON] += 1; t.stock[WOOD] -= 2;
  }
}

/** motivation 0; research from the money left after overheads and a reserve (1.9, `0046e180`) */
export function sliders(ai: Ai, t: Town): void {
  const p = ai.w.economy.players[t.race]!;
  t.motivationPct = 0;
  const I = t.income;
  // the FIRST laboratory of the town's list (a site included) must be active (`0046e180`)
  if (I <= 0 || t.research < 0 || !ai.list(t, B.Lab)[0]?.active) { t.researchPct = 0; return; }
  const M = p.money;
  const reserve = M < 150 ? Math.trunc(I / 3) : M < 250 ? Math.trunc(I / 5) : M < 600 ? Math.trunc(I / 10) : 0;
  t.researchPct = Math.max(0, Math.min(100, Math.trunc(((I - t.overheads - reserve) * 100) / I)));
}

/** market settings and merchants (phase 2, 4.6, `0046dd50`) */
export function markets(ai: Ai, t: Town, s: AiTown): void {
  marketPass(ai, t, s, 48, U.Merchant);
  // add-on: a second pass for harbours and transport ships (addon.md 8.6)
  if (ai.w.addon) marketPass(ai, t, s, HARBOUR, ShipType.Transport);
}

/**
 * One pass of `0046dd50` (4.6): only while the first market (harbour) of the town's list is
 * active, otherwise nothing at all (the want in A keeps its value). The traders handled: group
 * 51 outside buildings, then free group-0 ones, each in town-list order. No partner: group 0 only
 * (a running route goes on). Else group 51; a route whose destination is a partner is kept (any
 * origin, paused too); any other trader gets a new route to the first partner, its load cleared,
 * first run after 5 ticks.
 */
function marketPass(ai: Ai, t: Town, s: AiTown, terminal: number, unit: number): void {
  const trade = ai.w.trade;
  const first = ai.list(t, terminal)[0];
  if (!first || !first.active) return;
  trade.computerSettings(t, terminal);
  // merchants: partners on the town's island in add-on games; ships: any island (5.7)
  const island = ai.w.addon && terminal === 48 ? ai.w.islandAt(t.x, t.y) : -1;
  const partners = trade.partners(t, true, terminal, island);
  s.A[unit] = partners.length;
  const mine = (u: Entity) => u.kind === KIND_UNIT && u.town === t.id && (u.oid & 0xffff) === unit && (u.oid >>> 16) === t.race;
  const traders: Entity[] = [];
  for (const u of ai.w.entities) if (mine(u) && u.group === Grp.Economy && u.inside < 0) traders.push(u);
  for (const u of ai.w.entities) if (mine(u) && ai.free(u)) traders.push(u);
  for (const u of traders) {
    if (!u.alive) continue;
    if (!partners.length) { u.group = Grp.None; continue; }
    u.group = Grp.Economy;
    const route = trade.routeOf(u);
    if (route && partners.some(o => o.id === route.to)) continue;
    trade.startRoute(u, t.id, partners[0].id, false, 5);
    u.carryAmount = 0; u.carryGood = -1;
  }
}

// ---------------------------------------------------------------- military (0x34, 2.2)

export function runMilitary(ai: Ai, job: Job): number {
  const live = aliveTown(ai, job, 'military');
  if (!live) return 0;
  const { t, s } = live;
  const c = census(ai, t);
  let soldiers = 0;
  for (let ty = U.Archer; ty <= U.LastSoldier; ty++) soldiers += c.units[ty];
  // only while the town has a barracks (any state), soldiers or hunters; the phase only advances
  // in such runs (0.1)
  if (!c.all[B.Barracks] && !soldiers && !c.units[U.Hunter]) return 50;
  const phase = job.data[0] & 1;
  job.data[0] = phase ^ 1;
  if (phase === 0) defenceTargets(ai, t, s, c);
  else respond(ai, t, s);
  return 50;
}

/** first-run delay of every attack job made by the AI routines (`00465650`, called with 5) */
export const AI_ATTACK_DELAY = 5;

const DEFENDER_TYPES = [U.Hunter, 29, 30, 31, 32, 33, 34, 35, 36];
const ofType = (ai: Ai, t: Town, e: Entity, ty: number) =>
  e.kind === KIND_UNIT && e.town === t.id && (e.oid & 0xffff) === ty && (e.oid >>> 16) === t.race && e.alive;

/** targets and the defence group (phase 0, `0046cb20`; the outpost refill `0046cfd0` never fires) */
function defenceTargets(ai: Ai, t: Town, s: AiTown, c: Census): void {
  const w = ai.w;
  const gar = (ty: number) => w.rules.get(((t.race << 16) | ty) >>> 0)?.garrison ?? 0;
  s.B.fill(0);
  s.B[U.Archer] = c.all[B.LargeOutpost] * gar(B.LargeOutpost) + c.all[B.SmallOutpost] * gar(B.SmallOutpost);
  let b = Math.trunc(t.population / 10);
  if (c.porters > 15) b += Math.trunc((c.porters - 15) / 4);
  for (let ty = U.LastSoldier; ty >= U.Archer; ty--) {
    if (!ai.trainable(t, ty)) continue;
    const share = Math.trunc(b / 2);
    s.B[ty] += share;
    b -= share;
  }
  s.B[U.Hunter] = Math.min(6, b);
  // keep (100 - reserve) % of each target in the defence group: members are the type's group-52
  // units outside buildings (any job); missing ones come from group-0 units outside (any job);
  // extras get group 0. Group-52 units inside (a garrison) are not counted.
  for (const ty of DEFENDER_TYPES) {
    const keep = Math.trunc((s.B[ty] * (100 - s.reserve)) / 100);
    const g = w.entities.filter(e => ofType(ai, t, e, ty) && e.group === Grp.Defence && e.inside < 0);
    if (g.length < keep) {
      for (const e of w.entities) {
        if (g.length >= keep) break;
        if (ofType(ai, t, e, ty) && e.group === Grp.None && e.inside < 0) { e.group = Grp.Defence; g.push(e); }
      }
    }
    // extras leave from the front: the oldest units of the type first (`0046cb20`)
    while (g.length > keep) g.shift()!.group = Grp.None;
  }
  // The outpost refill compares occupants with the record's resident places (+0xB4), which are 0
  // for outposts: no archer is ever sent and no rand() drawn (2.2). Garrisons come only from the
  // completion requests (1.7).
}

/**
 * The target class of a unit's running attack job (its top-level job is an attack, 0x08), also of
 * a dead target or one that has left the world (its class is kept); undefined without one
 */
export function attackClass(ai: Ai, u: Entity): number | undefined {
  const j = u.job ? ai.w.sched.get(u.job) : undefined;
  return j && !j.cancelled && j.kind === 0x08 ? ai.w.combat.attackTier(j) ?? 2 : undefined;
}

/** the target of a unit's running attack job */
export function attackTarget(ai: Ai, u: Entity): Entity | undefined {
  const j = u.job ? ai.w.sched.get(u.job) : undefined;
  return j && !j.cancelled && j.kind === 0x08 ? ai.w.get(j.data[0]) : undefined;
}

/** response to intruders (phase 1, `0046d3a0`) */
function respond(ai: Ai, t: Town, s: AiTown): void {
  const w = ai.w;
  // defenders: hunters, then soldiers 29..36; per type its group-52 units outside (any job), then
  // its free group-0 units (section 0)
  const defenders: Entity[] = [];
  for (const ty of DEFENDER_TYPES) {
    for (const e of w.entities) if (ofType(ai, t, e, ty) && e.group === Grp.Defence && e.inside < 0) defenders.push(e);
    for (const e of w.entities) if (ofType(ai, t, e, ty) && ai.free(e)) defenders.push(e);
  }
  // intruders: dropped when dead or when they fail the test (no attack job: standing in the town's
  // area, not a diplomat or merchant; with an attack job: attacking an object of this town's race);
  // the rest stay in the list, and the hostile ones are sorted into three buckets by their target
  // class. One of a race at ceasefire or peace is kept, not bucketed (2.2): it counts again as
  // soon as the relation is back at war.
  const buckets: Entity[][] = [[], [], []];
  const keep: number[] = [];
  for (const id of s.intruders ?? []) {
    const e = w.get(id);
    if (!e || !e.alive || e.kind !== KIND_UNIT) continue;
    const race = e.oid >>> 16, ty = e.oid & 0xffff;
    const tg = attackTarget(ai, e);
    // `0046cf30` has no "inside a building" test: the unit's stored cell counts
    const ok = tg ? tg.kind !== KIND_NATURE && (tg.oid >>> 16) === t.race
      : ai.inTerritory(e, t) && ty !== U.Diplomat && ty !== U.Merchant;
    if (!ok) continue;
    keep.push(id);
    if (race > 2 || !ai.hostile(t.race, race)) continue;
    // filed without a validity test: one inside a building is attacked too (2.2)
    buckets[Math.min(2, w.combat.tier(e))].push(e);
  }
  s.intruders = keep;
  const k = buckets.findIndex(l => l.length > 0);
  if (k < 0) {
    s.underAttack = 0;
    // with chance 1/10 defenders outside the town's area without a job walk back to the centre
    // +-20 cells (a follow-path walk), first run after 5 + rand() mod 10 (three draws each)
    if (ai.rand() % 10 === 0) {
      for (const d of defenders) {
        if (!d.alive || d.inside >= 0 || d.job || ai.inTerritory(d, t)) continue;
        const x = t.x + (ai.rand() % 41) - 20, y = t.y + (ai.rand() % 41) - 20;
        const delay = 5 + (ai.rand() % 10);
        ai.walkToward(d, x, y, delay);
      }
    }
    return;
  }
  s.underAttack = 1;
  assignAttackers(ai, defenders, buckets[k], () => 3, k);
}

/**
 * Target assignment of the defence response (2.2): every defender in list order is handled once.
 * A defender attacking a target of a class at most the bucket's (`keepClass`) keeps it and is not
 * counted; every other one has its job cancelled, gets an attack job on the current target if the
 * attack check allows it, and is counted; after cap(target) counted defenders the next target
 * becomes current, wrapping to the first after the last, so every defender ends up attacking.
 */
export function assignAttackers(ai: Ai, units: Entity[], targets: Entity[], cap: (e: Entity) => number, keepClass: number): void {
  const w = ai.w;
  if (!targets.length) return;
  let i = 0, n = 0;
  for (const u of units) {
    const x = targets[i];
    const cls = attackClass(ai, u);
    if (cls !== undefined && cls <= keepClass) continue;
    // another job is cancelled before the attack check; a running attack job only when the new
    // attack is made, so a refused defender keeps its old target (`0046d3a0`)
    if (cls === undefined) w.logistics.cancelJob(u);
    // AI attack jobs first run 5 ticks later (`00465650` with delay 5)
    if (w.combat.mayAct(u, x)) {
      if (cls !== undefined) w.logistics.cancelJob(u);
      w.combat.startAttack(u, x, true, false, AI_ATTACK_DELAY, false);
    }
    if (++n >= cap(x)) { n = 0; i = (i + 1) % targets.length; }
  }
}

/**
 * Target assignment of the army (2.5 step 6, both tactics), members in army order, current target
 * the first of the bucket, counter 0:
 * - a member with an attack job is re-assigned (counted) when `reassign(class of its target)`
 *   says so (assault: class above the bucket's, or equal and rand() mod 10 = 0, drawn only when
 *   equal; skirmish: bucket 0 and class above 0, no draw); otherwise it keeps its target, not counted;
 * - any other member: `far(u)` true leaves it (not counted); else its job is cancelled and it is
 *   assigned (counted);
 * - "assigned": an attack job on the current target if the attack check allows it; counted
 *   whether or not it was allowed (a refused member keeps its old attack job);
 * - after `perTarget` counted members (6 - bucket, or 3) the next target becomes current, wrapping.
 */
export function assignArmy(ai: Ai, members: Entity[], targets: Entity[], perTarget: number, reassign: (cls: number) => boolean,
  far?: (u: Entity) => boolean): void {
  const w = ai.w;
  if (!targets.length) return;
  let i = 0, n = 0;
  for (const u of members) {
    const x = targets[i];
    const cur = attackTarget(ai, u);
    if (cur && w.combat.valid(cur)) {
      if (!reassign(w.combat.tier(cur))) continue;
    } else {
      if (far?.(u)) continue;
      w.logistics.cancelJob(u);
    }
    // AI attack jobs first run 5 ticks later (`00465650` with delay 5)
    if (w.combat.mayAct(u, x)) w.combat.startAttack(u, x, true, false, AI_ATTACK_DELAY, false);
    if (++n >= perTarget) { n = 0; i = (i + 1) % targets.length; }
  }
}
