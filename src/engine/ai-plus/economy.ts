// Enhanced town economy (docs/game/enhanced-edition.md 2.5): reserves, producer control,
// gatherers without range limit, storage wants, garrisons, research re-scan. Runs in the town's
// economy job (kind 0x33, every 50 ticks) in three phases like the original (ai-diplomacy-trade.md
// 1.8): 0 producers, gathering and free goods, sliders, research re-scan, garrisons; 1 ledger and
// gang sizes; 2 market settings and merchants (the Classic routine).
//
// Everything acts through the player's tools: producers are deactivated with the building's
// `DEAKTIVIEREN` command (the operator walks out) and reactivated by ordering a unit of the
// operator type in (the right-click order) or by a worker request; gatherers get the harvest
// order. The original's computer-player rules of ADT 1.14 stay (the wood, stone and food gifts,
// free imports, gang porters), except the wood-to-iron conversion: the Enhanced computer player
// gets its iron from mines and merchants like a player (maintainer decision 2026-12-03, 2.5).

import type { Job } from '../scheduler.ts';
import type { Entity } from '../world.ts';
import type { Town } from '../economy.ts';
import { HumanRule } from '../economy.ts';
import type { Ai } from '../ai.ts';
import type { AiTown } from '../ai-town.ts';
import type { AiPlus } from './index.ts';
import { mixValue } from './mix.ts';
import { aliveTown, gangIds, gangOf, resize, sliders, markets, haulers, GANG_FACTOR, HAUL_MIN } from '../ai-town.ts';
import { Grp, U, B, KIND_UNIT, KIND_BUILDING, KIND_NATURE } from '../ai-defs.ts';
import { LJ, HV, NC, BJ } from '../logistics.ts';
import { ShipType, HARBOUR, SHIPYARD, NJ } from '../naval.ts';
import { planOf, humanHauling, DEFAULT_RESERVE } from './planner.ts';
import { researchRescan } from './expansion.ts';
import { ruleOf } from './sites.ts';
import { humanFood, humanPickers, humanRepairs, humanLuxDeliver, humanMotivation, cropRing, cropPickers, foodGangs, foodMarket, luxWanted, foodGoal, motivationPlan } from './needs.ts';
import { milTown } from './military.ts';

export const CROP = 0, WOOD = 1, STONE = 2, IRON = 3, FOOD = 4, WEAPONS = 5;
const GOODS = 9;
/** a gatherer gang may not exceed population / GANG_SHARE (at least the race's base) */
const GANG_SHARE = 5;
/** wood (stone) of unmet demand per extra gatherer */
const DEMAND_PER_GATHERER = 10;
/** 150-tick checks within 3 of the capacity before a full store counts (3,000 ticks) */
const FULL_CHECKS = 20;
/** gatherers walking farther than this from every store make the town want a warehouse or an outpost */
export const FAR = 25;
/** food gatherers (hunters, bush porters) stay within this distance of a store */
const FOOD_RANGE = 40;
/** harvesters per object: a tree is felled by one, a stone or rubble worked by two */
const PER_TREE = 1, PER_STONE = 2, PER_ANIMAL = 1, PER_BUSH = 1;
/** at most this many objects are remembered as unreachable */
const BAD_MAX = 32;

/** per-town economy state (integers only; every field defaults on first use, 2.5) */
export interface EcoTown {
  /** placeholder of the first Enhanced saves (always 0) */
  v: number;
  /** per good 0..8: 150-tick checks in a row with the stock within 3 of the capacity */
  full: number[];
  /** wood, stone: distance of the nearest usable object from the nearest store at the last search (-1 none) */
  far: number[];
  /** wood x, wood y, stone x, stone y: the cell of that object */
  farAt: number[];
  /** producers this economy deactivated (building ids) */
  paused: number[];
  /** flat [member, object, amount]: the harvest hand-outs of the last gathering run */
  tried: number[];
  /** objects a gatherer could not reach (FIFO) */
  bad: number[];
  /** tick of the last research re-scan (2.8) */
  scan: number;
  /** 1 while the town wants one more warehouse (a needed good at capacity, or gatherers walking far) */
  wantWh: number;
}

export const newEcoTown = (): EcoTown => ({ v: 0, full: [], far: [-1, -1], farAt: [0, 0, 0, 0], paused: [], tried: [], bad: [], scan: 0, wantWh: 0 });
export function digestEcoTown(s: EcoTown, mix: (n: number) => void): void { mixValue(s, mix); }

/** the town's economy state with every field present (older Enhanced saves lack some) */
export function ecoOf(plus: AiPlus, town: number): EcoTown {
  const s = plus.town(town).eco;
  const d = newEcoTown();
  for (const k of Object.keys(d) as (keyof EcoTown)[]) if (s[k] === undefined || s[k] === null) (s as unknown as Record<string, unknown>)[k] = d[k];
  return s;
}

/** the economy job of an Enhanced town: its delay, or undefined for the Classic routine */
export function economyRun(plus: AiPlus, job: Job): number | undefined {
  const ai = plus.ai;
  const live = aliveTown(ai, job, 'economy');
  if (!live) return 0;
  const { t, s } = live;
  // Gold: skipped while the town has no storage capacity (addon.md 10.4)
  if (ai.w.gold.aiCapacitySkip && t.capacity === 0) return 50;
  const e = ecoOf(plus, t.id);
  const phase = job.data[0] % 3;
  // the human rules (2.13 step 2, round 3): crops carried by the crop pickers and wood carried by the
  // woodcutters go straight to a luxury works that asks for it (every run: a carry lasts only a few
  // dozen ticks)
  if (humanLuxDeliver(ai)) toWorks(ai, t, s);
  if (phase === 0) {
    producers(plus, t, s, e);
    gather(plus, t, s, e);
    // the human rules (2.13 step 2): the crop conversion ring for food; round 3: repairs
    if (humanFood(ai)) cropRing(plus, t);
    if (humanRepairs(ai)) repairs(plus, t);
    sliders(ai, t);
    // round 5: the motivation slider from the treasury above the training floor
    if (humanMotivation(ai)) motivation(ai, t);
    researchRescan(plus, t, e);
    garrisons(ai, t);
  } else if (phase === 1) {
    ledger(plus, t, e);
    gangs(plus, t, s, e);
  } else {
    markets(ai, t, s);
    // the human rules (2.13 step 2): no food sold below the town's food goal
    if (humanFood(ai)) foodMarket(ai, t);
  }
  job.data[0] = (phase + 1) % 3;
  return 50;
}

/**
 * The motivation slider of the human rules (2.13 "Step 2, round 5"; every 150 ticks, after the
 * original's `sliders`, which set it to 0 and give research the surplus after the upkeep): the
 * town's percent from the nation's plan (`motivationPlan`: towns the bonus lifts to 80, the cheapest
 * first, while the treasury above the training floor pays it), and the research slider lowered by
 * the same percent, so that motivation and research together spend no more than the surplus the
 * original's rule gives research alone (the settlement pays the motivation first, economy.md 4.3).
 */
function motivation(ai: Ai, t: Town): void {
  const pct = motivationPlan(ai, t.race).get(t.id) ?? 0;
  t.motivationPct = pct;
  if (pct > 0) t.researchPct = Math.max(0, t.researchPct - pct);
}

// ---------------------------------------------------------------- town objects

/** the town's own buildings of a type (any state), creation order */
function buildings(ai: Ai, t: Town, type: number): Entity[] {
  const out: Entity[] = [];
  for (const e of ai.w.entities) if (e.kind === KIND_BUILDING && e.town === t.id && e.alive && (e.oid & 0xffff) === type && (e.oid >>> 16) === t.race) out.push(e);
  return out;
}

/** the cells of the town's stores: its town hall and its completed warehouses (units-and-jobs.md 4.3) */
export function storeCells(ai: Ai, t: Town): [number, number][] {
  const out: [number, number][] = [];
  for (const e of ai.w.entities) {
    if (e.kind !== KIND_BUILDING || e.town !== t.id || !e.alive) continue;
    const ty = e.oid & 0xffff;
    if (ty === B.TownHall || (ty === B.Warehouse && e.complete)) out.push(ai.cell(e));
  }
  if (!out.length) out.push([t.x, t.y]);
  return out;
}

/** the reserve of a good (2.5): what the next wanted building needs */
export function reserveOf(plus: AiPlus, t: Town, good: number): number {
  const r = planOf(plus, t.id).reserve;
  return r[good] ?? DEFAULT_RESERVE[good] ?? 0;
}

/** iron the town wants in stock: the wanted buildings' iron plus a working stock for the armoury */
function ironTarget(plus: AiPlus, t: Town, armoury: boolean): number {
  const need = planOf(plus, t.id).need[IRON] ?? 0;
  return Math.min(t.capacity - 5, 10 + need + (armoury ? 6 : 0));
}

/**
 * Weapons the military wants: the weapons of the soldiers wanted (B + C) beyond those there and
 * queued, plus those of the queued ones; and at least three times the dearest weapon cost of a
 * researched soldier type whose training building the town has completed. The floor matters:
 * a soldier type counts as trainable only with its weapons in stock (`Ai.trainable`), so without
 * it the wants never name a weapon soldier once the start weapons are used, and the armoury
 * would rest for good (measured: only archers from tick 40,000 on).
 */
function weaponsWanted(ai: Ai, t: Town, s: AiTown): number {
  const w = ai.w, eco = w.economy, p = eco.players[t.race];
  const units = new Array<number>(w.typeWidth).fill(0);
  const built = new Set<number>();
  for (const e of w.entities) {
    if (e.town !== t.id || !e.alive || (e.oid >>> 16) !== t.race) continue;
    if (e.kind === KIND_UNIT) units[e.oid & 0xffff]++;
    else if (e.kind === KIND_BUILDING && e.complete) built.add(e.oid & 0xffff);
  }
  let n = 0, floor = 0;
  for (let ty = U.Archer; ty <= U.LastSoldier; ty++) {
    const r = ruleOf(ai, t, ty), cost = r?.cost[WEAPONS] ?? 0;
    if (!r || !cost) continue;
    const pend = t.pending[ty] ?? 0;
    n += (Math.max(0, (s.B[ty] ?? 0) + (s.C[ty] ?? 0) - units[ty] - pend) + pend) * cost;
    if (p && built.has(r.madeAt) && !p.disabled.includes(ty) && (r.invention < 0 || eco.researched(p, r.invention))) floor = Math.max(floor, 3 * cost);
  }
  return Math.min(t.capacity - 5, Math.max(n, floor));
}

// ---------------------------------------------------------------- producers (2.5, fixes S1)

/**
 * Producer control (every 150 ticks): a mine runs while iron is below capacity - 5 and below what
 * the town wants and wood is above the reserve; an armoury while weapons are below what the
 * military wants and its inputs are above the reserve; a luxury works while luxury is below 20
 * and wood is above the reserve (under the human happiness rule, while the town's own luxury is
 * wanted, `luxWanted`: while any wood is in stock). Otherwise the building is deactivated (the player's command:
 * its operator walks out). A paused producer is reactivated, by ordering a unit of the operator
 * type in, once wood covers the reserve plus 4 plus up to 10 of the wood the building still has
 * requested (its old requests are served first when it is active again, units-and-jobs.md 8.2).
 */
function producers(plus: AiPlus, t: Town, s: AiTown, e: EcoTown): void {
  const ai = plus.ai, w = ai.w, lg = w.logistics, cap = t.capacity;
  e.paused = e.paused.filter(id => { const b = w.get(id); return !!b && b.alive && !b.active; });
  const armouries = buildings(ai, t, B.Armoury);
  const armouryOn = armouries.some(b => b.active);
  const resW = reserveOf(plus, t, WOOD), resI = reserveOf(plus, t, IRON);
  const wood = t.stock[WOOD];
  // the human rules (2.13 step 2, round 2): while the town's own luxury is wanted, its luxury works
  // run regardless of the wood reserve (a run takes 1 wood)
  const ownLux = luxWanted(ai, t);
  for (const ty of [B.Mine, B.Armoury, B.Luxury]) {
    for (const b of ty === B.Armoury ? armouries : buildings(ai, t, ty)) {
      if (!b.complete) continue;
      const r = w.rules.get(b.oid);
      if (!r || r.operator < 0) continue;
      const backlog = Math.min(10, b.needed.filter(g => g === WOOD).length);
      const woodOk = b.active ? wood > resW : wood >= resW + 4 + backlog;
      let run: boolean;
      if (ty === B.Mine) run = t.stock[IRON] < cap - 5 && t.stock[IRON] < ironTarget(plus, t, armouryOn) && woodOk;
      else if (ty === B.Armoury) run = t.stock[WEAPONS] < weaponsWanted(ai, t, s) && woodOk && t.stock[IRON] > resI;
      else run = t.stock[r.product] < 20 && (ownLux ? (b.active ? wood > 0 : wood > backlog) : woodOk);
      if (b.active && !run) {
        lg.buildingAction(b, 'deactivate');
        if (!e.paused.includes(b.id)) e.paused.push(b.id);
      } else if (!b.active && run && e.paused.includes(b.id)) reactivate(ai, t, s, b, r.operator);
    }
  }
}

/**
 * A paused producer gets its operator back: a free unit of the operator type (nearest), else a
 * gatherer of that type taken out of its gang, ordered into the building; none: a worker request
 * (the dispatcher sends the next free one; the planner trains one, the building counts in the
 * unit demand).
 */
function reactivate(ai: Ai, t: Town, s: AiTown, b: Entity, op: number): void {
  const w = ai.w, lg = w.logistics;
  // somebody is already on the way in (an order of an earlier run, or the dispatcher's go-to)
  for (const u of w.entities) {
    if (u.kind !== KIND_UNIT || u.town !== t.id || !u.alive || (u.oid & 0xffff) !== op || !u.job) continue;
    const j = w.sched.get(u.job);
    if (j && !j.cancelled && j.kind === LJ.Answer && j.data[1] === b.id) return;
  }
  if (t.workerReqs.some(([ty, id]) => ty === op && id === b.id)) return;
  const [bx, by] = ai.cell(b);
  let pick: Entity | undefined, pd = Infinity;
  for (const u of w.entities) {
    if (u.kind !== KIND_UNIT || u.town !== t.id || (u.oid & 0xffff) !== op || (u.oid >>> 16) !== t.race || !ai.free(u) || u.inside >= 0 || u.carryAmount > 0) continue;
    const d = ai.distTo(u, bx, by);
    if (d < pd) { pd = d; pick = u; }
  }
  if (!pick) {
    // a gatherer of the type, the newest member of its gang first
    const g = (s.gangs ?? {})[op] ?? [];
    for (let k = g.length - 1; k >= 0 && !pick; k--) {
      const u = w.get(g[k]);
      if (u && u.alive && u.inside < 0 && u.carryAmount === 0) pick = u;
    }
  }
  if (!pick) { lg.requestWorker(t, op, b.id); return; }
  pick.group = Grp.None;
  lg.order([pick], b);
}

// ---------------------------------------------------------------- repairs (2.13 step 2, round 3)

/** at most this many builders of a town repair at once; the others build (expansion first) */
const REPAIR_MAX = 1;
/** while the town is under attack, one more for a damaged tower, outpost or town hall */
const REPAIR_MAX_ATTACK = 2;
/** a building is repaired below this share of its hit points (percent) */
const REPAIR_BELOW = 75;
/** a tower, outpost or town hall of a town under attack is repaired below this share (percent) */
const REPAIR_DEFENCE_BELOW = 95;
/** no repair starts below this much gold (a repair tick costs 1 coin for 20 hit points) */
const REPAIR_GOLD = 50;
/** the defence the repairs look after first while the town is under attack */
const DEFENCE: readonly number[] = [B.Watchtower, B.SmallOutpost, B.LargeOutpost, B.TownHall];

/**
 * Repairs (every 150 ticks, the human rules of 2.13 "Step 2, round 3"): the player's repair, a
 * builder ordered onto a damaged building of his town (`units-and-jobs.md` 3.2, 6.4: 20 hit points
 * for 1 coin per repair tick, until the building is whole or the money is gone). Expansion first:
 * no repair starts while a site of the town waits for a builder, and a builder repairing something
 * other than the defence of a town under attack is sent to such a site; otherwise at most
 * REPAIR_MAX builders repair at once (REPAIR_MAX_ATTACK while the town is under attack, the
 * further one only for its defence), each started from a free builder, the nearest to the
 * building, while the nation holds REPAIR_GOLD. Which building (`repairTarget`): while the town is
 * under attack (its military job saw hostile intruders, `MilTown.uat`) a tower, outpost or town
 * hall below REPAIR_DEFENCE_BELOW % of its hit points, the most damaged first; otherwise a building
 * below REPAIR_BELOW % (decay below happiness 50, economy.md 5.8, or old damage), the most valuable
 * first. The original's computer player never repairs (combat.md 13).
 */
function repairs(plus: AiPlus, t: Town): void {
  const ai = plus.ai, w = ai.w, lg = w.logistics;
  const p = w.economy.players[t.race];
  if (!p) return;
  const attack = milTown(plus, t.id).uat === 1;
  const repairing: [Entity, Entity][] = [], free: Entity[] = [];
  for (const u of w.entities) {
    if (u.kind !== KIND_UNIT || !u.alive || u.town !== t.id || (u.oid & 0xffff) !== U.Builder || (u.oid >>> 16) !== t.race) continue;
    const j = u.job ? w.sched.get(u.job) : undefined;
    // a builder job on a completed building, not yet on its walk to the door (phases 4 and 5: a
    // builder who finished a site walks to its entrance first, units-and-jobs.md 6.4.1)
    const b = j && !j.cancelled && j.kind === LJ.Builder && j.data[BJ.Phase] < 4 ? w.get(j.data[BJ.Building]) : undefined;
    if (b && b.alive && b.complete) repairing.push([u, b]);
    else if (ai.free(u) && u.inside < 0) free.push(u);
  }
  // a site of the town waiting for a builder (its request is open): expansion first
  let site: Entity | undefined;
  for (const [ty, id] of t.workerReqs) {
    const b = ty === U.Builder ? w.get(id) : undefined;
    if (b && b.alive && !b.complete && !b.paused) { site = b; break; }
  }
  if (site) {
    const pull = repairing.find(([, b]) => !(attack && DEFENCE.includes(b.oid & 0xffff)));
    if (pull) lg.order([pull[0]], site);
    return;
  }
  if (!free.length || p.money < REPAIR_GOLD) return;
  if (repairing.length >= (attack ? REPAIR_MAX_ATTACK : REPAIR_MAX)) return;
  const b = repairTarget(ai, t, attack, repairing.map(([, x]) => x.id), repairing.length >= REPAIR_MAX);
  if (!b) return;
  const [bx, by] = ai.cell(b);
  let pick = free[0], pd = Infinity;
  for (const u of free) { const d = ai.distTo(u, bx, by); if (d < pd) { pd = d; pick = u; } }
  lg.order([pick], b);
}

/**
 * The building to repair (`repairs`): a completed building of the town that nobody repairs yet;
 * while the town is under attack, a tower, outpost or town hall below REPAIR_DEFENCE_BELOW % of its
 * hit points, the most damaged first (`defenceOnly`: only those); otherwise one below REPAIR_BELOW %,
 * the most valuable first (the town hall first, then by its cost: wood + stone + 3 x iron, iron
 * being scarce, 2.5 "Iron"), the most damaged among equals.
 */
export function repairTarget(ai: Ai, t: Town, attack: boolean, taken: number[], defenceOnly: boolean): Entity | undefined {
  const w = ai.w;
  let best: Entity | undefined, bv = -Infinity;
  for (const b of w.entities) {
    if (b.kind !== KIND_BUILDING || !b.alive || !b.complete || b.town !== t.id || (b.oid >>> 16) !== t.race || taken.includes(b.id)) continue;
    const r = w.rules.get(b.oid);
    if (!r || r.hp <= 0 || b.hp >= r.hp) continue;
    const pct = (b.hp * 100) / r.hp, ty = b.oid & 0xffff;
    let v: number;
    if (attack && DEFENCE.includes(ty) && pct < REPAIR_DEFENCE_BELOW) v = 1e9 - pct;
    else if (defenceOnly || pct >= REPAIR_BELOW) continue;
    else v = (ty === B.TownHall ? 1e6 : (r.cost[WOOD] + r.cost[STONE] + 3 * r.cost[IRON]) * 1000) - pct;
    if (v > bv || (v === bv && best && b.id < best.id)) { bv = v; best = b; }
  }
  return best;
}

// ---------------------------------------------------------------- gathering (2.5, fixes S2)

interface Cand { e: Entity; d: number; x: number; y: number }

/** rubble of a collapsed building (nature type 38): stonemasons work it like stone (units-and-jobs.md 7) */
const RUBBLE = 38;

/** the gatherers' object pools: trees, stones (with rubble), animals, bushes */
const POOL_TREE = 0, POOL_STONE = 1, POOL_ANIMAL = 2, POOL_BUSH = 3, POOL_CROP = 4;

/**
 * The objects the town's gatherers can use, per pool (one pass over the world): living, with
 * something left that is not reserved (or a standing tree), on the town's island in the add-on,
 * not marked unreachable; each with its distance to the nearest store, nearest first (ties by id).
 */
function candidates(ai: Ai, t: Town, stores: [number, number][], bad: number[]): Cand[][] {
  const w = ai.w;
  const island = w.addon ? w.islandAt(t.x, t.y) : -1;
  const out: Cand[][] = [[], [], [], [], []];
  for (const e of w.entities) {
    if (e.kind !== KIND_NATURE || !e.alive) continue;
    const c = w.rules.get(e.oid)?.cls ?? -1;
    const k = c === NC.Tree ? POOL_TREE : c === NC.Stone || (e.oid & 0xffff) === RUBBLE ? POOL_STONE : c === NC.Animal ? POOL_ANIMAL : c === NC.Bush ? POOL_BUSH : c === NC.CropA + t.race ? POOL_CROP : -1;
    if (k < 0 || (e.amount <= e.reserved && !e.standing)) continue;
    const [x, y] = ai.cell(e);
    if (island >= 0 && w.islandAt(x, y) !== island) continue;
    if (bad.includes(e.id)) continue;
    let d = Infinity;
    for (const [sx, sy] of stores) { const q = ai.dist(x, y, sx, sy); if (q < d) d = q; }
    out[k].push({ e, d, x, y });
  }
  for (const l of out) l.sort((a, b) => a.d - b.d || a.e.id - b.e.id);
  return out;
}

/** harvesters of the town working on each object (their current harvest jobs) */
function loads(ai: Ai, t: Town): Map<number, number> {
  const w = ai.w, out = new Map<number, number>();
  for (const u of w.entities) {
    if (u.kind !== KIND_UNIT || u.town !== t.id || !u.alive || !u.job) continue;
    const j = w.sched.get(u.job);
    if (!j || j.cancelled || j.kind !== LJ.Harvest) continue;
    const id = j.data[HV.Target];
    out.set(id, (out.get(id) ?? 0) + 1);
  }
  return out;
}

/**
 * Gathering (phase 0): for wood, stone and food with more than 5 places free, every gang member
 * without a job takes the nearest usable object of its class from the nearest store, over the
 * whole map (food within 40 cells), skipping objects that already have their harvesters (a tree
 * one, a stone two) and objects found unreachable; the add-on fishing boats at the nearest fish to
 * the harbour; then the original's wood, stone and food gifts (1.8), without its wood-to-iron
 * conversion (removed in the Enhanced Edition, 2.5).
 */
function gather(plus: AiPlus, t: Town, s: AiTown, e: EcoTown): void {
  const ai = plus.ai, w = ai.w, eco = w.economy, lg = w.logistics;
  const cap = t.capacity;
  // hand-outs of the last run that came to nothing: the object could not be reached
  for (let k = 0; k + 2 < e.tried.length; k += 3) {
    const u = w.get(e.tried[k]), n = w.get(e.tried[k + 1]);
    if (u && u.alive && u.job === 0 && u.carryAmount === 0 && n && n.alive && n.amount === e.tried[k + 2] && !e.bad.includes(n.id)) {
      e.bad.push(n.id);
      if (e.bad.length > BAD_MAX) e.bad.shift();
    }
  }
  e.bad = e.bad.filter(id => !!w.get(id)?.alive);
  e.tried = [];
  const stores = storeCells(ai, t);
  const load = loads(ai, t);
  const room = (good: number) => t.stock[good] < cap - 5;
  let pools: Cand[][] | null = null;
  const send = (type: number, pool: number, per: number, range: number, farIdx: number): boolean => {
    const g = gangIds(ai, t, s, type);
    if (!g.length) return false;
    pools ??= candidates(ai, t, stores, e.bad);
    const list = range < w.size ? pools[pool].filter(c => c.d <= range) : pools[pool];
    if (farIdx >= 0) {
      e.far[farIdx] = list.length ? list[0].d : -1;
      if (list.length) { e.farAt[2 * farIdx] = list[0].x; e.farAt[2 * farIdx + 1] = list[0].y; }
    }
    if (!list.length) return false;
    let i = 0;
    for (let k = 0; k < g.length;) {
      const u = w.get(g[k]);
      // dead members leave the gang list here (1.8)
      if (!u || !u.alive) { g.splice(k, 1); continue; }
      k++;
      const visiting = u.inside >= 0 && u.idle === -1 && w.get(u.inside)?.kind === KIND_BUILDING;
      if (u.job !== 0 || (u.inside >= 0 && !visiting)) continue;
      while (i < list.length && ((load.get(list[i].e.id) ?? 0) >= per || !lg.canHarvest(u, list[i].e))) i++;
      if (i >= list.length) break;
      const n = list[i].e;
      lg.startHarvest(u, n, true, 5);
      load.set(n.id, (load.get(n.id) ?? 0) + 1);
      e.tried.push(u.id, n.id, n.amount);
    }
    return true;
  };
  const woodOk = room(WOOD) && send(U.Woodcutter, POOL_TREE, PER_TREE, w.size, 0);
  const stoneOk = room(STONE) && send(U.Stonemason, POOL_STONE, PER_STONE, w.size, 1);
  const huntOk = room(FOOD) && send(U.Hunter, POOL_ANIMAL, PER_ANIMAL, FOOD_RANGE, -1);
  // the human rules (2.13 step 2, round 2): the porter gang also picks the ripe crops waiting on the
  // farms (`cropPickers`); members harvesting keep their class, idle ones go to bushes while fewer
  // than the bush porters wanted harvest bushes, else to the nearest ripe crop
  const crop = humanPickers(ai) ? cropPickers(ai, t, pickers(ai, t, s).crop) : 0;
  let bushOk: boolean;
  if (crop > 0) {
    const g = gangIds(ai, t, s, U.Porter), now = pickers(ai, t, s);
    // the food gift's test reads what `send` returns for the bush porters: a gang list that is not
    // empty (dead entries still counted, as in `send`) and a bush within reach while the store has room
    const listed = g.length > 0;
    // dead members leave the gang list here (1.8)
    for (let m = g.length - 1; m >= 0; m--) if (!w.get(g[m])?.alive) g.splice(m, 1);
    let bushLeft = Math.max(0, g.length - crop - now.bush);
    pools ??= candidates(ai, t, stores, e.bad);
    const near = (k: number) => pools![k].filter(c => c.d <= FOOD_RANGE);
    const lists = [room(FOOD) ? near(POOL_BUSH) : [], room(CROP) ? near(POOL_CROP) : []];
    const at = [0, 0];
    bushOk = listed && lists[0].length > 0;
    for (let m = 0; m < g.length;) {
      const u = w.get(g[m])!;
      m++;
      const visiting = u.inside >= 0 && u.idle === -1 && w.get(u.inside)?.kind === KIND_BUILDING;
      if (u.job !== 0 || (u.inside >= 0 && !visiting)) continue;
      const k = bushLeft > 0 && lists[0].length ? 0 : 1;
      const list = lists[k];
      while (at[k] < list.length && ((load.get(list[at[k]].e.id) ?? 0) >= PER_BUSH || !lg.canHarvest(u, list[at[k]].e))) at[k]++;
      if (at[k] >= list.length) continue;
      const n = list[at[k]].e;
      lg.startHarvest(u, n, true, 5);
      load.set(n.id, (load.get(n.id) ?? 0) + 1);
      e.tried.push(u.id, n.id, n.amount);
      if (k === 0) bushLeft--;
    }
  } else bushOk = room(FOOD) && send(U.Porter, POOL_BUSH, PER_BUSH, FOOD_RANGE, -1);
  // add-on: each fishing boat without a fishing job goes to the nearest fish of the harbour (2.11)
  if (w.addon && eco.space(t, FOOD) > 5) fishing(ai, t, s);
  // the original's wood, stone and food gifts for the computer (1.8; wood and stone kept by
  // maintainer decision, food open, 2.5; no food gift under the measuring switch of 2.13); its
  // wood-to-iron conversion is not made (maintainer decision 2026-12-03): iron comes from mines
  // and merchants only (2.5 "Iron")
  if (eco.space(t, WOOD) > 5 && !woodOk && t.stock[WOOD] === 0) t.stock[WOOD] = Math.min(2, cap);
  if (eco.space(t, STONE) > 5 && !stoneOk && t.stock[STONE] === 0) t.stock[STONE] = Math.min(2, cap);
  if (!eco.humanRule(HumanRule.Food) && eco.space(t, FOOD) > 5 && !huntOk && !bushOk) eco.addGood(t, FOOD, 2);
}

/**
 * The porter gang beyond n (round 2, with crop pickers): its idle members leave (group 0, as
 * porters that haul) until it is down to n; busy ones stay until they are idle. Returns the gang's
 * size after it.
 */
function releasePorters(ai: Ai, t: Town, s: AiTown, n: number): number {
  const g = gangIds(ai, t, s, U.Porter);
  for (let k = 0; k < g.length && g.length > n;) {
    const u = ai.w.get(g[k]);
    if (!u || !u.alive) { g.splice(k, 1); continue; }
    if (u.job === 0 && u.inside < 0) { u.group = Grp.None; g.splice(k, 1); continue; }
    k++;
  }
  return g.length;
}

/** a gatherer carrying a crop or wood goes to a luxury works at most this many cells farther than to the nearest store */
const DELIVER_SLACK = 6;

/**
 * Crops and wood straight to the luxury works (round 3 of 2.13, `humanLuxDeliver`): a member of the
 * porter gang (a crop picker, group 51) carrying a crop from the fields, or of the woodcutters' gang
 * carrying wood, outside the buildings, is ordered to the nearest completed, active luxury works of
 * his town that asks for that good and is at most DELIVER_SLACK cells farther from him than the
 * nearest store: the player's delivery order (`units-and-jobs.md` 3.2, a unit carrying goods
 * right-clicked on an own building whose needed list holds the good, which takes one entry off it).
 * The works' inputs otherwise come from the store by a porter of the production list, which the
 * dispatcher reaches after the construction list in 13 of 15 passes (5.3), and in a growing town its
 * porters are busy there. Crops not while the town has less than one round's food (food first, as
 * the crop ring). After the delivery the gatherer is idle until the next gathering run sends him
 * back to work.
 */
function toWorks(ai: Ai, t: Town, s: AiTown): void {
  const w = ai.w;
  const all = buildings(ai, t, B.Luxury).filter(b => b.complete && b.active && b.needed.length > 0);
  if (!all.length) return;
  let stores: [number, number][] | null = null;
  // food first (round 2, `cropRing`): below one round's food every crop goes to the store as food
  for (const [type, good] of foodGoal(t).low ? [[U.Woodcutter, WOOD]] : [[U.Porter, CROP], [U.Woodcutter, WOOD]]) {
    const works = all.filter(b => b.needed.includes(good));
    if (!works.length) continue;
    for (const id of gangIds(ai, t, s, type)) {
      const u = w.get(id);
      if (!u || !u.alive || u.inside >= 0 || u.carryAmount <= 0 || u.carryGood !== good) continue;
      const [ux, uy] = ai.cell(u);
      stores ??= storeCells(ai, t);
      let ds = Infinity;
      for (const [sx, sy] of stores) ds = Math.min(ds, ai.dist(ux, uy, sx, sy));
      let pick: Entity | undefined, pd = Infinity;
      for (const b of works) {
        if (!b.needed.includes(good)) continue;
        const [bx, by] = ai.cell(b), d = ai.dist(ux, uy, bx, by);
        if (d < pd) { pd = d; pick = b; }
      }
      if (pick && pd <= ds + DELIVER_SLACK) w.logistics.order([u], pick);
    }
  }
}

/** members of the town's porter gang (group 51) harvesting bushes and crops now (their harvest job's object) */
function pickers(ai: Ai, t: Town, s: AiTown): { bush: number; crop: number } {
  const w = ai.w, out = { bush: 0, crop: 0 };
  for (const id of gangIds(ai, t, s, U.Porter)) {
    const u = w.get(id);
    const j = u && u.alive && u.job ? w.sched.get(u.job) : undefined;
    if (!j || j.cancelled || j.kind !== LJ.Harvest) continue;
    const n = w.get(j.data[HV.Target]), c = n ? w.rules.get(n.oid)?.cls ?? -1 : -1;
    if (c === NC.Bush) out.bush++; else if (c === NC.CropA + t.race) out.crop++;
  }
  return out;
}

/** the fish an add-on fishing boat may take (naval `catchable`: types 41..45 of the nature group, not all reserved) */
function catchable(e: Entity): boolean {
  const ty = e.oid & 0xffff;
  return e.kind === KIND_NATURE && e.alive && (e.oid >>> 16) === 6 && ty >= 41 && ty <= 45 && e.amount !== e.reserved;
}

/** fishing boats of the gang without a fishing job: the nearest free fish to the town's first harbour (or centre) */
function fishing(ai: Ai, t: Town, s: AiTown): void {
  const w = ai.w;
  const harbour = ai.list(t, HARBOUR)[0];
  const [hx, hy] = harbour ? ai.cell(harbour) : [t.x, t.y];
  const taken = new Set<number>();
  const boats = gangOf(ai, t, s, ShipType.Fishing);
  for (const boat of boats) {
    const j = boat.job ? w.sched.get(boat.job) : undefined;
    if (j && !j.cancelled && j.kind === NJ.Fishing) taken.add(j.data[0]);
  }
  for (const boat of boats) {
    if (boat.inside >= 0) continue;
    const j = boat.job ? w.sched.get(boat.job) : undefined;
    if (j && !j.cancelled && j.kind === NJ.Fishing) continue;
    let best: Entity | undefined, bd = Infinity;
    for (const f of w.entities) {
      if (!catchable(f) || taken.has(f.id)) continue;
      const [fx, fy] = ai.cell(f);
      const d = ai.dist(fx, fy, hx, hy);
      if (d < bd) { bd = d; best = f; }
    }
    if (!best) continue;
    taken.add(best.id);
    const [fx, fy] = ai.cell(best);
    w.naval.startFishing(boat, fx, fy, 5, best.id);
  }
}

// ---------------------------------------------------------------- ledger, storage and gangs

/**
 * The ledger (phase 1): checks in a row with each good within 3 of the capacity. A warehouse is
 * wanted when a good the wanted buildings need more of than the store holds stays at capacity for
 * 3,000 ticks, or when the nearest wood or stone is farther than 25 cells from every store and lies
 * inside the territory (outside it, the planner wants an outpost toward it, 2.7).
 */
function ledger(plus: AiPlus, t: Town, e: EcoTown): void {
  const ai = plus.ai, cap = t.capacity, need = planOf(plus, t.id).need;
  for (let g = 0; g < GOODS; g++) e.full[g] = t.stock[g] >= cap - 3 ? (e.full[g] ?? 0) + 1 : 0;
  let want = false;
  for (const g of [WOOD, STONE, IRON]) if ((e.full[g] ?? 0) >= FULL_CHECKS && (need[g] ?? 0) > cap - 3) want = true;
  for (let k = 0; k < 2; k++) {
    if (e.far[k] > FAR && ai.w.territory.ownerAt(e.farAt[2 * k], e.farAt[2 * k + 1]) === t.id) want = true;
  }
  e.wantWh = want ? 1 : 0;
}

/**
 * Gang sizes (phase 1): woodcutters and stonemasons = the race's base (1.8) + 1 per 10 of the good's
 * unmet demand (what the wanted buildings, the open sites and the running producers ask for, minus
 * the stock), at most population / 5 (at least the base); half the base (at least 1) while the
 * good stays at capacity. Hunters and bush porters as the original; the add-on gangs as the
 * original (one fishing boat, one wandering warship above 20 people).
 */
function gangs(plus: AiPlus, t: Town, s: AiTown, e: EcoTown): void {
  const ai = plus.ai, P = t.population, need = planOf(plus, t.id).need;
  const g = P >= 16 ? 2 : 1;
  const [fw, fs] = GANG_FACTOR[t.race] ?? [3, 3];
  const size = (f: number, good: number) => {
    const base = Math.max(1, Math.trunc((f * g) / 2));
    if ((e.full[good] ?? 0) >= 4) return Math.max(1, base >> 1);
    const unmet = Math.max(0, (need[good] ?? 0) - t.stock[good]);
    return Math.max(base, Math.min(Math.trunc(P / GANG_SHARE), base + Math.trunc(unmet / DEMAND_PER_GATHERER)));
  };
  const wood = size(fw, WOOD), stone = size(fs, STONE);
  let hunters = Math.min(3, Math.trunc(P / 10)), bush = -1;
  // the human rules (2.13 step 2): more hunters and bush porters while the town is short of food
  if (humanFood(ai)) {
    const pools = candidates(ai, t, storeCells(ai, t), e.bad);
    const near = (k: number) => pools[k].filter(c => c.d <= FOOD_RANGE).length;
    ({ hunters, bush } = foodGangs(t, hunters, gangIds(ai, t, s, U.Hunter).length, gangIds(ai, t, s, U.Porter).length, { animals: near(POOL_ANIMAL), bushes: near(POOL_BUSH) }));
  }
  s.A[U.Woodcutter] = wood; s.A[U.Stonemason] = stone; s.A[U.Hunter] = hunters;
  resize(ai, t, s, U.Woodcutter, wood);
  resize(ai, t, s, U.Stonemason, stone);
  const h = resize(ai, t, s, U.Hunter, hunters);
  let bushN = bush >= 0 ? bush : h.length ? 0 : Math.min(2, Math.trunc(P / 5));
  // the human rules (2.13 step 2, round 2): crop pickers join the porter gang
  if (humanPickers(ai)) bushN += cropPickers(ai, t, pickers(ai, t, s).crop);
  // the human porter rule (2.13 "Step 2, round 2"): bush porters only from haulers beyond HAUL_MIN
  if (humanHauling(ai)) bushN = Math.min(bushN, gangIds(ai, t, s, U.Porter).length + Math.max(0, haulers(ai, t) - HAUL_MIN));
  // with crop pickers (round 2) members beyond the size go back to group 0 once idle, as porters,
  // not into the school (the original's release, 1.8, which would keep them from hauling)
  if (humanPickers(ai)) bushN = Math.max(bushN, releasePorters(ai, t, s, bushN));
  resize(ai, t, s, U.Porter, bushN);
  if (ai.w.addon) {
    s.A[ShipType.Fishing] = 1;
    s.A[ShipType.Light] = P > 20 ? 1 : 0;
    resize(ai, t, s, ShipType.Fishing, s.A[ShipType.Fishing]);
    resize(ai, t, s, ShipType.Light, s.A[ShipType.Light]);
    for (const u of gangOf(ai, t, s, ShipType.Light)) {
      if (u.job === 0 && u.inside < 0) ai.w.logistics.assign(u, 0x28, 1 + (ai.rand() % 5), [0, 0, 0, 0]);
    }
  }
}

// ---------------------------------------------------------------- garrisons (2.7, fixes S9)

/**
 * Outpost garrisons (every 150 ticks): a completed outpost with free garrison places asks for
 * archers (a worker request each, as the completion does, `logistics.complete`) while the town
 * has free archers and no request for that outpost is open.
 */
function garrisons(ai: Ai, t: Town): void {
  const w = ai.w, lg = w.logistics;
  let free = 0;
  for (const u of w.entities) if (u.kind === KIND_UNIT && u.town === t.id && (u.oid & 0xffff) === U.Archer && (u.oid >>> 16) === t.race && ai.free(u)) free++;
  if (!free) return;
  for (const ty of [B.SmallOutpost, B.LargeOutpost]) {
    for (const b of buildings(ai, t, ty)) {
      if (!b.complete) continue;
      const r = w.rules.get(b.oid);
      if (!r || r.garrison <= 0) continue;
      const open = t.workerReqs.filter(([k, id]) => k === U.Archer && id === b.id).length;
      let coming = 0;
      for (const u of w.entities) {
        if (u.kind !== KIND_UNIT || u.town !== t.id || !u.job || (u.oid & 0xffff) !== U.Archer) continue;
        const j = w.sched.get(u.job);
        if (j && !j.cancelled && j.kind === LJ.Answer && j.data[1] === b.id) coming++;
      }
      const inside = lg.occupants(b).length;
      for (let k = inside + open + coming; k < r.garrison && free > 0; k++, free--) lg.requestWorker(t, U.Archer, b.id);
    }
  }
}

/** the shipyard and harbour types are re-exported for the planner's add-on wants */
export { HARBOUR, SHIPYARD };
