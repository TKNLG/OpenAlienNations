// The Enhanced computer player under the human rules (docs/game/enhanced-edition.md 2.13, "Step 2,
// round 1": food and need buildings; "round 2": the own luxury, crop pickers and a farm's stone,
// police where the criminals are; "round 5": the budget's treasury rule with a training floor, and
// the motivation slider). Everything here acts only while the measuring switch for
// happiness is on (`HumanRule.Happiness`, set only by the benchmark tool); with it off no routine
// of this module is called, so worlds without the switch play exactly as before.
//
// The town is fed and its building needs are closed with the actions a player has (2.3): the crop
// conversion ring and "convert now" (economy.md 7), the market settings for food, gatherer orders
// for hunters and bush porters, farms, the need buildings and their operators, the research
// order, and the motivation slider. The module keeps no state of its own: every decision is made
// from the town (and the nation's money) as it stands.

import type { Town } from '../economy.ts';
import type { Entity } from '../world.ts';
import type { Ai } from '../ai.ts';
import type { Census } from '../ai-town.ts';
import type { AiPlus } from './index.ts';
import { HumanRule, happinessFormula } from '../economy.ts';
import { planOf } from './planner.ts';
import { U, B, KIND_UNIT, KIND_BUILDING, KIND_NATURE } from '../ai-defs.ts';
import { MF } from '../trade.ts';
import { ruleOf, siteOk, territoryCells } from './sites.ts';

const FOOD = 4, CROP = 0, STONE = 2;
/** nature class of stones, and the rubble type stonemasons work like stone (units-and-jobs.md 7) */
const NC_STONE = 13, RUBBLE = 38;

/** the need buildings (economy.md 5.3; the same type ids for every race): tavern-like, news, police, temple, culture */
export const NEED_TYPES: readonly number[] = [58, 51, 54, 59, 57];
/** a need building is wanted this many people before its threshold (at least NEED_LEAD_MIN) ... */
const NEED_LEAD_MIN = 3;
/** ... or threshold / NEED_LEAD_DIV people before it, whichever is more */
const NEED_LEAD_DIV = 6;
/** queue priority of a need building whose need is open, and of one wanted ahead of its threshold (BUILD_PRIO: house 5, farm 9) */
const NEED_PRIO_OPEN = 8, NEED_PRIO_SOON = 12;
/** queue priority of a farm while the town is short of food */
const FARM_PRIO_SHORT = 6;
/** farms for food: at most one per this many people (and at least the original's target) */
const FARM_PEOPLE = 8;
/** farms for food only from this population on */
const FARM_MIN_POP = 12;
/** an active farm with fewer crops than this on its planting disc is still starting up */
const FARM_RAMP = 2;
/** farms on the way (placed but not staffed, or starting up) at most: then no further farm is wanted */
const FARM_PARALLEL = 3;
/** crops kept in stock per active luxury works (two runs, 2 crops each) while the food goal is reached */
const LUX_CROPS = 4;
/** crops beyond the luxury's are converted even when the food goal is reached */
const CROP_SPARE = 6;
/** hunters at most population / HUNT_SHARE (at least the original's three) */
const HUNT_SHARE = 8;
/** food per round one extra hunter is counted to bring */
const HUNT_FOOD = 1.5;
/** bush porters at most (alongside the hunters, while food is short) */
const BUSH_MAX = 2;
/** a need building's invention (and the farm's) is researched first once a town of the nation is this many people from its threshold */
const RESEARCH_LEAD = 8;
/** the budget (`affordable`): the nation's surplus after the upkeep stays at this share of its income (percent) ... */
const BUDGET_SHARE = 40;
/** ... unless the nation holds this much gold (rounds 1..4; round 5 replaces it with the treasury rule below) */
const BUDGET_RICH = 2000;
/** round 5, the training floor (`trainingFloor`): this many orders of the dearest fighter the nation can train ... */
export const FLOOR_ORDERS = 5;
/** ... and never below this much gold */
export const FLOOR_MIN = 1000;
/** round 5, the training flow the budget keeps per round: the floor once every this many rounds */
export const FLOOR_ROUNDS = 10;
/** round 5: the treasury above the floor may carry the training flow's shortfall for this many rounds */
export const BUDGET_ROUNDS = 200;
/** round 5, the motivation slider: at most this percent ... */
export const MOT_CAP = 20;
/** ... and only while the treasury above the floor pays this many rounds of it */
export const MOT_ROUNDS = 10;
/** every birth succeeds from this happiness on (economy.md 3.2) */
const BIRTH_SURE = 80;
/** the farm's invention counts as due from this population (FARM_MIN_POP - lead) */
const FARM_RESEARCH_POP = FARM_MIN_POP;
/** one luxury works per this many people (a works makes at most about 0.9 units a round, enough for 72 people at population / 80; it waits for its inputs, so about half of that in practice) */
const LUX_PEOPLE = 40;
/** a luxury works runs only while its product is below this (the original's limit, 2.5) */
const LUX_FULL = 20;
/** a further luxury works only while the own luxury in stock is below this */
const LUX_LOW = 4;
/** a further police station once a town has more criminals than this per station */
const CRIM_PER_STATION = 3;
/** a police station regardless of the budget from this many criminals in the town */
const POLICE_URGENT = 2;
/** a crop picker per this many ripe crops waiting, from this many per active farm on */
const CROP_PER_PICKER = 4, CROP_PICK_MIN = 2;
/** with no stone left in reach, a farm only with its stone and this many houses' stone beyond the reserve in stock */
const STONE_HOUSES = 2;

/** the measuring switch of the human happiness rule is on (2.13): the routines of this module run */
export function humanNeeds(ai: Ai): boolean { return ai.w.economy.humanRule(HumanRule.Happiness); }
/** the food part of round 1 (the ring, the market, the food gatherers, farms and their sites): on with the switch */
export function humanFood(ai: Ai): boolean { return humanNeeds(ai); }
/** the need-building part of round 1 (the need buildings, their inventions, priests for temples): on with the switch */
export function humanNeedBuildings(ai: Ai): boolean { return humanNeeds(ai); }
/** the own-luxury part of round 2 (crops kept for the works, works that run regardless of the wood reserve, works by consumption): on with the switch */
export function humanLuxury(ai: Ai): boolean { return humanNeeds(ai); }
/** the farm part of round 2 (a farm's stone is not a house's once the map's stone is gone): on with the switch */
export function humanFarms(ai: Ai): boolean { return humanNeeds(ai); }
/** the crop pickers of round 2 (porters harvesting the ripe crops waiting on the farms): on with the switch */
export function humanPickers(ai: Ai): boolean { return humanNeeds(ai); }
/** the police part of round 2 (a station where criminals live, one more beyond three criminals per station): on with the switch */
export function humanPolice(ai: Ai): boolean { return humanNeeds(ai); }
/** round 3: crop pickers carrying a crop and woodcutters carrying wood deliver it to a luxury works that asks for it (ai-plus economy `toWorks`): on with the switch */
export function humanLuxDeliver(ai: Ai): boolean { return humanNeeds(ai); }
/** round 3: repairs (ai-plus economy `repairs`): on with the switch */
export function humanRepairs(ai: Ai): boolean { return humanNeeds(ai); }
/** round 5: the budget's treasury rule with the training floor (`affordable`): on with the switch */
export function humanBudget(ai: Ai): boolean { return humanNeeds(ai); }
/** round 5: the motivation slider (`motivationPlan`): on with the switch */
export function humanMotivation(ai: Ai): boolean { return humanNeeds(ai); }

// ---------------------------------------------------------------- food

/**
 * The food goal of a town (economy.md 5.5): food% is 100 while the stock covers one round's
 * consumption, population / 5, and the round's consumption leaves in one step, so the stock aims at
 * two rounds plus 2 (at most the capacity less 6: the gatherers stop 5 below it). `round`: one
 * round's consumption (the divisor of food%), `goal`: the stock aimed at.
 */
export function foodGoal(t: Town): { round: number; goal: number; short: boolean; low: boolean } {
  const round = Math.max(1, Math.trunc(t.population / 5));
  const goal = Math.max(round, Math.min(2 * round + 2, t.capacity - 6));
  const food = t.stock[FOOD];
  // short: below the goal and the last rounds brought less than the town eats; low: below one round
  return { round, goal, short: food < goal && t.foodRate < (t.population * 0.2 * 11) / 10, low: food < round };
}

// ---------------------------------------------------------------- the own luxury (round 2)

/** the town's own luxury good (economy.md 5.2: 6 + race) */
export const ownLux = (t: Town): number => 6 + t.race;

/**
 * The town's own luxury is wanted: its population is within `needLead` of the race's own luxury
 * threshold (economy.md 5.2: 30 people for every race in the shipped data), so the luxury works
 * should run and have its crops before the need opens.
 */
export function luxWanted(ai: Ai, t: Town): boolean {
  if (!humanLuxury(ai)) return false;
  const th = ai.w.economy.luxuryThresholds(t).find(([g]) => g === ownLux(t))?.[1] ?? 30;
  return t.population >= th - needLead(th);
}

/** the town's luxury works of its own race: completed, and of them active (each takes 2 crops and 1 wood a run, units-and-jobs.md 8.2) */
export function luxWorks(ai: Ai, t: Town): { done: number; active: number } {
  let done = 0, active = 0;
  for (const e of ai.w.entities) {
    if (e.kind !== KIND_BUILDING || !e.alive || !e.complete || e.town !== t.id || (e.oid & 0xffff) !== B.Luxury || (e.oid >>> 16) !== t.race) continue;
    done++;
    if (e.active) active++;
  }
  return { done, active };
}

/**
 * Crops kept in stock for the luxury works: two runs (LUX_CROPS) per completed works while the own
 * luxury is wanted (`luxWanted`) and below LUX_FULL (the works stop there, 2.5); otherwise, as in
 * round 1, per active works only.
 */
export function luxCrops(ai: Ai, t: Town): number {
  if (t.stock[ownLux(t)] >= LUX_FULL) return 0;
  const w = luxWorks(ai, t);
  return LUX_CROPS * (luxWanted(ai, t) ? w.done : w.active);
}

/**
 * The crop conversion ring (economy.md 7, a standing setting of the town; every 150 ticks). Below
 * one round's food every crop becomes food (ring 100 and "convert now": food% is a third of the
 * happiness, the own luxury one need among several). From one round on the crops the luxury works
 * need (`luxCrops`) are kept first (ring 0 below them); beyond them all crops become food (ring
 * 100) while the stock is below the food goal; at the goal they are kept (ring 0) unless more than
 * CROP_SPARE pile up. A crop store at its capacity converts the crops beyond those kept now ("convert
 * now" with the ring set to their share of the stock). The command is given only when the value
 * changes (setting the ring restarts its accumulator).
 */
export function cropRing(plus: AiPlus, t: Town): void {
  const ai = plus.ai, eco = ai.w.economy;
  const f = foodGoal(t);
  const crops = t.stock[CROP], food = t.stock[FOOD];
  const keep = luxCrops(ai, t);
  let ring: number;
  if (f.low) ring = 100;
  else if (crops < keep) ring = 0;
  else if (food >= f.goal) ring = crops > keep + CROP_SPARE ? 100 : 0;
  else ring = 100;
  // convert now: below one round's food every crop (food% comes first: a third of the happiness,
  // economy.md 5.5), with the crop store at its capacity the crops beyond those kept
  const conv = f.low ? crops : crops >= t.capacity - 3 ? crops - keep : 0;
  if (conv > 0 && food < t.capacity - 4) {
    const share = Math.trunc((conv * 100) / crops);
    if (share > 0) {
      if (t.cropPct !== share) eco.setCropRing(t, share);
      eco.convertNow(t);
    }
  }
  if (t.cropPct !== ring) eco.setCropRing(t, ring);
}

/**
 * Luxury works (the planner's targets while the own luxury is wanted): one from `luxWanted` on,
 * and one more per LUX_PEOPLE people (a works makes at most about 0.9 units a round and waits for
 * its 2 crops and 1 wood, a town eats population / 80) once every works the town has is completed
 * and running and the own luxury is below LUX_LOW (the works do not keep up); one at a time. Queue priority NEED_PRIO_OPEN while the need is open and no
 * works is completed, else NEED_PRIO_SOON. Returns the target and the priority (0: no own want).
 */
export function luxTarget(ai: Ai, t: Town, c: Census): { n: number; prio: number } {
  if (!luxWanted(ai, t)) return { n: -1, prio: 0 };
  const P = t.population, have = c.all[B.Luxury];
  let n = have;
  if (have === 0) n = 1;
  else if (have < Math.ceil(P / LUX_PEOPLE) && have === c.active[B.Luxury] && t.stock[ownLux(t)] < LUX_LOW) n = have + 1;
  if (n <= have) return { n, prio: 0 };
  const open = t.open.includes(1000 + ownLux(t));
  return { n, prio: open && c.done[B.Luxury] === 0 ? NEED_PRIO_OPEN : NEED_PRIO_SOON };
}

/** a nature object of the gatherers' pools (the economy's `candidates`) for the food gangs: animals and bushes within `range` of a store */
export interface FoodPools { animals: number; bushes: number }

/**
 * Food gatherers (every 150 ticks, the gang sizes): the original's hunters (min(3, population / 10))
 * and, while the town is short of food (foodGoal), more of them: one per HUNT_FOOD food per round
 * the town lacks against what it eats (+20 %), at most population / HUNT_SHARE (at least three) and
 * at most the animals within reach; bush porters (at most two, one per 10 people, at most the
 * bushes within reach) alongside the hunters while short. A gang that is not short keeps its size
 * (re-training costs a unit) until the food store is full; then the original's sizes.
 */
export function foodGangs(t: Town, hunters0: number, have: number, haveBush: number, pools: FoodPools): { hunters: number; bush: number } {
  const P = t.population, f = foodGoal(t);
  const full = t.stock[FOOD] >= t.capacity - 6;
  const cap = Math.min(pools.animals, Math.max(3, Math.trunc(P / HUNT_SHARE)));
  const bushCap = Math.min(BUSH_MAX, Math.trunc(P / 10), pools.bushes);
  if (full) return { hunters: hunters0, bush: hunters0 > 0 ? 0 : Math.min(2, Math.trunc(P / 5)) };
  let hunters = Math.max(hunters0, Math.min(have, cap));
  let bush = Math.min(haveBush, bushCap);
  if (f.short) {
    const lack = Math.max(0, (P * 0.2 * 12) / 10 - t.foodRate);
    hunters = Math.max(hunters, Math.min(cap, hunters0 + Math.ceil(lack / HUNT_FOOD)));
    bush = Math.max(bush, bushCap);
  }
  if (hunters0 === 0 && hunters === 0) bush = Math.max(bush, Math.min(2, Math.trunc(P / 5)));
  return { hunters, bush };
}

/**
 * Food in the market settings (after the original's routine, phase 2): no food is sold below the
 * food goal plus 5, and food is bought up to the goal plus 10 (at most three quarters of the
 * capacity) while the stock is below the goal; between the two, food is neither bought nor sold.
 */
export function foodMarket(ai: Ai, t: Town): void {
  const trade = ai.w.trade;
  if (!trade.hasActiveMarket(t)) return;
  const f = foodGoal(t), food = t.stock[FOOD];
  if (food < f.goal) {
    trade.set(t.id, FOOD, MF.Buy, 1); trade.set(t.id, FOOD, MF.Sell, 0);
    trade.set(t.id, FOOD, MF.MaxStock, Math.min(Math.trunc((t.capacity * 75) / 100), f.goal + 10));
  } else if (food <= f.goal + 5) {
    trade.set(t.id, FOOD, MF.Buy, 0); trade.set(t.id, FOOD, MF.Sell, 0);
  } else {
    trade.set(t.id, FOOD, MF.Buy, 0);
    trade.set(t.id, FOOD, MF.MinStock, Math.max(f.goal + 5, Math.trunc((t.capacity * 25) / 100)));
  }
}

/**
 * A site for a farm: among the territory cells that pass the site finder's test (`siteOk` with a
 * free margin of one cell), the one with the most cells its farmer can plant on, nearest to the
 * town centre among equals. The farmer plants on a cell drawn 0..2 cells after or 2..4 before the
 * farm's anchor on each axis, or a neighbour of it (units-and-jobs.md 7.6): the square of 9 x 9
 * cells from 5 before to 3 after the anchor, less the footprint and the paved ring around it, each
 * cell free of units, buildings, nature objects, water, paths, slopes and mountains
 * (`plantSiteFree`). In a built-up town most of that square is taken, and half of the farmers'
 * attempts found no cell (measured: 49..52 %). Null when no cell passes.
 */
export function farmSite(ai: Ai, t: Town): [number, number] | null {
  const w = ai.w, r = ruleOf(ai, t, B.Farm), lg = w.logistics, m = w.size - 1;
  if (!r) return null;
  const sx = Math.max(1, r.sizeX), sy = Math.max(1, r.sizeY);
  let best: [number, number] | null = null, bs = -1, bd = Infinity;
  for (const c of territoryCells(ai, t)) {
    const x = c & m, y = c >> w.bits;
    if (w.occupied(x, y) || !siteOk(ai, t, r, x, y, [1, 1])) continue;
    let s = 0;
    for (let dy = -5; dy <= 3; dy++) for (let dx = -5; dx <= 3; dx++) {
      if (dx >= -sx && dx <= 1 && dy >= -sy && dy <= 1) continue;
      if (lg.plantSiteFree(x + dx, y + dy)) s++;
    }
    const d = ai.dist(x, y, t.x, t.y);
    if (s > bs || (s === bs && d < bd)) { best = [x, y]; bs = s; bd = d; }
  }
  return best;
}

/** crops on the planting disc of a farm (dx² + dy² < 36, units-and-jobs.md 7.6) */
function cropsOnDisc(ai: Ai, farm: Entity, base: number): number {
  const w = ai.w, [fx, fy] = ai.cell(farm);
  let n = 0;
  for (const e of w.entities) {
    if (e.kind !== KIND_NATURE) continue;
    const ty = e.oid & 0xffff;
    if (ty < base || ty > base + 3) continue;
    const [x, y] = ai.cell(e), dx = ai.wrap(x - fx), dy = ai.wrap(y - fy);
    if (dx * dx + dy * dy < 36) n++;
  }
  return n;
}

/**
 * Farms for food (the planner's targets): one more farm while the town is short of food
 * (foodGoal), has at least FARM_MIN_POP people and few crops in stock beyond those kept for the
 * luxury works (piled-up crops are the ring's business), and fewer than FARM_PARALLEL farms are on the way (placed but not staffed, or
 * staffed with fewer than FARM_RAMP crops on the planting disc: still starting up); at most one farm
 * per FARM_PEOPLE people, and never fewer than the original's target.
 */
export function farmTarget(ai: Ai, t: Town, c: Census, classic: number): number {
  const P = t.population, f = foodGoal(t);
  const cap = Math.max(classic, Math.ceil(P / FARM_PEOPLE));
  let want = classic;
  if (P >= FARM_MIN_POP && f.short && t.stock[CROP] < luxCrops(ai, t) + LUX_CROPS && c.all[B.Farm] < cap && (!humanFarms(ai) || farmStone(ai, t))) {
    // farms on the way: placed but not staffed, or staffed and still starting up
    let starting = c.all[B.Farm] - c.active[B.Farm];
    const base = ruleOf(ai, t, U.Farmer)?.product ?? -1;
    if (base >= 0 && starting < FARM_PARALLEL) for (const e of ai.w.entities) {
      if (e.kind === KIND_BUILDING && e.alive && e.active && e.town === t.id && (e.oid & 0xffff) === B.Farm && (e.oid >>> 16) === t.race && cropsOnDisc(ai, e, base) < FARM_RAMP && ++starting >= FARM_PARALLEL) break;
    }
    if (starting < FARM_PARALLEL) want = Math.max(want, c.all[B.Farm] + 1);
  }
  return Math.min(Math.max(want, classic), Math.max(cap, c.all[B.Farm]));
}

/**
 * Ripe crops waiting on the planting discs of the town's active farms (a ripe crop is 1 unit that a
 * porter picks up, units-and-jobs.md 7.5), and the number of those farms.
 */
export function cropsWaiting(ai: Ai, t: Town): { ripe: number; farms: number } {
  const w = ai.w, base = ruleOf(ai, t, U.Farmer)?.product ?? -1;
  const discs: [number, number][] = [];
  for (const e of w.entities) if (e.kind === KIND_BUILDING && e.alive && e.active && e.town === t.id && (e.oid & 0xffff) === B.Farm && (e.oid >>> 16) === t.race) discs.push(ai.cell(e));
  let ripe = 0;
  if (discs.length && base >= 0) for (const e of w.entities) {
    if (e.kind !== KIND_NATURE || !e.alive || e.amount <= 0) continue;
    const ty = e.oid & 0xffff;
    if (ty < base || ty > base + 3) continue;
    const [x, y] = ai.cell(e);
    if (discs.some(([fx, fy]) => { const dx = ai.wrap(x - fx), dy = ai.wrap(y - fy); return dx * dx + dy * dy < 36; })) ripe++;
  }
  return { ripe, farms: discs.length };
}

/** stone left on the map for the town's stonemasons: a stone or rubble with something unreserved (on the town's island in the add-on; stones never come back, units-and-jobs.md 7.5) */
export function stoneLeft(ai: Ai, t: Town): boolean {
  const w = ai.w, island = w.addon ? w.islandAt(t.x, t.y) : -1;
  for (const e of w.entities) {
    if (e.kind !== KIND_NATURE || !e.alive || e.amount <= e.reserved) continue;
    if (w.rules.get(e.oid)?.cls !== NC_STONE && (e.oid & 0xffff) !== RUBBLE) continue;
    if (island >= 0) { const [x, y] = ai.cell(e); if (w.islandAt(x, y) !== island) continue; }
    return true;
  }
  return false;
}

/**
 * Crop pickers (round 2, `humanPickers`): porters of the porter gang (group 51, with the bush porters)
 * ordered to harvest the ripe crops on the farms (a player's harvest order: a porter may take its
 * race's crops, `Logistics.canHarvest`; with auto-continue he takes the next ripe crop nearby). A
 * ripe crop otherwise waits on the pickup list (`units-and-jobs.md` 5.3), which the dispatcher
 * reaches last in most passes, so the farms' crops waited in the fields (section 4: 34..36 per
 * town of 75+). One picker per CROP_PER_PICKER ripe crops waiting, at most one per active farm,
 * while at least CROP_PICK_MIN crops wait per farm; below that the pickers there (`have`) stay
 * while any crop waits, and none once none waits.
 */
export function cropPickers(ai: Ai, t: Town, have: number): number {
  const wait = cropsWaiting(ai, t);
  if (!wait.farms || !wait.ripe) return 0;
  const want = Math.min(wait.farms, Math.ceil(wait.ripe / CROP_PER_PICKER));
  return wait.ripe >= CROP_PICK_MIN * wait.farms ? want : Math.min(have, want);
}

/**
 * Round 2, food without eating the stone (`humanFarms`): a farm's stone is not a house's. While the
 * map still has stone for the town's stonemasons (`stoneLeft`) a farm may be placed as in round 1;
 * once it has none (stones never come back; in the benchmark the map's stones are used up between
 * 40,000 and 80,000 ticks), only with the farm's stone and STONE_HOUSES houses' stone beyond the
 * reserve in stock. (Two further tests, a farm only while the food made but not yet brought in is
 * short of the goal and while fewer than two ripe crops wait per farm, gave more people but less
 * food and happiness, and were dropped: section 4.)
 */
export function farmStone(ai: Ai, t: Town): boolean {
  if (stoneLeft(ai, t)) return true;
  const stone = (ty: number) => ruleOf(ai, t, ty)?.cost[STONE] ?? 0;
  return t.stock[STONE] >= stone(B.Farm) + STONE_HOUSES * stone(B.House) + (planOf(ai.plus, t.id).reserve[STONE] ?? 0);
}

// ---------------------------------------------------------------- the budget

/**
 * The upkeep a nation can take on (economy.md 4.5: every active building costs its odb +0xD4 per
 * round; a need building 20..50, a farm 15, a luxury works 25): the income of all its towns less
 * their upkeep, less the upkeep of the need buildings, farms and (round 2) luxury works it has
 * placed but not yet staffed, less what this
 * planner run has already taken on (`planned`) and the new building's, must stay at BUDGET_SHARE %
 * of the income or more; or the nation holds BUDGET_RICH gold. Money is the nation's (4.1), so
 * a new town whose outposts cost more than its own tax still gets its tavern. Without a budget the
 * upkeep ate the whole surplus of the early game: money at 0, research stopped (it needs money
 * above the round's research spending, 4.4) and every building decaying (4.8).
 *
 * Round 5 (`humanBudget`) replaces the BUDGET_RICH cliff, under which the upkeep grew past the
 * income once research was complete and some nations ran out of money, with the treasury rule:
 * beyond the share rule, the upkeep is taken on only while it leaves the surplus at 0 or more (never
 * an upkeep beyond the income) and the treasury above the training floor (`trainingFloor`) pays
 * what the surplus falls short of the training flow (the floor once every FLOOR_ROUNDS rounds) for
 * BUDGET_ROUNDS rounds.
 */
export function affordable(ai: Ai, t: Town, upkeep: number, planned: number): boolean {
  const w = ai.w, eco = w.economy, p = eco.players[t.race];
  if (!p) return true;
  const treasury = humanBudget(ai);
  if (!treasury && p.money >= BUDGET_RICH) return true;
  let income = 0, overheads = 0, pending = 0;
  const own = new Set<number>();
  for (const id of p.towns) { const o = eco.towns[id]; if (o && o.alive) { income += o.income; overheads += o.overheads; own.add(o.id); } }
  for (const e of w.entities) {
    if (e.kind !== KIND_BUILDING || !e.alive || e.active || !own.has(e.town) || (e.oid >>> 16) !== t.race) continue;
    const ty = e.oid & 0xffff;
    if (ty === B.Farm || NEED_TYPES.includes(ty) || (ty === B.Luxury && humanLuxury(ai))) pending += w.rules.get(e.oid)?.money ?? 0;
  }
  const surplus = income - overheads - pending - planned - upkeep;
  if (surplus * 100 >= income * BUDGET_SHARE) return true;
  if (!treasury || surplus < 0) return false;
  const floor = trainingFloor(ai, t.race), flow = Math.trunc(floor / FLOOR_ROUNDS);
  return p.money - floor >= BUDGET_ROUNDS * Math.max(0, flow - surplus);
}

/**
 * The gold a nation keeps for training (round 5): FLOOR_ORDERS orders of the dearest fighter
 * (hunter or soldier) it can train now (researched, not disabled, its training building completed
 * in one of its towns; odb +0xD4, economy.md 4.7: the price is paid when the order is placed and
 * an order waits while the money is short), at least FLOOR_MIN (above the few hundred gold the
 * original's research slider leaves, so the treasury rule stays shut while research runs). Measured
 * (enhanced-edition.md section 4): with h+f+hauling the military's orders cost about 560..1,130 gold
 * per 3,000 ticks from 30,000 ticks on, 1,900..3,200 in the busiest tenth of those spans (every
 * switch off: 1,000..1,700 and 1,900..3,900); the dearest fighters cost 380..600.
 */
export function trainingFloor(ai: Ai, race: number): number {
  const w = ai.w, eco = w.economy, p = eco.players[race];
  if (!p) return FLOOR_MIN;
  const built = new Set<number>();
  for (const e of w.entities) {
    if (e.kind === KIND_BUILDING && e.alive && e.complete && (e.oid >>> 16) === race && eco.towns[e.town]?.race === race) built.add(e.oid & 0xffff);
  }
  let dear = 0;
  for (let ty = U.Archer - 1; ty <= U.LastSoldier; ty++) {
    const type = ty < U.Archer ? U.Hunter : ty;
    const r = w.rules.get(((race << 16) | type) >>> 0);
    if (!r || !built.has(r.madeAt) || p.disabled.includes(type) || (r.invention >= 0 && !eco.researched(p, r.invention))) continue;
    dear = Math.max(dear, r.money);
  }
  return Math.max(FLOOR_MIN, FLOOR_ORDERS * dear);
}

// ---------------------------------------------------------------- the motivation slider (round 5)

/**
 * The motivation slider a town wants (round 5, `economy.md` 4.3, 5.5): the smallest percent whose
 * bonus lifts the happiness the town has without it (the formula with no motivation spending) to
 * BIRTH_SURE, where every birth succeeds (3.2); 0 when the town is there already, when it would
 * take more than MOT_CAP, or when no birth can happen (no free resident place beyond the homeless,
 * `free`). The bonus is trunc(M x 100 / income) with M = trunc(percent x income / 100), so the
 * percent is searched with both truncations. The slider is paid at the next settlement and the bonus
 * counts from the happiness update after it.
 */
export function motivationWanted(ai: Ai, t: Town, criminals: number, free: number): number {
  const w = ai.w, hall = w.get(t.hall);
  if (t.population <= 0 || t.income <= 0 || !hall || !hall.active || free <= 0) return 0;
  const h = happinessFormula(criminals, t.population, t.stock[FOOD], w.economy.openNeedsCounted(t), 0, t.income).h;
  const need = BIRTH_SURE - h;
  if (need <= 0 || need > MOT_CAP) return 0;
  for (let pct = need; pct <= MOT_CAP; pct++) if (Math.trunc((Math.trunc((pct * t.income) / 100) * 100) / t.income) >= need) return pct;
  return 0;
}

/**
 * The motivation sliders of a nation (round 5, `humanMotivation`): every town that wants one
 * (`motivationWanted`), the cheapest first (M = percent x income / 100 per round, ties by town id),
 * while the motivation of the towns taken stays within the treasury above the training floor
 * (`trainingFloor`) divided by MOT_ROUNDS: the settlement pays it from the nation's money (4.3), so
 * it is paid only while that money lasts MOT_ROUNDS rounds above the floor. Returns the percent per
 * town id (a town not in the map: 0).
 */
export function motivationPlan(ai: Ai, race: number): Map<number, number> {
  const w = ai.w, eco = w.economy, p = eco.players[race], plan = new Map<number, number>();
  if (!p) return plan;
  const towns = p.towns.map(id => eco.towns[id]).filter((t): t is Town => !!t && t.alive && t.population > 0 && t.income > 0);
  if (!towns.length) return plan;
  let room = Math.trunc((p.money - trainingFloor(ai, race)) / MOT_ROUNDS);
  if (room <= 0) return plan;
  // per town: criminals (as the happiness update counts them) and free resident places less the homeless
  const ids = new Set(towns.map(t => t.id)), crim = new Map<number, number>(), free = new Map<number, number>();
  for (const e of w.entities) {
    if (!ids.has(e.town) || (e.oid >>> 16) !== race) continue;
    if ((e.oid & 0xffff) === U.Criminal && e.kind !== KIND_BUILDING) crim.set(e.town, (crim.get(e.town) ?? 0) + 1);
    else if (e.kind === KIND_BUILDING && e.alive && e.complete) {
      const r = w.rules.get(e.oid);
      if (r && r.residents > 0 && e.occupancy < r.residents) free.set(e.town, (free.get(e.town) ?? 0) + r.residents - e.occupancy);
    }
  }
  const want: [number, number, number][] = [];
  for (const t of towns) {
    const pct = motivationWanted(ai, t, crim.get(t.id) ?? 0, (free.get(t.id) ?? 0) - t.homeless.length);
    if (pct > 0) want.push([Math.trunc((pct * t.income) / 100), t.id, pct]);
  }
  want.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  for (const [m, id, pct] of want) {
    if (m > room) break;
    room -= m;
    plan.set(id, pct);
  }
  return plan;
}

/** upkeep of a building type of the town's race */
const upkeepOf = (ai: Ai, t: Town, type: number) => ruleOf(ai, t, type)?.money ?? 0;

// ---------------------------------------------------------------- need buildings

/** a need building is wanted this many people before the threshold */
export function needLead(threshold: number): number { return Math.max(NEED_LEAD_MIN, Math.trunc(threshold / NEED_LEAD_DIV)); }

/**
 * The need buildings (the planner's targets, economy.md 5.3): in the order of the town's need list
 * (by threshold), one more building of a type once the population is within `needLead` of the
 * threshold its staffed buildings have reached (the need entry's threshold: base x 2.2 per staffed
 * one, truncated each step), while every building of the type the town has is staffed (one at a
 * time: an unstaffed or unfinished one does not raise the threshold) and the town can take on its
 * upkeep (`affordable`, with what the farms and the earlier types took). Returns the queue
 * priority of each wanted type: NEED_PRIO_OPEN while its need is open (population at or above the
 * threshold), else NEED_PRIO_SOON; and the upkeep taken on.
 */
export function needTargets(ai: Ai, t: Town, c: Census, tg: number[], planned: number): { prio: Map<number, number>; planned: number } {
  const prio = new Map<number, number>();
  const P = t.population;
  for (const n of t.needs) {
    const ty = n.type;
    if (!NEED_TYPES.includes(ty) || ty >= tg.length) continue;
    if (c.all[ty] !== c.active[ty]) continue;
    if (P < n.threshold - needLead(n.threshold)) continue;
    const u = upkeepOf(ai, t, ty);
    if (!affordable(ai, t, u, planned)) continue;
    planned += u;
    tg[ty] = Math.max(tg[ty], c.all[ty] + 1);
    prio.set(ty, P >= n.threshold ? NEED_PRIO_OPEN : NEED_PRIO_SOON);
  }
  return { prio, planned };
}

/**
 * The planner's human-rule wants on top of the original's targets (only in its normal branch: more
 * than four completed buildings and no porter shortage, ai-diplomacy-trade.md 1.4): the luxury works
 * by consumption while the own luxury is wanted (round 2), farms for food, then the need buildings,
 * within the budget (`affordable`); and otherwise the luxury works held at the original's count for
 * its own farm target (the original builds one luxury works per farm; the farms added for food would
 * otherwise bring luxury works that compete for the same crops).
 * Returns the queue priorities of the types it wants with a priority of their own.
 */
export function humanTargets(ai: Ai, t: Town, c: Census, tg: number[]): Map<number, number> {
  if (c.completed <= 4 || c.porters * 10 < t.population) return new Map();
  let planned = 0, farmPrio = 0, luxPrio = 0;
  if (humanFood(ai)) {
    // the original's farm target (P > 40: 2, P >= 26: 1); its luxury target is the town's farm count
    const classicFarms = tg[B.Farm];
    tg[B.Luxury] = Math.min(tg[B.Luxury], classicFarms);
    // round 2: while the own luxury is wanted, the works by consumption (luxTarget) instead
    const lux = luxTarget(ai, t, c);
    if (lux.n >= 0) {
      tg[B.Luxury] = c.all[B.Luxury];
      if (lux.n > c.all[B.Luxury] && affordable(ai, t, upkeepOf(ai, t, B.Luxury), planned)) {
        tg[B.Luxury] = lux.n;
        planned += upkeepOf(ai, t, B.Luxury);
        luxPrio = lux.prio;
      }
    }
    const farms = farmTarget(ai, t, c, classicFarms);
    if (farms > classicFarms && farms > c.all[B.Farm] && affordable(ai, t, upkeepOf(ai, t, B.Farm), planned)) {
      tg[B.Farm] = farms;
      planned += upkeepOf(ai, t, B.Farm);
      farmPrio = FARM_PRIO_SHORT;
    }
  }
  // round 2: police where the criminals are, before the need buildings ahead of their thresholds
  const police = humanPolice(ai) ? policeTarget(ai, t, c, planned) : -1;
  if (police > tg[B.Police]) { tg[B.Police] = police; planned += upkeepOf(ai, t, B.Police); }
  const prio = humanNeedBuildings(ai) ? needTargets(ai, t, c, tg, planned).prio : new Map<number, number>();
  if (farmPrio) prio.set(B.Farm, farmPrio);
  if (luxPrio) prio.set(B.Luxury, luxPrio);
  if (police > 0 && police > c.all[B.Police]) prio.set(B.Police, Math.min(prio.get(B.Police) ?? NEED_PRIO_OPEN, NEED_PRIO_OPEN));
  return prio;
}

// ---------------------------------------------------------------- police (round 2)

/** the town's criminals alive (combat.md 12: they strike its porters; the station's officer arrests them) */
export function criminalsOf(ai: Ai, t: Town): number {
  let n = 0;
  for (const e of ai.w.entities) if (e.kind === KIND_UNIT && e.alive && e.town === t.id && (e.oid & 0xffff) === U.Criminal) n++;
  return n;
}

/**
 * Police where the criminals are (the planner's targets, round 2): a town with a criminal alive
 * and no police station (sites included) wants one, whatever its population (criminals live
 * mostly in towns of 25..35 people without a station, section 4); a town with more than
 * CRIM_PER_STATION criminals per staffed station, every station it has staffed, one more. Within
 * the budget (`affordable`), or regardless of it from POLICE_URGENT criminals on. Returns the
 * target, or -1 for no own want (the original's row and the need thresholds stay).
 */
export function policeTarget(ai: Ai, t: Town, c: Census, planned: number): number {
  const crim = criminalsOf(ai, t);
  if (!crim) return -1;
  const have = c.all[B.Police];
  let want = -1;
  if (have === 0) want = 1;
  else if (have === c.active[B.Police] && crim > CRIM_PER_STATION * have) want = have + 1;
  if (want < 0) return -1;
  return crim >= POLICE_URGENT || affordable(ai, t, upkeepOf(ai, t, B.Police), planned) ? want : -1;
}

// ---------------------------------------------------------------- research

/**
 * Inventions due first (the research order, after hunting): the farm's once a town of the nation
 * has FARM_RESEARCH_POP - RESEARCH_LEAD people, then each need building's in the order of its base
 * threshold (tavern 15, news 25, police 31, temple 35, culture 45) once a town of the nation is
 * within RESEARCH_LEAD people of that threshold.
 */
export function dueResearch(ai: Ai, t: Town, inv: (type: number) => number): number[] {
  const eco = ai.w.economy;
  let top = 0;
  for (const o of eco.towns) if (o && o.alive && o.race === t.race) top = Math.max(top, o.population);
  const list: [number, number][] = humanFood(ai) ? [[FARM_RESEARCH_POP, inv(B.Farm)]] : [];
  // round 2: the luxury works' invention, by the race's own luxury threshold (30). (The police
  // station's invention first while a criminal lives in a town of the nation was tried: it brought
  // the three-computer games' first raids earlier, enhanced-edition.md section 4, so the police
  // station keeps its place in the order of the need thresholds.)
  if (humanLuxury(ai)) list.push([eco.luxuryThresholds(t).find(([g]) => g === ownLux(t))?.[1] ?? 30, inv(B.Luxury)]);
  if (humanNeedBuildings(ai)) for (const ty of NEED_TYPES) { const r = ruleOf(ai, t, ty); if (r && r.needPop > 0) list.push([r.needPop, r.invention]); }
  list.sort((a, b) => a[0] - b[0]);
  return list.filter(([th, i]) => i >= 0 && top >= th - RESEARCH_LEAD).map(([, i]) => i);
}
