// Enhanced town planner (docs/game/enhanced-edition.md 2.6): building and training wants on the
// original's targets (ai-diplomacy-trade.md 1.4, 1.6), the wants of the economy (warehouses) and
// of expansion (outposts), the reserve and demand the economy reads, the anti-stall rules and the
// site finder (sites.ts). Runs in the town's planner job (kind 0x32, every 50 ticks) with the
// original's two phases: 0 building targets, 1 porter gang and training needs; every run then
// places at most one building and queues at most one training order.

import type { Job } from '../scheduler.ts';
import type { Entity } from '../world.ts';
import type { Town } from '../economy.ts';
import type { Ai } from '../ai.ts';
import type { AiTown, Census } from '../ai-town.ts';
import type { AiPlus } from './index.ts';
import { mixValue } from './mix.ts';
import {
  aliveTown, census, classicTargets, buildingTypes, unitTypes, trainOne, navalNeeds, syncList, pending,
  BUILD_PRIO, unitPrio, ESSENTIAL,
} from '../ai-town.ts';
import { Grp, U, B, KIND_UNIT, KIND_BUILDING } from '../ai-defs.ts';
import { ecoOf, FAR } from './economy.ts';
import { outpostWanted } from './expansion.ts';
import { findSite, ruleOf } from './sites.ts';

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
/** a town whose wanted buildings found no site for this many evaluations in a row may make room */
const RAZE_FAILS = 10;
/** at most one house demolished per this many ticks, and only while the town keeps this many houses */
const RAZE_EVERY = 3000, RAZE_KEEP = 8;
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
  /** outpost goal: x, y (-1 none) and why (0 none, 1 no sites, 2 resource, 3 size) */
  goal: number[];
  /** tick of the last house demolished to make room (-RAZE_EVERY none) */
  razed: number;
  /** a builder borrowed from another town that has not moved here yet (0 none) */
  lent: number;
}

export const newPlanTown = (): PlanTown => ({
  v: 0, need: [...DEFAULT_RESERVE], reserve: [...DEFAULT_RESERVE], fails: 0, miss: 0, wants: 0, sites: [], back: [], borrow: -BORROW_EVERY, goal: [-1, -1, 0], razed: -RAZE_EVERY, lent: 0,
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
  trainOne(ai, t, s, c);
  return 50;
}

// ---------------------------------------------------------------- building targets

/**
 * Building targets (phase 0): the original's table (1.4, with its gate: nothing while sites exceed
 * twice the builders), then the enhanced wants: a school whenever none is complete (also in the
 * porter-shortage branch), one more warehouse when the economy wants one, one more outpost when
 * expansion wants one (2.7: the large one once researched). The wanted types give the demand and
 * the reserve; each wanted type without a site is queued.
 */
function targets(plus: AiPlus, t: Town, s: AiTown, p: PlanTown, c: Census): void {
  const ai = plus.ai, w = ai.w, lg = w.logistics;
  // the misses of the placements since the last evaluation (2.6: failures drive expansion)
  p.fails = p.miss > 0 ? p.fails + 1 : 0;
  p.miss = 0;
  const tg = classicTargets(ai, t, s, c);
  if (!tg) return;
  if (c.done[B.School] === 0) tg[B.School] = Math.max(tg[B.School], 1);
  const e = ecoOf(plus, t.id);
  if (e.wantWh) tg[B.Warehouse] = Math.max(tg[B.Warehouse], c.all[B.Warehouse] + 1);
  let room = -1;
  if (outpostWanted(plus, t, p, c)) {
    const large = lg.menuState(t, B.LargeOutpost) !== 2 && lg.menuState(t, B.LargeOutpost) !== -1;
    const ty = large ? B.LargeOutpost : B.SmallOutpost;
    tg[ty] = Math.max(tg[ty], c.all[ty] + 1);
    room = ty;
  } else if (e.wantWh) room = B.Warehouse;
  // the wanted types without a site that the build menu offers (goods missing or not)
  const wanted: number[] = [];
  for (const ty of buildingTypes(ai, t.race)) {
    if (c.all[ty] >= tg[ty] + s.C[ty] || c.all[ty] !== c.done[ty]) continue;
    const st = lg.menuState(t, ty);
    if (st === 1 || st === 3) wanted.push(ty);
  }
  p.wants = wanted.length;
  const byPrio = [...wanted].sort((a, b) => (BUILD_PRIO[a] ?? 16) - (BUILD_PRIO[b] ?? 16));
  // the building that expansion or storage waits for (an outpost for want of sites or of a short
  // good, else a wanted warehouse) is reserved like the first wanted building and may be placed
  // before its goods are in stock
  const key = room >= 0 && wanted.includes(room) && (room === B.Warehouse || p.goal[2] !== 3) ? room : -1;
  demand(ai, t, p, c, byPrio, key);
  // while the ground of a torn-down house waits for the building it was cleared for, only that
  // building (and a missing school) is queued, so nothing else takes the place first
  const clearing = room >= 0 && wanted.includes(room) && w.tick - p.razed < RAZE_EVERY;
  for (const ty of wanted) if (!clearing || ty === room || ty === B.School) queue(ai, t, s, c, ty, ty === key);
  if (clearing) s.build = s.build.filter(r => r[0] === room || r[0] === B.School);
  if (room >= 0 && wanted.includes(room)) makeRoom(plus, t, p, c, room);
}

/**
 * Making room (2.6, when the territory is full): a town whose wanted buildings found no site for
 * 10 evaluations in a row, and whose outpost (else its wanted warehouse) found none either, tears
 * down one completed house at least as large as that building (the player's demolish command),
 * the one nearest to the outpost's goal (the warehouse's resource, else the town centre); its
 * ground takes the building once the rubble is carried off (a house's own ring of free cells is
 * kept free by every placement). At most one house per 3,000 ticks, and only while the town has
 * more than 8 houses; the residents are rehoused as usual.
 */
function makeRoom(plus: AiPlus, t: Town, p: PlanTown, c: Census, type: number): void {
  const ai = plus.ai, w = ai.w, tick = w.tick;
  if (p.fails < RAZE_FAILS || tick - p.razed < RAZE_EVERY || c.done[B.House] + c.done[B.LargeHouse] <= RAZE_KEEP) return;
  const r = ruleOf(ai, t, type);
  if (!r) return;
  let gx = t.x, gy = t.y;
  if ((type === B.SmallOutpost || type === B.LargeOutpost) && p.goal[0] >= 0) [gx, gy] = [p.goal[0], p.goal[1]];
  else if (type === B.Warehouse) {
    const e = ecoOf(plus, t.id), k = e.far[0] >= e.far[1] ? 0 : 1;
    if (e.far[k] > FAR) [gx, gy] = [e.farAt[2 * k], e.farAt[2 * k + 1]];
  }
  // only when the building itself has no site (resting after a failed search, or searched now
  // every fifth evaluation)
  let resting = false;
  for (let k = 0; k + 1 < p.back.length; k += 2) if (p.back[k] === type && p.back[k + 1] > tick) resting = true;
  if (!resting && (p.fails % 5 !== 0 || findSite(ai, t, type, [gx, gy]))) return;
  let pick: Entity | undefined, pd = Infinity;
  for (const b of w.entities) {
    if (b.kind !== KIND_BUILDING || b.town !== t.id || !b.alive || !b.complete || (b.oid >>> 16) !== t.race) continue;
    const ty = b.oid & 0xffff;
    if (ty !== B.House && ty !== B.LargeHouse) continue;
    const hr = w.rules.get(b.oid);
    if (!hr || hr.sizeX < r.sizeX || hr.sizeY < r.sizeY) continue;
    const [bx, by] = ai.cell(b);
    const d = ai.dist(bx, by, gx, gy);
    if (d < pd) { pd = d; pick = b; }
  }
  if (!pick) return;
  w.logistics.buildingAction(pick, 'demolish');
  p.razed = tick;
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
 * Queue a build request: one per type, sorted by priority (newest first among equals) as the
 * original (1.5), with its house substitution (a large house with chance 2/3 above 20 people). The
 * build menu must allow the type with the goods in stock (menu state 1), as the original, except
 * for the school while the town has no completed school, and for the key building (`key`: the
 * outpost or warehouse the town waits for) while the town has no open site: like a player, the
 * site is placed and the goods come later (dead end 2 of ADT 1.15).
 */
function queue(ai: Ai, t: Town, s: AiTown, c: Census, type: number, key = false): void {
  const lg = ai.w.logistics;
  if (s.build.some(r => r[0] === type)) return;
  const st = lg.menuState(t, type);
  const early = st === 3 && ((type === B.School && c.done[B.School] === 0) || (key && c.sites === 0));
  if (st !== 1 && !early) return;
  let ty = type;
  if (type === B.House && lg.menuState(t, B.LargeHouse) === 1 && t.population > 20 && ai.rand() % 3 !== 0) ty = B.LargeHouse;
  const prio = BUILD_PRIO[ty] ?? 16;
  const i = s.build.findIndex(r => r[1] >= prio);
  const req = [ty, prio, 0, t.x, t.y];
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
  const site = findSite(ai, t, type, goal);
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
  for (const ty of unitTypes(ai, t.race)) {
    // the buildings' operators, the builders, the ships the naval planner claims and the founder
    // (expansion) always; then A and B; then C
    let goal = c.opBld[ty] + (naval?.claim[ty] ?? 0) + (ty === U.Builder ? builders : 0) + (ty === U.Founder ? s.C[ty] : 0);
    if (tier1) goal += s.A[ty] + s.B[ty];
    if (tier2 && ty !== U.Founder) goal += s.C[ty];
    const want = goal - pending(t, ty) - c.units[ty];
    if (want <= 0 || queued(ty)) continue;
    const prio = unitPrio(ty);
    const i = s.train.findIndex(r => r[1] >= prio);
    if (i < 0) s.train.push([ty, prio]); else s.train.splice(i, 0, [ty, prio]);
  }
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
 * player's command); the targets queue it again and the site finder puts it elsewhere.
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
    if (tick - o[3] >= STUCK && goodsThere && c.units[U.Builder] > 0 && (b.oid & 0xffff) !== B.TownHall) {
      w.logistics.buildingAction(b, 'demolish');
      p.miss++;
      continue;
    }
    next.push(b.id, o[0], o[1], o[2], o[3]);
  }
  p.sites = next;
}
