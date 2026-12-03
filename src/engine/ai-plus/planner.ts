// Enhanced town planner (docs/game/enhanced-edition.md 2.6): building and training wants on the
// original's targets (ai-diplomacy-trade.md 1.4, 1.6), the wants of the economy (warehouses) and
// of expansion (outposts), the reserve and demand the economy reads, the anti-stall rules and the
// site finder (sites.ts). Runs in the town's planner job (kind 0x32, every 50 ticks) with the
// original's two phases: 0 building targets, 1 porter gang and training needs; every run then
// places at most one building and queues at most one training order.

import type { Job } from '../scheduler.ts';
import type { Entity } from '../world.ts';
import type { Town } from '../economy.ts';
import { HumanRule } from '../economy.ts';
import type { Ai } from '../ai.ts';
import type { AiTown, Census } from '../ai-town.ts';
import type { AiPlus } from './index.ts';
import type { ObjectRule } from '../../formats/odb.ts';
import { mixValue } from './mix.ts';
import {
  aliveTown, census, classicTargets, buildingTypes, unitTypes, trainOne, navalNeeds, syncList, pending,
  BUILD_PRIO, unitPrio, ESSENTIAL,
} from '../ai-town.ts';
import { Grp, U, B, KIND_UNIT, KIND_BUILDING } from '../ai-defs.ts';
import { ecoOf, FAR, IRON } from './economy.ts';
import { outpostWanted } from './expansion.ts';
import { findSite, ruleOf, houseRoom, siteWithout, territoryCells, towerSite } from './sites.ts';
import { HARBOUR, SHIPYARD } from '../naval.ts';
import { humanNeeds, humanFood, humanTargets, farmSite, NEED_TYPES } from './needs.ts';

/** the reserve while nothing is wanted (2.5: at least 6 wood and 6 stone) */
export const DEFAULT_RESERVE = [0, 6, 6, 0, 0, 0, 0, 0, 0];
/** a failed site search for a type is not repeated for this many ticks */
const BACKOFF = 300;
/** a site without progress for this many ticks is demolished (when goods and builders are there) */
const STUCK = 6000;
/** at most this many wanted types count for the demand */
const DEMAND_TYPES = 4;
/** wood the economy plans per running producer (2 per 330 ticks) */
const PRODUCER_WOOD = 4;
/** ticks between two builders borrowed by one town */
const BORROW_EVERY = 300;
/** making room (2.6): an outpost whose search failed, after this many evaluations in a row with a miss;
 *  or, after RAZE_FAILS of them, an outpost search made then that finds nothing */
const RAZE_MISSES = 3, RAZE_FAILS = 10;
/** at most one building demolished per this many ticks; a house only while the town keeps more than
 *  this many houses; a search that found nothing to tear down is repeated after this many ticks */
const RAZE_EVERY = 3000, RAZE_KEEP = 8, RAZE_RETRY = 1000;
/** making room: a building other than a house counts this many cells farther from the border point */
const RAZE_OTHER = 10;
/** never torn down to make room: town hall, school, laboratory, the training buildings (barracks,
 *  creature yard, mage tower), embassy, market, warehouses, outposts, mines, armouries, harbour, shipyard */
const RAZE_NEVER: readonly number[] = [B.TownHall, B.School, B.Lab, B.Barracks, B.CreatureYard, B.MageTower, B.Embassy, B.Market,
  B.Warehouse, B.SmallOutpost, B.LargeOutpost, B.Mine, B.Armoury, HARBOUR, SHIPYARD];
/** room for outposts (2.6, 2.7): with fewer house sites left than this an outpost is wanted, and its
 *  queue priority rises from the table's (12) to 3 (right after the school) as the room runs out;
 *  the room is counted up to this many, every ROOM_EVERY ticks */
export const ROOM_WANT = 8;
const ROOM_EVERY = 500, ROOM_TOP_PRIO = 3;
/** iron (2.5 "Iron"): a town of this many people without a mine and with less iron than IRON_LOW makes its first mine its key building */
const MINE_POP = 26, IRON_LOW = 10;
/** shares of the population the free porters must reach before A and B (gatherers, defence), then C, are trained */
const TIER1_PORTERS = 0.2, TIER2_PORTERS = 0.3;

/** per-town planner state (integers only; every field defaults on first use) */
export interface PlanTown {
  /** placeholder of the first Enhanced saves (always 0) */
  v: number;
  /** goods 0..8 asked for by the wanted buildings (first four), the open sites and the running producers */
  need: number[];
  /** goods 0..8 kept back for the next wanted building (2.5 reserve) */
  reserve: number[];
  /** target evaluations in a row in which a wanted building found no site */
  fails: number;
  /** placements without a site since the last evaluation */
  miss: number;
  /** wanted building types without a site at the last evaluation */
  wants: number;
  /** flat [site id, hp, goods still needed, goods inside, since tick]: the stuck-site rule */
  sites: number[];
  /** flat [building type, until tick]: back-off after a failed site search */
  back: number[];
  /** tick of the last builder borrowed from another town */
  borrow: number;
  /** outpost goal: x, y (-1 none) and why (0 none, 1 no sites, 2 resource, 3 size, 4 room running out) */
  goal: number[];
  /** tick of the last house demolished to make room (-RAZE_EVERY none) */
  razed: number;
  /** a builder borrowed from another town that has not moved here yet (0 none) */
  lent: number;
  /** house sites left in the territory, counted up to ROOM_WANT (-1 not counted yet), and the tick of the count */
  room: number; roomAt: number;
  /** tick of the last search for a building to tear down (making room) */
  razeTry: number;
}

export const newPlanTown = (): PlanTown => ({
  v: 0, need: [...DEFAULT_RESERVE], reserve: [...DEFAULT_RESERVE], fails: 0, miss: 0, wants: 0, sites: [], back: [], borrow: -BORROW_EVERY, goal: [-1, -1, 0], razed: -RAZE_EVERY, lent: 0,
  room: -1, roomAt: -ROOM_EVERY, razeTry: -RAZE_RETRY,
});
export function digestPlanTown(s: PlanTown, mix: (n: number) => void): void { mixValue(s, mix); }

/** the town's planner state with every field present (older Enhanced saves lack some) */
export function planOf(plus: AiPlus, town: number): PlanTown {
  const s = plus.town(town).plan;
  const d = newPlanTown();
  for (const k of Object.keys(d) as (keyof PlanTown)[]) if (s[k] === undefined || s[k] === null) (s as unknown as Record<string, unknown>)[k] = d[k];
  return s;
}

/** the planner job of an Enhanced town: its delay, or undefined for the Classic routine */
export function plannerRun(plus: AiPlus, job: Job): number | undefined {
  const ai = plus.ai;
  const live = aliveTown(ai, job, 'planner');
  if (!live) return 0;
  const { t, s } = live;
  const p = planOf(plus, t.id);
  let c = census(ai, t);
  if ((job.data[0] & 1) === 0) {
    targets(plus, t, s, p, c);
    stuckSites(ai, t, p, c);
  } else {
    porterGang(ai, t, s);
    c = census(ai, t);
    trainingNeeds(ai, t, s, c);
    borrowBuilder(ai, t, p, c);
  }
  job.data[0] = (job.data[0] + 1) & 1;
  if (placeOne(plus, t, s, p, c)) c = census(ai, t);
  trainOne(ai, t, s, c, humanHauling(ai));
  return 50;
}

/**
 * The measuring switch of the human porter rule is on (2.13 "hauling"): every free porter of
 * group 0 hauls, as in a player's town, so the computer player keeps no porter gang (2.13 "Step 2,
 * round 2"); its porters haul and become trainees like a player's.
 */
export function humanHauling(ai: Ai): boolean { return ai.w.economy.humanRule(HumanRule.Hauling); }

// ---------------------------------------------------------------- building targets

/**
 * Building targets (phase 0): the original's table (1.4, with its gate: nothing while sites exceed
 * twice the builders), then the enhanced wants: a school whenever none is complete (also in the
 * porter-shortage branch), one more warehouse when the economy wants one, one more outpost when
 * expansion wants one (2.7: the large one once researched; also when the house sites left run low,
 * the room counted every 500 ticks). The wanted types give the demand and the reserve; each wanted
 * type without a site is queued, an outpost with the priority of the room left (`outpostPrio`).
 */
function targets(plus: AiPlus, t: Town, s: AiTown, p: PlanTown, c: Census): void {
  const ai = plus.ai, w = ai.w, lg = w.logistics;
  // the misses of the placements since the last evaluation (2.6: failures drive expansion)
  p.fails = p.miss > 0 ? p.fails + 1 : 0;
  p.miss = 0;
  const tg = classicTargets(ai, t, s, c);
  if (!tg) return;
  if (w.tick - p.roomAt >= ROOM_EVERY || p.room < 0) { p.room = houseRoom(ai, t, ROOM_WANT); p.roomAt = w.tick; }
  if (c.done[B.School] === 0) tg[B.School] = Math.max(tg[B.School], 1);
  // a watchtower only while a site at the border exists (2.6 "Watchtowers"; the check draws nothing):
  // one that does not fit is never a failed search
  const wt = B.Watchtower, wst = lg.menuState(t, wt);
  if (c.all[wt] < tg[wt] + s.C[wt] && c.all[wt] === c.done[wt] && (wst === 1 || wst === 3) && !towerSite(ai, t, null)) {
    tg[wt] = c.all[wt] - s.C[wt];
    s.build = s.build.filter(q => q[0] !== wt);
  }
  const e = ecoOf(plus, t.id);
  if (e.wantWh) tg[B.Warehouse] = Math.max(tg[B.Warehouse], c.all[B.Warehouse] + 1);
  // iron comes only from mines and merchants (2.5 "Iron"): a town of MINE_POP people without a mine
  // (the original's target wants one from 26 people) whose iron is short makes it its key building
  const mineSt = lg.menuState(t, B.Mine);
  const ironMine = c.all[B.Mine] === 0 && t.population >= MINE_POP && t.stock[IRON] < IRON_LOW && (mineSt === 1 || mineSt === 3);
  if (ironMine) tg[B.Mine] = Math.max(tg[B.Mine], 1);
  // the human rules (2.13 step 2): need buildings ahead of their thresholds and farms for food,
  // each with a queue priority of its own
  const own = humanNeeds(ai) ? humanTargets(ai, t, c, tg) : null;
  // the outpost expansion wants, else the warehouse storage wants: the key building
  let expand = -1;
  if (outpostWanted(plus, t, p, c)) {
    // the large outpost once researched and its iron is in stock or the town has a completed mine
    // (iron cannot be gathered: a site placed without it could wait for good, 2.5 "Iron"); one whose
    // last search found no site gives way to the small one meanwhile (2.6: a full territory may
    // still hold the smaller footprint)
    const st = lg.menuState(t, B.LargeOutpost);
    const large = st !== 2 && st !== -1 && !resting(p, B.LargeOutpost, w.tick) && (t.stock[IRON] >= (ruleOf(ai, t, B.LargeOutpost)?.cost[IRON] ?? 0) || c.done[B.Mine] > 0);
    const ty = large ? B.LargeOutpost : B.SmallOutpost;
    tg[ty] = Math.max(tg[ty], c.all[ty] + 1);
    expand = ty;
  }
  // the wanted types without a site that the build menu offers (goods missing or not)
  const wanted: number[] = [];
  for (const ty of buildingTypes(ai, t.race)) {
    if (c.all[ty] >= tg[ty] + s.C[ty] || c.all[ty] !== c.done[ty]) continue;
    const st = lg.menuState(t, ty);
    if (st === 1 || st === 3) wanted.push(ty);
  }
  p.wants = wanted.length;
  // the key building: the wanted outpost when the build menu offers it, else a wanted warehouse
  const room = expand >= 0 && wanted.includes(expand) ? expand : e.wantWh ? B.Warehouse : -1;
  // an outpost's priority follows the room left (outpostPrio)
  const prio = outpostPrio(p.room);
  const prioOf = (ty: number) => (ty === B.SmallOutpost || ty === B.LargeOutpost ? prio : own?.get(ty) ?? BUILD_PRIO[ty] ?? 16);
  const byPrio = [...wanted].sort((a, b) => prioOf(a) - prioOf(b));
  // the building that expansion or storage waits for (an outpost for want of sites, of room or of a
  // short good, else a wanted warehouse; else the first mine of a town short of iron) is reserved
  // like the first wanted building and may be placed before its goods are in stock
  const key = room >= 0 && wanted.includes(room) && (room === B.Warehouse || p.goal[2] !== 3) ? room
    : ironMine && wanted.includes(B.Mine) && !resting(p, B.Mine, w.tick) ? B.Mine : -1;
  demand(ai, t, p, c, byPrio, key);
  // the human rules (2.13 step 2): the iron of a wanted temple is reserved and wanted from the mine
  // (an armoury runs only above the iron reserve, 2.5), and no large house takes it (below)
  if (own) keepNeedIron(ai, t, p, wanted, own);
  if (expand >= 0 && wanted.includes(expand)) makeRoom(plus, t, p, c, expand);
  // while the ground of a torn-down building waits for the outpost it was cleared for, only that
  // outpost (and a missing school) is queued, so nothing else takes the place first
  const clearing = expand >= 0 && wanted.includes(expand) && w.tick - p.razed < RAZE_EVERY;
  for (const ty of wanted) {
    if (!clearing || ty === expand || ty === B.School) queue(ai, t, s, c, ty, ty === key, ty === B.SmallOutpost || ty === B.LargeOutpost ? prio : own?.get(ty));
  }
  if (clearing) s.build = s.build.filter(r => r[0] === expand || r[0] === B.School);
}

/**
 * An outpost's queue priority (2.6 "Room for outposts"): the table's (12) while at least ROOM_WANT
 * house sites are left, then rising with every site less, to 3 (right after the school) when none
 * is left: 12 - ceil((ROOM_WANT - room) x 9 / ROOM_WANT).
 */
export function outpostPrio(room: number): number {
  const base = BUILD_PRIO[B.SmallOutpost] ?? 12;
  if (room < 0 || room >= ROOM_WANT) return base;
  const a = (ROOM_WANT - room) * (base - ROOM_TOP_PRIO);
  return base - Math.trunc((a + ROOM_WANT - 1) / ROOM_WANT);
}

/** a building type rests after a failed site search (placeOne's back-off) */
function resting(p: PlanTown, type: number, tick: number): boolean {
  for (let k = 0; k + 1 < p.back.length; k += 2) if (p.back[k] === type && p.back[k + 1] > tick) return true;
  return false;
}

/**
 * Making room (2.6, when not even an outpost fits): a town without a house site left whose wanted
 * outpost has no site at all (its search failed and placements missed for three evaluations in a
 * row, or after ten such evaluations a search made now finds nothing; and the small outpost finds
 * none either) tears down one building near the border point where the outpost is wanted (the
 * territory cell nearest to the outpost's goal) whose ground gives a site for the small outpost
 * (`siteWithout`: the site finder's own test with that building's cells free). The
 * nearest such building to the border point is taken, a building other than a house counting 10
 * cells farther (houses first); never the town hall, school, laboratory, a training building,
 * embassy, market, warehouse, outpost, mine, armoury, harbour or shipyard, nor a building with work
 * in progress (a site, or one training); a house only while the town keeps more than 8. The
 * player's demolish command; the ground takes the outpost once the rubble is carried off. At most
 * one building per 3,000 ticks; a search that found nothing is repeated after 1,000 ticks. Only for
 * an outpost: a warehouse or any other building never makes room.
 */
function makeRoom(plus: AiPlus, t: Town, p: PlanTown, c: Census, type: number): void {
  const ai = plus.ai, w = ai.w, lg = w.logistics, tick = w.tick;
  // only in a full territory (no house site left) and toward a goal
  if (p.room !== 0 || p.goal[0] < 0 || tick - p.razed < RAZE_EVERY || tick - p.razeTry < RAZE_RETRY) return;
  // the outpost's last search failed (it rests) and placements missed three evaluations in a row;
  // or ten, and a search now
  const rests = resting(p, type, tick);
  if (rests ? p.fails < RAZE_MISSES : p.fails < RAZE_FAILS || p.fails % 5 !== 0) return;
  // no site at all: neither the wanted outpost nor the small one fits anywhere
  const small = lg.menuState(t, B.SmallOutpost) === 1 || lg.menuState(t, B.SmallOutpost) === 3 ? B.SmallOutpost : -1;
  for (const ty of type === small ? [type] : [type, small]) {
    if (ty < 0 || (ty === type && rests)) continue;
    if (findSite(ai, t, ty, [p.goal[0], p.goal[1]])) return;
  }
  const r = ruleOf(ai, t, small >= 0 ? small : type);
  if (!r) return;
  p.razeTry = tick;
  const pick = roomFor(ai, t, r, p.goal[0], p.goal[1], c.done[B.House] + c.done[B.LargeHouse] > RAZE_KEEP);
  if (!pick) return;
  w.logistics.buildingAction(pick, 'demolish');
  p.razed = tick;
}

/**
 * The building to tear down for an outpost of rule r wanted toward (gx, gy) (makeRoom): the border
 * point is the territory cell nearest to the goal; candidates are the town's completed buildings
 * that may go (not RAZE_NEVER, no training under way; houses only with `houses`), nearest to the
 * border point first (others 10 cells farther, ties by id); the first whose ground gives a site.
 */
export function roomFor(ai: Ai, t: Town, r: ObjectRule, gx: number, gy: number, houses: boolean): Entity | undefined {
  const w = ai.w, m = w.size - 1;
  let px = t.x, py = t.y, pd = Infinity;
  for (const c of territoryCells(ai, t)) {
    const x = c & m, y = c >> w.bits, d = ai.dist(x, y, gx, gy);
    if (d < pd) { pd = d; px = x; py = y; }
  }
  const cands: [number, Entity][] = [];
  for (const b of w.entities) {
    if (b.kind !== KIND_BUILDING || b.town !== t.id || !b.alive || (b.oid >>> 16) !== t.race) continue;
    const ty = b.oid & 0xffff;
    if (RAZE_NEVER.includes(ty) || !b.complete || b.queue.length > 0 || b.trainProgress > 0) continue;
    const house = ty === B.House || ty === B.LargeHouse;
    if (house && !houses) continue;
    const [bx, by] = ai.cell(b);
    cands.push([ai.dist(bx, by, px, py) + (house ? 0 : RAZE_OTHER), b]);
  }
  cands.sort((a, b) => a[0] - b[0] || a[1].id - b[1].id);
  for (const [, b] of cands) if (siteWithout(ai, t, r, b)) return b;
  return undefined;
}

/**
 * The demand and the reserve (2.5): the reserve is the cost (wood, stone, iron) of the first wanted
 * building in priority order and of the key building (the outpost or warehouse the town waits
 * for), at least the school's while the town has no completed school, else at least 6 wood and 6
 * stone. The demand adds the first four wanted buildings, the key building, what the open sites
 * still need and 4 wood per running producer.
 */
function demand(ai: Ai, t: Town, p: PlanTown, c: Census, byPrio: number[], key: number): void {
  const res = [...DEFAULT_RESERVE];
  const school = ruleOf(ai, t, B.School);
  if (c.done[B.School] === 0 && school) for (let g = 1; g <= 3; g++) res[g] = Math.max(res[g], school.cost[g]);
  for (const ty of [byPrio[0] ?? -1, key]) {
    const r = ty >= 0 ? ruleOf(ai, t, ty) : undefined;
    if (r) for (let g = 1; g <= 3; g++) res[g] = Math.max(res[g], r.cost[g]);
  }
  const need = new Array<number>(9).fill(0);
  const counted = byPrio.slice(0, DEMAND_TYPES);
  if (key >= 0 && !counted.includes(key)) counted.push(key);
  for (const ty of counted) {
    const r = ruleOf(ai, t, ty);
    if (r) for (let g = 0; g < 9; g++) need[g] += r.cost[g];
  }
  for (const b of ai.w.entities) {
    if (b.kind !== KIND_BUILDING || b.town !== t.id || !b.alive) continue;
    if (!b.complete) { for (const g of b.needed) need[g]++; continue; }
    const ty = b.oid & 0xffff;
    if (b.active && (ty === B.Mine || ty === B.Armoury || ty === B.Luxury)) need[1] += PRODUCER_WOOD;
  }
  p.reserve = res;
  p.need = need;
}

/**
 * The human rules (2.13 step 2): a wanted need building's iron (the temple's 1, `dv.odb`) is kept in
 * the reserve and counted in the demand (the mine runs for it, 2.5 "Iron"), like the first wanted
 * building's.
 */
export function keepNeedIron(ai: Ai, t: Town, p: PlanTown, wanted: number[], own: Map<number, number>): void {
  for (const ty of own.keys()) {
    if (!NEED_TYPES.includes(ty) || !wanted.includes(ty)) continue;
    const iron = ruleOf(ai, t, ty)?.cost[IRON] ?? 0;
    if (!iron) continue;
    p.reserve[IRON] = Math.max(p.reserve[IRON] ?? 0, iron);
    p.need[IRON] = Math.max(p.need[IRON] ?? 0, iron);
  }
}

/**
 * Queue a build request: one per type, sorted by priority (newest first among equals) as the
 * original (1.5), with its house substitution (a large house with chance 2/3 above 20 people). The
 * build menu must allow the type with the goods in stock (menu state 1), as the original, except
 * for the school while the town has no completed school, and for the key building (`key`: the
 * outpost or warehouse the town waits for) while the town has no open site: like a player, the
 * site is placed and the goods come later (dead end 2 of ADT 1.15).
 */
function queue(ai: Ai, t: Town, s: AiTown, c: Census, type: number, key = false, prio?: number): void {
  const lg = ai.w.logistics;
  const at = s.build.findIndex(r => r[0] === type);
  if (at >= 0) {
    // an outpost's priority follows the room left (2.6): a queued request moves when it changed
    if (prio !== undefined && s.build[at][1] !== prio) {
      const [req] = s.build.splice(at, 1);
      req[1] = prio;
      const i = s.build.findIndex(r => r[1] >= prio);
      if (i < 0) s.build.push(req); else s.build.splice(i, 0, req);
    }
    return;
  }
  const st = lg.menuState(t, type);
  const early = st === 3 && ((type === B.School && c.done[B.School] === 0) || (key && c.sites === 0));
  if (st !== 1 && !early) return;
  let ty = type;
  // the human rules (2.13 step 2): no large house with the iron a wanted temple waits for
  const keep = humanNeeds(ai) ? planOf(ai.plus, t.id).reserve[IRON] ?? 0 : 0;
  if (type === B.House && lg.menuState(t, B.LargeHouse) === 1 && t.population > 20 && (!keep || t.stock[IRON] - (ruleOf(ai, t, B.LargeHouse)?.cost[IRON] ?? 0) >= keep) && ai.rand() % 3 !== 0) ty = B.LargeHouse;
  const pr = prio ?? BUILD_PRIO[ty] ?? 16;
  const i = s.build.findIndex(r => r[1] >= pr);
  const req = [ty, pr, 0, t.x, t.y];
  if (i < 0) s.build.push(req); else s.build.splice(i, 0, req);
}

// ---------------------------------------------------------------- placement

/**
 * Place at most one building (every run): only while sites do not exceed the builders (with the
 * builders queued), as the original. The first request is taken; the site finder places it
 * (warehouses toward the farther of the wood and stone the gatherers walk to, outposts toward the
 * expansion goal); no site counts a miss and the type rests for 300 ticks.
 */
function placeOne(plus: AiPlus, t: Town, s: AiTown, p: PlanTown, c: Census): boolean {
  const ai = plus.ai, w = ai.w;
  if (!s.build.length || c.sites > c.units[U.Builder] + pending(t, U.Builder)) return false;
  const [type] = s.build.shift()!;
  const tick = w.tick;
  // a type resting after a failed search counts as a miss again (no site for it yet)
  for (let k = 0; k + 1 < p.back.length; k += 2) if (p.back[k] === type && p.back[k + 1] > tick) { p.miss++; return false; }
  let goal: [number, number] | null = null;
  if (type === B.Warehouse) {
    const e = ecoOf(plus, t.id);
    const k = e.far[0] >= e.far[1] ? 0 : 1;
    if (e.far[k] > FAR) goal = [e.farAt[2 * k], e.farAt[2 * k + 1]];
  } else if ((type === B.SmallOutpost || type === B.LargeOutpost) && p.goal[0] >= 0) goal = [p.goal[0], p.goal[1]];
  // the human rules (2.13 step 2): a farm where its farmer finds the most land to plant on
  const site = type === B.Farm && humanFood(ai) ? farmSite(ai, t) ?? findSite(ai, t, type, goal) : findSite(ai, t, type, goal);
  if (!site) {
    p.miss++;
    const back: number[] = [];
    for (let k = 0; k + 1 < p.back.length; k += 2) if (p.back[k] !== type && p.back[k + 1] > tick) back.push(p.back[k], p.back[k + 1]);
    back.push(type, tick + BACKOFF);
    p.back = back;
    return false;
  }
  return !!w.logistics.placeBuilding(t, type, site[0], site[1]);
}

// ---------------------------------------------------------------- training

/**
 * Training needs (phase 1): the original's rules (1.6: the essential workers first, then for every
 * unit type the buildings it runs plus the wants A, B and C minus those there and queued, by the
 * unit priorities), with more builders: 2 from 10 people on (3 above 20), plus one for every three
 * open sites beyond two, at most 5; and a porter floor, so that training never empties the
 * town of the porters that haul and become the next trainees: the wants A and B count only while
 * the porters not promised to queued orders are at least 20 % of the population, C only from 30 %.
 */
function trainingNeeds(ai: Ai, t: Town, s: AiTown, c: Census): void {
  const w = ai.w, pl = w.economy.players[t.race]!;
  const have = (ty: number) => c.units[ty] + pending(t, ty);
  const queued = (ty: number) => s.train.some(r => r[0] === ty);
  for (const ty of ESSENTIAL[t.race] ?? ESSENTIAL[0]) {
    if (have(ty) > 0) continue;
    let pick: number = ty;
    const inv = ruleOf(ai, t, ty)?.invention ?? -1;
    if (inv >= 0 && !w.economy.researched(pl, inv) && have(U.Scholar) === 0) pick = U.Scholar;
    if (!queued(pick)) s.train.unshift([pick, 0]);
    return;
  }
  if (s.train.length && s.train[0][1] === 0) return;
  const naval = w.addon ? w.naval.planner(t.race) : null;
  if (naval && navalNeeds(ai, t, s, naval)) return;
  const P = t.population;
  const builders = Math.min(5, (P >= 10 ? 2 : 1) + (P > 20 ? 1 : 0) + Math.trunc(Math.max(0, c.sites - 2) / 3));
  // the porter floor: every trainee is a porter, and only porters haul (1.10); the gatherers and the
  // defence (A, B) are trained while the porters not yet promised to queued orders are at least a
  // fifth of the people, the offence and the rest of C (scouts, priests) from three tenths on
  let trainees = 0;
  for (const k of Object.keys(t.pending)) if (Number(k) !== U.Porter) trainees += t.pending[Number(k)] ?? 0;
  const avail = c.porters - trainees;
  const tier1 = avail >= Math.max(2, Math.ceil(P * TIER1_PORTERS)), tier2 = avail >= Math.max(4, Math.ceil(P * TIER2_PORTERS));
  // the human rules (2.13 step 2): operators only for completed buildings (an operator trained for a
  // site waits outside it as a porter lost to hauling; with the need buildings and farms placed
  // ahead, small towns trained their haulers away and the sites waited for goods in stock)
  const ops = humanNeeds(ai) ? operatorsOfCompleted(ai, t) : c.opBld;
  for (const ty of unitTypes(ai, t.race)) {
    // the buildings' operators, the builders, the ships the naval planner claims and the founder
    // (expansion) always; then A and B; then C
    let goal = ops[ty] + (naval?.claim[ty] ?? 0) + (ty === U.Builder ? builders : 0) + (ty === U.Founder ? s.C[ty] : 0);
    if (tier1) goal += s.A[ty] + s.B[ty];
    if (tier2 && ty !== U.Founder) goal += s.C[ty];
    const want = goal - pending(t, ty) - c.units[ty];
    if (want <= 0 || queued(ty)) continue;
    const prio = unitPrio(ty);
    const i = s.train.findIndex(r => r[1] >= prio);
    if (i < 0) s.train.push([ty, prio]); else s.train.splice(i, 0, [ty, prio]);
  }
}

/** per unit type: the town's completed buildings whose operator it is (the census's `opBld` counts sites too) */
export function operatorsOfCompleted(ai: Ai, t: Town): number[] {
  const W = ai.w.typeWidth, out = new Array<number>(W).fill(0);
  for (const e of ai.w.entities) {
    if (e.kind !== KIND_BUILDING || e.town !== t.id || !e.alive || !e.complete || (e.oid >>> 16) !== t.race) continue;
    const op = ai.w.rules.get(e.oid)?.operator ?? -1;
    if (op >= 0 && op < W) out[op]++;
  }
  return out;
}

/**
 * The porter gang (2.5 "Porters"): the original's size (1.10: 2 below 6 porters, else up to 10)
 * grows with the transport backlog, one gang porter per 3 open transport requests, at most 30 and
 * at most the porters less a quarter (at least 2) kept free for training; free porters join, but
 * n / 4 + 1 stay outside as in the original; a surplus leaves from the front.
 */
function porterGang(ai: Ai, t: Town, s: AiTown): void {
  const w = ai.w;
  const gang = (s.porters ??= []);
  syncList(ai, t, gang, U.Porter, Grp.Porters);
  for (let k = gang.length - 1; k >= 0; k--) if (!w.get(gang[k])?.alive) gang.splice(k, 1);
  // the human porter rule (2.13 "Step 2, round 2"): no gang; members go back to group 0, where the
  // free porters haul (logistics `haulGroup`) and are the trainees
  if (humanHauling(ai)) {
    while (gang.length) { const e = w.get(gang.shift()!); if (e) e.group = Grp.None; }
    return;
  }
  const free: Entity[] = [];
  let n0 = 0;
  for (const e of w.entities) {
    if (e.kind !== KIND_UNIT || e.town !== t.id || (e.oid & 0xffff) !== U.Porter || (e.oid >>> 16) !== t.race || !e.alive) continue;
    n0++;
    if (ai.free(e)) free.push(e);
  }
  const classic = n0 < 6 ? 2 : Math.min(10, n0 >> 1);
  let backlog = 0;
  for (const l of t.lists) backlog += l.length;
  const n = Math.max(classic, Math.min(30, Math.ceil(backlog / 3), n0 - Math.max(2, n0 >> 2)));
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
  while (gang.length > n) { const e = w.get(gang.shift()!); if (e) e.group = Grp.None; }
}

// ---------------------------------------------------------------- anti-stall rules (2.6, fixes S6)

/**
 * A town with open sites and no builder (none living, none queued) gets one from another town of
 * the nation that has at least two (or one and no site of its own): a free builder there is
 * ordered onto the first site (the player's right-click order). Finishing a site does not move
 * him (he does not enter it), so once idle he is ordered into a building of this town he may
 * enter, which moves him here (resettling, economy.md 3.4); a town without such a building gets
 * him onto its next site instead. At most once per 300 ticks, one lent builder at a time.
 */
function borrowBuilder(ai: Ai, t: Town, p: PlanTown, c: Census): void {
  const w = ai.w, eco = w.economy;
  // the builder lent earlier: once idle, he is ordered into a building of this town where he may
  // enter (not a residence, a training building or an outpost) and so moves here; without such
  // a building, onto the next site
  const lent = p.lent ? w.get(p.lent) : undefined;
  if (lent && (!lent.alive || lent.town === t.id || (lent.oid & 0xffff) !== U.Builder || (lent.oid >>> 16) !== t.race)) p.lent = 0;
  else if (lent && lent.job === 0 && lent.inside < 0 && !lent.path) {
    const home = moveTarget(ai, t);
    const next = home ?? firstSite(ai, t);
    if (next) { w.logistics.order([lent], next); return; }
  }
  if (!c.sites || c.units[U.Builder] + pending(t, U.Builder) > 0 || w.tick - p.borrow < BORROW_EVERY || p.lent) return;
  const site = firstSite(ai, t);
  if (!site) return;
  const pl = eco.players[t.race];
  if (!pl) return;
  for (const id of pl.towns) {
    const o = eco.towns[id];
    if (!o || !o.alive || o.id === t.id || !ai.town(o.id)) continue;
    let n = 0, sites = 0, pick: Entity | undefined;
    for (const e of w.entities) {
      if (e.town !== o.id || !e.alive || (e.oid >>> 16) !== o.race) continue;
      if (e.kind === KIND_BUILDING && !e.complete) sites++;
      if (e.kind !== KIND_UNIT || (e.oid & 0xffff) !== U.Builder) continue;
      n++;
      if (!pick && ai.free(e) && e.inside < 0) pick = e;
    }
    if (!pick || (n < 2 && sites > 0)) continue;
    w.logistics.order([pick], site);
    p.borrow = w.tick;
    p.lent = pick.id;
    return;
  }
}

/** a completed building of the town a unit may enter and leave again (no residence, training building or outpost): entering it resettles (economy.md 3.4) */
function moveTarget(ai: Ai, t: Town): Entity | undefined {
  for (const e of ai.w.entities) {
    if (e.kind !== KIND_BUILDING || e.town !== t.id || !e.alive || !e.complete || (e.oid >>> 16) !== t.race) continue;
    const r = ai.w.rules.get(e.oid);
    if (r && r.residents === 0 && r.cls !== 5 && r.cls !== 6) return e;
  }
  return undefined;
}

function firstSite(ai: Ai, t: Town): Entity | undefined {
  for (const e of ai.w.entities) if (e.kind === KIND_BUILDING && e.town === t.id && e.alive && !e.complete && (e.oid >>> 16) === t.race) return e;
  return undefined;
}

/**
 * Stuck sites (phase 0): a site whose hit points, goods still needed and goods delivered have not
 * changed for 6,000 ticks while the town has a builder and every good it still needs in stock
 * (so neither builders nor goods are what it waits for: it cannot be reached) is demolished (the
 * player's command); the targets queue it again and the site finder puts it elsewhere. So is one
 * that still needs iron while the town has none and no completed mine (2.5 "Iron"): the targets
 * then take the small outpost, a house, or wait until the iron is in stock.
 */
function stuckSites(ai: Ai, t: Town, p: PlanTown, c: Census): void {
  const w = ai.w, tick = w.tick;
  const old = new Map<number, number[]>();
  for (let k = 0; k + 4 < p.sites.length; k += 5) old.set(p.sites[k], p.sites.slice(k + 1, k + 5));
  const next: number[] = [];
  for (const b of w.entities) {
    if (b.kind !== KIND_BUILDING || b.town !== t.id || !b.alive || b.complete || (b.oid >>> 16) !== t.race) continue;
    const local = b.local.reduce((a, v) => a + v, 0);
    const o = old.get(b.id);
    if (!o || o[0] !== b.hp || o[1] !== b.needed.length || o[2] !== local) { next.push(b.id, b.hp, b.needed.length, local, tick); continue; }
    const goodsThere = b.needed.every(g => t.stock[g] > 0);
    // a site that waits for iron in a town with no iron and no mine waits for good (iron cannot be
    // gathered, 2.5 "Iron"; e.g. a large outpost of an older save, placed while the conversion ran)
    const noIron = b.needed.includes(IRON) && t.stock[IRON] === 0 && c.done[B.Mine] === 0;
    if (tick - o[3] >= STUCK && ((goodsThere && c.units[U.Builder] > 0) || noIron) && (b.oid & 0xffff) !== B.TownHall) {
      w.logistics.buildingAction(b, 'demolish');
      p.miss++;
      continue;
    }
    next.push(b.id, o[0], o[1], o[2], o[3]);
  }
  p.sites = next;
}
