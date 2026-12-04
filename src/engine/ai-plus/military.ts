// Enhanced military (docs/game/enhanced-edition.md 2.9, 2.11): defence floor per town, a field
// army that gathers at a rally point, marches in legs as a group, waits at a staging point and
// attacks only with superiority, retreats when it is losing; small raids (Störtrupps) on the
// enemy's economy within a loss budget; warships patrolling their own coast.
//
// Jobs: the town military job (kind 0x34, every 50 ticks: intruders, threat, defence group,
// response), one persistent army job per nation (kind 0x35, every 50 ticks: the army's state
// machine, raids, the field pool at the rally) and the military part of the nation's think (every
// 150 ticks: training wants, target choice, launching armies and raids).
//
// Groups (ai-defs.ts `Grp`): 52 the town's defence group, 53 the nation's field army (the pool at
// the rally, the army on its march and the raid parties). Units of groups 50, 51, 54 and 61 are
// never touched; group-0 hunters the economy gang still needs and group-0 archers for open
// garrison places are left free.
//
// Everything acts through the player's tools: walks (each unit its own cell of a spiral, as the
// move order, but not marked as a player order, so members answer strikes), attack jobs, heal jobs
// of priests. Hostility only through `ai.hostile` (the one decision, which also knows the peace
// time). State: integers only (`MilNation`, `MilTown`), defaults filled on first use.
//
// Under the vision switch (2.13 "Step 2, round 4", `ai.plus.sight`) the nation acts only on its own
// knowledge: targets are the known towns with the defence seen there, the army, the raids and the
// threat count only what is in sight (and outposts seen), explorers go to unexplored land, and (round
// 6) a ship of the nation sails to look at a town across the water, or a transport carries an explorer
// over. With the switch off (`sight` null) every routine runs exactly as before.

import type { Job } from '../scheduler.ts';
import type { Entity } from '../world.ts';
import type { Town } from '../economy.ts';
import type { Ai, AiPlayer } from '../ai.ts';
import type { AiTown } from '../ai-town.ts';
import { aliveTown, attackTarget, AI_ATTACK_DELAY } from '../ai-town.ts';
import { AiJob, Grp, U, B, KIND_UNIT, KIND_BUILDING, KIND_NATURE } from '../ai-defs.ts';
import { NJ, ShipType } from '../naval.ts';
import type { AiPlus } from './index.ts';
import { mixValue } from './mix.ts';
import { humanNeedBuildings } from './needs.ts';
import { DEF_FRESH, SIGHT_EVERY, type TownRecord } from './sight.ts';
import { CLASS_WATER } from '../../world/terrain.ts';

// ---------------------------------------------------------------- state

/** per-nation military state (integers only) */
export interface MilNation {
  v: number;
  /** the nation's army job (kind 0x35), 0 none */
  job: number;
  /** counters: armies launched, raids launched, armies that took their target town, retreats, raiders lost, army members lost */
  st: number[];
  /** army: phase (0 gathering at the rally, 1 marching, 2 attacking), target town, target point, staging point, waypoint */
  ph: number; tgt: number; tx: number; ty: number; sx: number; sy: number; wx: number; wy: number;
  /** tick the current leg / phase started, tick of the launch, fighters at the launch */
  leg: number; t0: number; n0: number;
  /** army members (join order) */
  mem: number[];
  /** the rally: home town, point, and the town it faces (-1 none) */
  home: number; rx: number; ry: number; aim: number;
  /** raid parties: [target object, phase 0 out / 1 hit, start tick, target race, member ids...] */
  raids: number[][];
  /** loss budget: start of the current 3,000-tick bucket; fighters trained and raiders lost per bucket (6 buckets = 18,000 ticks) */
  bt: number; tr: number[]; rl: number[];
  /** the nation's fighters at the last think (ascending ids): new ids are trained units */
  fid: number[];
  /** tick of the last raid, of the last army's end; the last retreat [town, tick] */
  lastRaid: number; lastEnd: number; back: number[];
  /** per race: recent attacks on the nation x 16 (decaying), tick of the last one (-1 never) */
  grudge: number[]; hit: number[];
  /** per race: tick the nation's army last took a town of that race (-1 never; diplomacy: a victory satisfies) */
  won: number[];
  /** scouts sent exploring */
  exp: number[];
}

/** per-town military state (integers only) */
export interface MilTown {
  v: number;
  /** strongest hostile power seen in or near the territory and when (6,000-tick memory) */
  thr: number; thrT: number;
  /** the defence power wanted at the last evaluation */
  floor: number;
  /** job phase counter; 1 while the town is under attack; tick it last called the field army for help */
  ph: number; uat: number; help: number;
}

export const newMilNation = (): MilNation => ({
  v: 1, job: 0, st: [0, 0, 0, 0, 0, 0], ph: 0, tgt: -1, tx: 0, ty: 0, sx: 0, sy: 0, wx: 0, wy: 0, leg: 0, t0: 0, n0: 0, mem: [],
  home: -1, rx: 0, ry: 0, aim: -1, raids: [], bt: 0, tr: [0, 0, 0, 0, 0, 0], rl: [0, 0, 0, 0, 0, 0], fid: [],
  lastRaid: -100000, lastEnd: -100000, back: [-1, -100000], grudge: [0, 0, 0], hit: [-1, -1, -1], won: [-1, -1, -1], exp: [],
});
export const newMilTown = (): MilTown => ({ v: 1, thr: 0, thrT: 0, floor: 0, ph: 0, uat: 0, help: -100000 });
export function digestMilNation(s: MilNation, mix: (n: number) => void): void { mixValue(s, mix); }
export function digestMilTown(s: MilTown, mix: (n: number) => void): void { mixValue(s, mix); }

/** fill missing fields with their defaults (skeleton states, older saves) */
function fill<T extends object>(s: T, def: T): T {
  const o = s as Record<string, unknown>;
  for (const [k, v] of Object.entries(def)) if (o[k] === undefined || o[k] === null) o[k] = v;
  return s;
}
export function milNation(plus: AiPlus, race: number): MilNation { const n = plus.nation(race); return (n.mil = fill(n.mil, newMilNation())); }
export function milTown(plus: AiPlus, id: number): MilTown { const t = plus.town(id); return (t.mil = fill(t.mil, newMilTown())); }

// ---------------------------------------------------------------- personalities (2.9 "Profiles")

/**
 * The original's six profiles as personalities: defence factor (percent of the base floor),
 * attack superiority (percent), raid interval (0 = no raids), minimum army, whether it attacks
 * first (the builder only answers attacks), the offensive troop formula of the original
 * (K = (P - base) / div, ADT 2.3) with `base` raised so the town builds up first.
 */
export interface Persona { def: number; sup: number; raid: number; min: number; first: boolean; base: number; div: number; divOut: number }
export const PERSONA: Persona[] = [
  { def: 100, sup: 120, raid: 3000, min: 8, first: true, base: 12, div: 5, divOut: 4 },    // 0 aggressive
  { def: 110, sup: 150, raid: 6000, min: 8, first: true, base: 14, div: 6, divOut: 4 },    // 1 opportunist: the weakest target
  { def: 140, sup: 200, raid: 12000, min: 10, first: true, base: 14, div: 8, divOut: 5 },  // 2 cautious
  { def: 110, sup: 150, raid: 3000, min: 6, first: true, base: 12, div: 6, divOut: 4 },    // 3 raider: raids often, small main attacks
  { def: 160, sup: 150, raid: 0, min: 10, first: false, base: 14, div: 8, divOut: 5 },     // 4 builder: never attacks first
  { def: 110, sup: 150, raid: 6000, min: 8, first: true, base: 12, div: 6, divOut: 4 },    // 5 escalating: the army grows with time
];

// ---------------------------------------------------------------- difficulty (2.12)

/**
 * The difficulty levels of the Enhanced computer player (`World.difficulty`, chosen in the world
 * parameters), applied on top of the personalities. Normal is the identity: every number leaves
 * the personality's value as it is, so Normal plays exactly as before the setting existed.
 */
export interface Level {
  /** attack superiority: percent of the personality's, and the least it may become (percent) */
  sup: number; supMin: number;
  /** raids: percent of the personality's interval; parties out at once; the loss budget (raiders lost below the fighters trained / budget) */
  raid: number; parties: number; budget: number;
  /** added to the personality's minimum army (never below 6 by it, nor below the personality's own) */
  min: number;
  /** no main attack before this tick, no raid before this tick */
  firstArmy: number; firstRaid: number;
  /** offence troops (C, K = (P - base) / div): added to the base, percent of both divisors (at least 2) */
  base: number; div: number;
  /** the defence factor: percent of the personality's */
  def: number;
  /** extra offence heads per town: one per this much gold of the nation (0 none), at most `goldMax` */
  gold: number; goldMax: number;
  /** diplomacy: added to the personality's tendency (tenths, diplomacy.ts) */
  bias: number;
  /** expansion (expansion.ts): a new town when the smallest has more people than this; outposts for size: one per this many people */
  found: number; perOutpost: number;
  /** founding (expansion.ts): at least this many ticks between two new towns, and at most this many living towns */
  foundGap: number; maxTowns: number;
}
export const DIFFICULTY: readonly Level[] = [
  // 0 Leicht: needs a larger superiority, attacks later and with fewer troops, raids rarely, alone and
  //   later, leans to peace; the defence and the economy as on Normal
  { sup: 150, supMin: 100, raid: 200, parties: 1, budget: 5, min: 4, firstArmy: 48000, firstRaid: 30000, base: 4, div: 150, def: 100, gold: 0, goldMax: 0, bias: 150, found: 25, perOutpost: 20, foundGap: 15000, maxTowns: 4 },
  // 1 Normal: the personalities as they are
  { sup: 100, supMin: 100, raid: 100, parties: 2, budget: 3, min: 0, firstArmy: 0, firstRaid: 0, base: 0, div: 100, def: 100, gold: 0, goldMax: 0, bias: 0, found: 25, perOutpost: 20, foundGap: 9000, maxTowns: 6 },
  // 2 Schwer: attacks with less superiority and earlier, raids more often within the same loss
  //   budget, trains more offence (and more with the gold it piles up), keeps more defence, leans to
  //   war, founds and expands earlier
  { sup: 85, supMin: 110, raid: 50, parties: 3, budget: 3, min: -2, firstArmy: 0, firstRaid: 0, base: -2, div: 75, def: 110, gold: 20000, goldMax: 10, bias: -150, found: 20, perOutpost: 15, foundGap: 6000, maxTowns: 8 },
];
/** the world's difficulty level (Normal for anything else) */
export const levelOf = (ai: Ai): Level => DIFFICULTY[ai.w.difficulty] ?? DIFFICULTY[1];
const pct = (v: number, p: number) => Math.trunc((v * p) / 100);

/** the personality of a computer player with the world's difficulty applied (Normal: unchanged) */
export function persona(ai: Ai, ps: AiPlayer): Persona {
  return withLevel(PERSONA[ps.profile] ?? PERSONA[0], levelOf(ai));
}
/** a personality with a difficulty level applied */
export function withLevel(p: Persona, L: Level): Persona {
  return {
    ...p, def: pct(p.def, L.def), sup: Math.max(L.supMin, pct(p.sup, L.sup)), raid: pct(p.raid, L.raid),
    min: Math.max(Math.min(6, p.min), p.min + L.min), base: p.base + L.base,
    div: Math.max(2, pct(p.div, L.div)), divOut: Math.max(2, pct(p.divOut, L.div)),
  };
}
/** minimum army size; the escalating profile's grows with game time; `add`: the difficulty's addition */
export function minArmy(profile: number, tick: number, add = 0): number {
  const p = PERSONA[profile] ?? PERSONA[0];
  const min = Math.max(Math.min(6, p.min), p.min + add);
  return profile === 5 ? Math.min(30 + add, min + Math.trunc(tick / 20000)) : min;
}

// ---------------------------------------------------------------- constants

const FIGHTERS = [U.Hunter, 29, 30, 31, 32, 33, 34, 35, 36];
const isFighterType = (ty: number) => ty === U.Hunter || (ty >= U.Archer && ty <= U.LastSoldier);
/** raid party types (fast units: hunters, archers) */
const RAIDERS = [U.Hunter, U.Archer];
/** raid targets: porters, builders, farmers, woodcutters, stonemasons */
const CIVIL = [U.Porter, U.Builder, U.Farmer, U.Woodcutter, U.Stonemason];
/** the original's important list (ADT 2.5 step 2) */
const IMPORTANT = [B.Barracks, B.School, B.Lab, B.LargeOutpost, B.SmallOutpost, B.TownHall];
const ATTACK = 0x08, GARRISON_FIRE = 0x1b;
/** army: radius around the target point, legs, waits */
const R = 40, LEG = 30, LEG_WAIT = 600, ARRIVE = 8, ATTACK_MAX = 9000, MARCH_MAX = 9000;
/** raids: the longest raid, the danger radius */
const RAID_MAX = 2400, RAID_DANGER = 12;
const BUCKET = 3000, BUCKETS = 6;

// ---------------------------------------------------------------- small helpers

const typeOf = (e: Entity) => e.oid & 0xffff;
const raceOf = (e: Entity) => e.oid >>> 16;

function job(ai: Ai, u: Entity): Job | undefined { const j = u.job ? ai.w.sched.get(u.job) : undefined; return j && !j.cancelled ? j : undefined; }
const idle = (ai: Ai, u: Entity) => !job(ai, u) && !u.path && u.inside < 0;
const attacking = (ai: Ai, u: Entity) => job(ai, u)?.kind === ATTACK;
/** the two cells lie on one landmass (add-on worlds: one island): a walk's reach (2.9 "Reach") */
const sameArea = (ai: Ai, ax: number, ay: number, bx: number, by: number) => (ai.w.addon ? ai.w.islandAt(ax, ay) === ai.w.islandAt(bx, by) : ai.w.sameLand(ax, ay, bx, by));

/** the nation's living towns that have AI state */
function townsOf(ai: Ai, race: number): Town[] {
  const p = ai.w.economy.players[race];
  if (!p) return [];
  return p.towns.map(id => ai.w.economy.towns[id]).filter((t): t is Town => !!t && t.alive && !!ai.town(t.id));
}

/** point at distance d from (ax, ay) toward (bx, by), integer scaling on the game's distance (max + min / 2) */
function toward(ai: Ai, ax: number, ay: number, bx: number, by: number, d: number): [number, number] {
  const dx = ai.wrap(bx - ax), dy = ai.wrap(by - ay);
  const len = Math.max(1, ai.dist(ax, ay, bx, by));
  if (d >= len) return [ai.mask(bx), ai.mask(by)];
  return [ai.mask(ax + Math.trunc((dx * d) / len)), ai.mask(ay + Math.trunc((dy * d) / len))];
}

/** first free cell (no unit, building, nature, water) of the square spiral around (x, y), not in `taken` */
function freeCell(ai: Ai, x: number, y: number, taken?: Set<number>, maxRing = 24): [number, number] | null {
  const w = ai.w, n = w.size;
  for (let r = 0; r <= maxRing; r++) {
    for (let k = 0; k < (r ? 8 * r : 1); k++) {
      const [px, py] = ringCell(x, y, r, k);
      const cx = ai.mask(px), cy = ai.mask(py);
      if (taken?.has(cy * n + cx)) continue;
      if (w.motion.free(cx, cy)) return [cx, cy];
    }
  }
  return null;
}
/** the k-th cell of the square ring of half-size r (ai-defs `ring` order) */
function ringCell(x: number, y: number, r: number, k: number): [number, number] {
  if (r === 0) return [x, y];
  const s = 2 * r;
  if (k < s) return [x + r, y - r + k];
  k -= s; if (k < s) return [x + r - k, y + r];
  k -= s; if (k < s) return [x - r, y + r - k];
  k -= s; return [x - r + k, y - r];
}

/**
 * Walk a group to (x, y): each unit to its own free cell of the spiral around it (the move
 * order's spiral, units-and-jobs.md 3.2), an ordinary follow-path walk that is not a player
 * order, so members answer strikes on the way. A unit already walking to its cell is left alone.
 */
function moveGroup(ai: Ai, units: Entity[], x: number, y: number, delay = 2): void {
  const w = ai.w, n = w.size, taken = new Set<number>();
  for (const u of units) {
    if (!u.alive || u.inside >= 0) continue;
    const c = freeCell(ai, x, y, taken);
    if (!c) return;
    taken.add(c[1] * n + c[0]);
    if (u.path && u.goalX === c[0] && u.goalY === c[1] && !job(ai, u)) continue;
    w.logistics.cancelJob(u);
    ai.walkToward(u, c[0], c[1], delay);
  }
}

/** a unit's power for fights (ADT 2.1 army power): HP x 100 + max x 500 / cooldown; priests 0 */
const pow = (ai: Ai, e: Entity) => (e.alive ? ai.power(e) : 0);
function sumPow(ai: Ai, l: Entity[]): number { let s = 0; for (const e of l) s += pow(ai, e); return s; }

/** power of a unit type of a race at full health */
function typePow(ai: Ai, race: number, ty: number): number {
  const r = ai.w.rules.get(((race << 16) | ty) >>> 0);
  const wp = r && r.weapon >= 0 ? ai.w.weapons[r.weapon] : undefined;
  return r && wp ? r.hp * 100 + Math.trunc((wp.max * 500) / Math.max(1, wp.cooldown)) : 0;
}

function alive(ai: Ai, ids: number[]): Entity[] {
  const out: Entity[] = [];
  for (const id of ids) { const e = ai.w.get(id); if (e && e.alive && e.kind === KIND_UNIT) out.push(e); }
  return out;
}

function centre(ai: Ai, l: Entity[]): [number, number] {
  // the member nearest to the mean of the first member's wrapped offsets
  const [x0, y0] = ai.cell(l[0]);
  let sx = 0, sy = 0;
  for (const u of l) { const [x, y] = ai.cell(u); sx += ai.wrap(x - x0); sy += ai.wrap(y - y0); }
  return [ai.mask(x0 + Math.trunc(sx / l.length)), ai.mask(y0 + Math.trunc(sy / l.length))];
}

// ---------------------------------------------------------------- the world as the military sees it

interface View {
  /** armed units (not priests) outside buildings, per race */
  armed: Entity[][];
  /** completed outposts per race with their garrison power, occupants and range */
  outposts: { b: Entity; pow: number; n: number; range: number; x: number; y: number }[][];
}

/**
 * One view per tick, shared by the jobs that run in it while no object was added or removed
 * (derived data, not state; the same on every machine)
 */
const views = new WeakMap<Ai, { tick: number; n: number; v: View }>();
function view(ai: Ai): View {
  const hit = views.get(ai), n = ai.w.entities.length;
  if (hit && hit.tick === ai.w.tick && hit.n === n) return hit.v;
  const v = makeView(ai);
  views.set(ai, { tick: ai.w.tick, n, v });
  return v;
}

function makeView(ai: Ai): View {
  const w = ai.w;
  const armed: Entity[][] = [[], [], []];
  const gar = new Map<number, number>(), occ = new Map<number, number>();
  const posts: Entity[] = [];
  for (const e of w.entities) {
    if (!e.alive) continue;
    const r = raceOf(e);
    if (r > 2) continue;
    if (e.kind === KIND_UNIT) {
      if (e.inside >= 0) occ.set(e.inside, (occ.get(e.inside) ?? 0) + 1);
      const p = ai.power(e);
      if (p <= 0) continue;
      if (e.inside < 0) armed[r].push(e);
      else gar.set(e.inside, (gar.get(e.inside) ?? 0) + p);
    } else if (e.kind === KIND_BUILDING && e.complete && (typeOf(e) === B.SmallOutpost || typeOf(e) === B.LargeOutpost)) posts.push(e);
  }
  const outposts: View['outposts'] = [[], [], []];
  for (const b of posts) {
    const [x, y] = ai.cell(b);
    outposts[raceOf(b)].push({ b, pow: gar.get(b.id) ?? 0, n: occ.get(b.id) ?? 0, range: w.rules.get(b.oid)?.radius || 15, x, y });
  }
  return { armed, outposts };
}

/**
 * The world as nation `race` knows it (the vision switch, 2.13 round 4): the other nations' armed
 * units only in sight, their outposts only once seen; its own as they are. Without the switch the
 * shared view itself. One per nation and tick (derived data, not state).
 */
const nationViews = new WeakMap<Ai, Map<number, { tick: number; n: number; v: View }>>();
function viewFor(ai: Ai, race: number): View {
  const v = view(ai), s = ai.plus.sight;
  if (!s) return v;
  let c = nationViews.get(ai);
  if (!c) nationViews.set(ai, c = new Map());
  const n = ai.w.entities.length, hit = c.get(race);
  if (hit && hit.tick === ai.w.tick && hit.n === n) return hit.v;
  const fv: View = {
    armed: v.armed.map((l, r) => (r === race ? l : l.filter(e => s.sees(race, e)))),
    outposts: v.outposts.map((l, r) => (r === race ? l : l.filter(o => s.seenBuilding(race, o.b) || s.sees(race, o.b)))),
  };
  c.set(race, { tick: ai.w.tick, n, v: fv });
  return fv;
}

/** power of race r near (x, y): armed units outside within `rad`, plus 2 x the garrisons of its outposts within `rad` (or whose range reaches the point) */
function powerNear(ai: Ai, v: View, r: number, x: number, y: number, rad: number, ranges = false): number {
  let s = 0;
  for (const e of v.armed[r]) { const [ex, ey] = ai.cell(e); if (ai.dist(ex, ey, x, y) < rad) s += ai.power(e); }
  for (const o of v.outposts[r]) if (ai.dist(o.x, o.y, x, y) < (ranges ? Math.max(rad, o.range + 1) : rad)) s += 2 * o.pow;
  return s;
}

// ---------------------------------------------------------------- the nation's think (every 150 ticks)

/** the military part of the nation's think; true: handled (the Classic part does not run) */
export function militaryThink(plus: AiPlus, ps: AiPlayer): boolean {
  const ai = plus.ai, w = ai.w, race = ps.race, tick = w.tick;
  const p = w.economy.players[race];
  const m = milNation(plus, race);
  if (!p || p.defeated) return true;
  const towns = townsOf(ai, race);
  if (!towns.length) return true;
  budget(ai, m, race, tick);
  for (let r = 0; r < 3; r++) m.grudge[r] -= m.grudge[r] >> 4;
  const per = persona(ai, ps), L = levelOf(ai);
  const sight = plus.sight;
  for (const t of towns) {
    const s = ai.town(t.id)!;
    offenceWants(ai, ps, m, per, t, s);
    if (!sight) scouts(ai, ps, m, t, s);
  }
  // the vision switch: explorers for the nation (2.13 round 4)
  if (sight) explorers(plus, ps, m, towns);
  calm(ai, m, race);
  ensureJob(ai, m, race);
  const v = viewFor(ai, race);
  // the target the rally faces, and a launch when the army is ready
  const pool = poolUnits(ai, m, race);
  const cut = { n: 0 };
  const ranked = rankTargets(plus, ps, m, v, towns, cut);
  // every enemy town out of reach (another landmass, no ships): no offensive troops (2.9 "Reach")
  if (!ranked.length && cut.n) for (const t of towns) { const s = ai.town(t.id)!; for (const ty of FIGHTERS) s.C[ty] = 0; s.C[U.Priest] = 0; }
  const best = ranked[0];
  const kept = ranked.find(c => c.t.id === m.aim);
  setRally(ai, m, towns, kept && best && kept.score <= best.score + Math.abs(best.score >> 2) ? kept.t : best ? best.t : undefined);
  // the vision switch, add-on: a ship looks at a target across the water, or a transport carries an
  // explorer over to look at a town hall no ship can see (2.13 round 6)
  if (sight && w.addon) { shipLook(plus, ps, towns, ranked); if (SCOUT_FERRY) ferryScout(plus, ps, m, towns); }
  // Leicht: no main attack before its first tick (2.12)
  if (m.ph === 0 && best && tick >= L.firstArmy) {
    const gathered = pool.filter(u => typeOf(u) !== U.Priest && ai.distTo(u, m.rx, m.ry) <= 15 && !u.path);
    const mine = sumPow(ai, gathered);
    // (the vision switch: only a town whose defence was seen lately, `def` -1 otherwise)
    const ready = ranked.find(c => c.def >= 0 && attackReady(mine, gathered.length, c.def, per.sup, minArmy(ps.profile, tick, L.min)));
    if (ready && !stalled(ai, towns)) launch(ai, m, race, ready.t, [...gathered, ...pool.filter(u => typeOf(u) === U.Priest)]);
  }
  considerRaid(ai, ps, m, per, v, pool);
  return true;
}

/** a main attack may start: the gathered army's power at least `sup` % of the target's defence and at least `min` units (2.9) */
export function attackReady(armyPow: number, units: number, defence: number, sup: number, min: number): boolean {
  return units >= min && armyPow * 100 >= defence * sup && armyPow > 0;
}

/** the economy is stalled: no town with a completed school or barracks (losses cannot be replaced) */
function stalled(ai: Ai, towns: Town[]): boolean {
  return !towns.some(t => ai.list(t, B.School).some(b => b.complete) || ai.list(t, B.Barracks).some(b => b.complete));
}

/** new fighters since the last think count as trained; the 3,000-tick buckets roll over */
function budget(ai: Ai, m: MilNation, race: number, tick: number): void {
  while (tick - m.bt >= BUCKET) {
    m.bt += BUCKET;
    m.tr.unshift(0); m.tr.length = BUCKETS;
    m.rl.unshift(0); m.rl.length = BUCKETS;
    if (tick - m.bt > BUCKET * BUCKETS) m.bt = tick - (tick % BUCKET);
  }
  const now: number[] = [];
  for (const e of ai.w.entities) if (e.kind === KIND_UNIT && e.alive && raceOf(e) === race && e.owner === race && isFighterType(typeOf(e))) now.push(e.id);
  const old = new Set(m.fid);
  let fresh = 0;
  for (const id of now) if (!old.has(id)) fresh++;
  m.tr[0] += fresh;
  m.fid = now;
}

/** raids may go out: raiders lost in the last 18,000 ticks below a third (`share` 3; the difficulty's budget) of the fighters trained then (2.9) */
export function raidBudget(trained: number[], lost: number[], share = 3): boolean {
  const t = trained.reduce((a, b) => a + b, 0), l = lost.reduce((a, b) => a + b, 0);
  return l * share < t;
}

// ---------------------------------------------------------------- training wants (C) and scouts

/**
 * Offensive troop wants (C, ADT 2.3 with the personality's numbers): K = (P - base) / div (div
 * smaller while an army is out; the escalating profile's shrinks with time); the strongest
 * trainable soldier type gets half, the next half of the rest, ...; hunters min(5, rest). The
 * builder trains none until someone attacked it. Priests: one per town once the nation has 8
 * fighters, two from 20.
 */
function offenceWants(ai: Ai, ps: AiPlayer, m: MilNation, per: Persona, t: Town, s: AiTown): void {
  for (const ty of FIGHTERS) s.C[ty] = 0;
  s.C[U.Priest] = 0;
  const tick = ai.w.tick;
  const attacked = m.hit.some(h => h >= 0 && tick - h < 18000);
  if (!per.first && !attacked) return;
  const P = t.population;
  if (P <= per.base) return;
  let div = m.ph ? per.divOut : per.div;
  if (ps.profile === 5) div = Math.max(3, div - Math.trunc(tick / 40000));
  let K = Math.trunc((P - per.base) / div);
  // Schwer: the gold the nation piles up buys more soldiers (2.12)
  const L = levelOf(ai);
  if (L.gold > 0) K += Math.min(L.goldMax, Math.trunc((ai.w.economy.players[t.race]?.money ?? 0) / L.gold));
  for (let ty = U.LastSoldier; ty >= U.Archer; ty--) {
    if (!ai.trainable(t, ty)) continue;
    const share = Math.trunc(K / 2);
    s.C[ty] = share;
    K -= share;
  }
  s.C[U.Hunter] = Math.min(5, K);
  const field = m.fid.length;
  if (field >= 8 && ai.trainable(t, U.Priest)) s.C[U.Priest] = field >= 20 ? 2 : 1;
}

/**
 * Scouts (C[24]): profiles 0 and 1 keep one scout exploring from population 16; the original's
 * quirk of sending every idle scout (watchtower scouts too, ADT 2.3) is gone: at most `want`
 * explorers per nation.
 */
function scouts(ai: Ai, ps: AiPlayer, m: MilNation, t: Town, s: AiTown): void {
  const want = (ps.profile === 0 || ps.profile === 1) && t.population > 15 ? 1 : 0;
  s.C[U.Scout] = want;
  m.exp = m.exp.filter(id => { const e = ai.w.get(id); return !!e && e.alive && job(ai, e)?.kind === AiJob.Explore; });
  if (m.exp.length >= want) return;
  for (const e of ai.w.entities) {
    if (m.exp.length >= want) break;
    if (e.kind === KIND_UNIT && e.town === t.id && typeOf(e) === U.Scout && raceOf(e) === t.race && ai.free(e)) {
      ai.w.logistics.assign(e, AiJob.Explore, 1 + (ai.rand() % 5), [0, 0, 0, 0]);
      m.exp.push(e.id);
    }
  }
}

/**
 * Explorers under the vision switch (2.13 round 4, "Scouts"): none until the nation's largest town has
 * 16 people, then one, two while the largest town has more than 40 people and another living nation
 * has no known town; every personality; none any more (the living ones go on, the dead are not
 * replaced) once no explorer goal is left on the landmass of a town of the nation and the town the
 * rally faces needs no look an explorer can walk to (`scoutLook`, round 6: a look across the water is a
 * ship's). The largest town trains them (C[24] = the explorers wanted less those of
 * the other towns); free scouts of any town are sent first (the largest town's first), watchtower
 * scouts are inside and never taken.
 */
function explorers(plus: AiPlus, ps: AiPlayer, m: MilNation, towns: Town[]): void {
  const ai = plus.ai, w = ai.w, sight = plus.sight!, race = ps.race;
  let large = towns[0];
  for (const t of towns) if (t.population > large.population) large = t;
  let want = 0;
  if (large.population > 15) {
    want = 1;
    const recs = sight.records(race);
    if (large.population > 40 && [0, 1, 2].some(r => r !== race && ai.living(r) && !recs.some(k => k.race === r))) want = 2;
    const posts = foreignPosts(ai, race);
    if (!scoutLook(plus, race, towns) && !towns.some(t => exploreCell(plus, race, t.x, t.y, posts, () => 0))) want = 0;
  }
  m.exp = m.exp.filter(id => { const e = w.get(id); return !!e && e.alive && job(ai, e)?.kind === AiJob.Explore; });
  // (round 6: an explorer on his way across the water still counts)
  const fer = SCOUT_FERRY && w.addon ? ferried(ai, race) : [];
  let others = 0;
  for (const id of m.exp) if (w.get(id)!.town !== large.id) others++;
  for (const e of fer) if (e.town !== large.id) others++;
  for (const t of towns) ai.town(t.id)!.C[U.Scout] = t === large ? Math.max(0, want - others) : 0;
  if (m.exp.length + fer.length >= want) return;
  for (const t of [large, ...towns.filter(o => o !== large)]) {
    for (const e of w.entities) {
      if (m.exp.length >= want) return;
      if (e.kind === KIND_UNIT && e.town === t.id && typeOf(e) === U.Scout && raceOf(e) === race && ai.free(e)) {
        w.logistics.assign(e, AiJob.Explore, 1 + (ai.rand() % 5), [0, 0, 0, 0]);
        m.exp.push(e.id);
      }
    }
  }
}

/**
 * An explorer's next leg under the vision switch (the explore job 0x28, 2.13 round 4 "Scouts"): the
 * last goal, when still unexplored and the scout more than 12 cells from it, is given up; the new goal is the best unexplored cell of the
 * 8-cell grid on the scout's landmass (`scoutGoal`), the walk to the first free cell of the spiral
 * around it with the original's first plan 1 + rand() % 5 ticks later. Data [goal x, goal y, a walk
 * was made, legs]. Undefined (the original's random cell): the switch is off, the unit is no scout of
 * a nation with a knowledge, or nothing is left to look at.
 */
export function scoutLeg(plus: AiPlus, u: Entity, j: Job): number | undefined {
  const ai = plus.ai, w = ai.w, sight = plus.sight;
  const race = raceOf(u);
  if (!sight || !sight.nation(race) || typeOf(u) !== U.Scout || u.owner !== race) return undefined;
  const d = j.data;
  // (a scout that stands at its goal sees it at the next update; one farther than 12 cells did not get there)
  if (d[2] && !sight.explored(race, d[0], d[1]) && ai.distTo(u, d[0], d[1]) > 12) sight.giveUp(race, d[0], d[1]);
  const goal = scoutGoal(plus, race, u);
  if (!goal) return undefined;
  const c = w.naval.spiral(goal[0], goal[1], 8, (px, py) => w.blocked[(ai.mask(py) << w.bits) | ai.mask(px)] === 0) ?? goal;
  const delay = 1 + (ai.rand() % 5);
  d[0] = goal[0]; d[1] = goal[1]; d[2] = 0; d[3] = (d[3] ?? 0) + 1;
  if (w.follow(u, c[0], c[1], 0, delay)) d[2] = 1;
  return delay;
}

/**
 * The explorer's goal (2.13 round 4 "Scouts"): first a look at the town the rally faces (`aim`), when the
 * nation is hostile to it, it stands on the scout's landmass (add-on: its island) and its town hall was
 * not in sight in the last DEF_FRESH ticks: 12 cells short of its town hall toward the scout; else, of the
 * cells every 8 cells (offset 4), those not explored, not water, on its landmass, not given up and out of
 * the range + 4 of every outpost seen of another nation, the one with the smallest cost: the distance
 * from the scout plus half the distance from the nation's nearest town, less 60 within 30 cells of the
 * last sighting of a unit of a nation with no known town, plus 40 within 24 cells of another explorer's
 * goal. None left: 12 cells short of the town hall of the known foreign town on its landmass looked at
 * longest ago, when that point is out of the outposts' range; else null.
 */
export function scoutGoal(plus: AiPlus, race: number, u: Entity): [number, number] | null {
  const ai = plus.ai, w = ai.w, sight = plus.sight!, n = sight.nation(race)!;
  const [ux, uy] = ai.cell(u);
  const towns = townsOf(ai, race);
  const m = milNation(plus, race);
  const goals: [number, number][] = [];
  for (const id of m.exp) {
    if (id === u.id) continue;
    const e = ai.w.get(id), oj = e ? job(ai, e) : undefined;
    if (oj && oj.kind === AiJob.Explore && oj.data[2]) goals.push([oj.data[0], oj.data[1]]);
  }
  const recs = sight.records(race);
  const land = (x: number, y: number) => (w.addon ? w.islandAt(x, y) === w.islandAt(ux, uy) : w.sameLand(ux, uy, x, y));
  // first a look at the town the rally faces when its town hall was not in sight lately (a main attack
  // needs it) and the nation is hostile to it
  const look = lookWanted(plus, race, m);
  if (look && land(look.x, look.y)) return toward(ai, look.x, look.y, ux, uy, 12);
  const hints: [number, number][] = [];
  for (let r = 0; r < 3; r++) if (r !== race && n.hint[3 * r + 2] >= 0 && !recs.some(k => k.race === r)) hints.push([n.hint[3 * r], n.hint[3 * r + 1]]);
  const posts = foreignPosts(ai, race);
  const best = exploreCell(plus, race, ux, uy, posts, (gx, gy) => {
    let c = ai.dist(ux, uy, gx, gy), dt = Infinity;
    for (const t of towns) dt = Math.min(dt, ai.dist(t.x, t.y, gx, gy));
    if (dt < Infinity) c += dt >> 1;
    for (const [hx, hy] of hints) if (ai.dist(hx, hy, gx, gy) < 30) { c -= 60; break; }
    for (const [ox, oy] of goals) if (ai.dist(ox, oy, gx, gy) < 24) { c += 40; break; }
    return c;
  });
  if (best) return best;
  let old: [number, number] | null = null, oldLook = Infinity;
  for (const k of recs) {
    if (!land(k.x, k.y) || k.look >= oldLook) continue;
    const p = toward(ai, k.x, k.y, ux, uy, 12);
    if (!inRange(ai, posts, p[0], p[1])) { old = p; oldLook = k.look; }
  }
  return old;
}

/** the town the rally faces when the nation is hostile to it and its town hall was not in sight in the last DEF_FRESH ticks (a main attack needs a look) */
function lookWanted(plus: AiPlus, race: number, m: MilNation): TownRecord | undefined {
  const ai = plus.ai, k = m.aim >= 0 ? plus.sight?.record(race, m.aim) : undefined;
  return k && ai.hostile(race, k.race) && !(k.look >= 0 && ai.w.tick - k.look <= DEF_FRESH) ? k : undefined;
}

/**
 * The look an explorer can make (2.13 round 6): the town the rally faces needs a look (`lookWanted`)
 * and stands on the landmass (add-on worlds: the island) of one of the nation's towns (`towns`; all
 * living ones when not given), or it is a look an explorer carried over makes (`ferryLook`). Any other
 * look across the water is a ship's (`shipLook`), so it keeps no explorer wanted. On maps without
 * water between the towns every target is on such a landmass.
 */
export function scoutLook(plus: AiPlus, race: number, towns?: Town[]): TownRecord | undefined {
  const ai = plus.ai, look = lookWanted(plus, race, milNation(plus, race)), mine = towns ?? townsOf(ai, race);
  return look && mine.some(t => sameArea(ai, t.x, t.y, look.x, look.y)) ? look : ferryLook(plus, race, mine);
}

/**
 * Round 6, second part (measured on its own, section 4): a transport carries an explorer across the
 * water to look at a town hall no ship of the nation can see from the sea. Off: only the ship's look.
 */
export const SCOUT_FERRY = true;

/**
 * The look an explorer carried over makes (2.13 round 6, add-on worlds, `SCOUT_FERRY`): the town the
 * rally faces needs a look, stands on an island without a town of the nation, the nation has a transport
 * and none of its transports (whose sight is the largest of the ships') can see the town hall from the
 * sea (`lookPoint`)
 */
function ferryLook(plus: AiPlus, race: number, towns: Town[]): TownRecord | undefined {
  const ai = plus.ai, w = ai.w;
  if (!SCOUT_FERRY || !w.addon || !plus.sight) return undefined;
  const look = lookWanted(plus, race, milNation(plus, race));
  if (!look || towns.some(t => sameArea(ai, t.x, t.y, look.x, look.y))) return undefined;
  let any = false;
  for (const e of w.entities) {
    if (e.kind !== KIND_UNIT || !e.alive || e.owner !== race || raceOf(e) !== race || typeOf(e) !== ShipType.Transport) continue;
    if (lookPoint(ai, e, look.x, look.y, [])) return undefined;
    any = true;
  }
  return any ? look : undefined;
}

/**
 * the nation's scouts on their way across the water: waiting for a ship, going aboard one, aboard, or
 * leaving one (the go-to and leave jobs count only with a ship as their object: the same job kinds take
 * units into and out of buildings)
 */
function ferried(ai: Ai, race: number): Entity[] {
  const w = ai.w, out: Entity[] = [];
  for (const e of w.entities) {
    if (e.kind !== KIND_UNIT || !e.alive || e.owner !== race || raceOf(e) !== race || typeOf(e) !== U.Scout) continue;
    const j = job(ai, e), c = e.inside >= 0 ? w.get(e.inside) : undefined;
    const o = j && (j.kind === NJ.Board || j.kind === NJ.LeaveShip) ? w.get(j.data[0]) : undefined;
    if (j?.kind === NJ.Wait || (o && w.isShip(o)) || (c && w.isShip(c))) out.push(e);
  }
  return out;
}

/**
 * The carried explorer (2.13 round 6, `SCOUT_FERRY`): for the look of `ferryLook`, one scout of the
 * nation at a time asks the naval planner for a ship to the town's island (a transport request from his
 * cell to the town hall, the computer player's way to carry units, 2.13 row 25), the explorer nearest
 * the town first, else a free scout; a scout put ashore there gets the explore job, whose next leg looks
 * at the town hall (`scoutGoal`: the town the rally faces now stands on his island). A scout still
 * waiting for a ship to an island the look no longer needs goes back to exploring. None while a scout
 * of the nation is on the island or on his way.
 */
function ferryScout(plus: AiPlus, ps: AiPlayer, m: MilNation, towns: Town[]): void {
  const ai = plus.ai, w = ai.w, race = ps.race;
  const look = ferryLook(plus, race, towns);
  const isl = look ? w.islandAt(look.x, look.y) : -1;
  const pl = w.naval.planner(race);
  const fer = ferried(ai, race);
  for (const e of fer) {
    if (job(ai, e)?.kind !== NJ.Wait) continue;
    const r = pl?.requests.find(q => q.state < 3 && q.waiting.includes(e.id));
    if (r && look && w.islandAt(r.dx, r.dy) === isl) continue;
    w.naval.dropWaiting(race, e);
    w.logistics.cancelJob(e);
  }
  if (!look) return;
  const scouts: Entity[] = [];
  for (const e of w.entities) if (e.kind === KIND_UNIT && e.alive && e.owner === race && raceOf(e) === race && typeOf(e) === U.Scout && e.inside < 0) scouts.push(e);
  const there = scouts.filter(e => w.islandAt(...ai.cell(e)) === isl);
  for (const e of there) {
    if (!ai.free(e)) continue;
    w.logistics.assign(e, AiJob.Explore, 1 + (ai.rand() % 5), [0, 0, 0, 0]);
    if (!m.exp.includes(e.id)) m.exp.push(e.id);
  }
  if (there.length || ferried(ai, race).length) return;
  let pick: Entity | undefined, bd = Infinity;
  for (const pass of [0, 1]) {
    for (const e of scouts) {
      if (pass === 0 ? job(ai, e)?.kind !== AiJob.Explore : !ai.free(e)) continue;
      const d = ai.distTo(e, look.x, look.y);
      if (d < bd) { bd = d; pick = e; }
    }
    if (pick) break;
  }
  if (!pick) return;
  const [px, py] = ai.cell(pick);
  const req = w.naval.request(race, 1, 0, px, py, look.x, look.y, 1);
  if (req) w.naval.addWaiting(race, req, pick);
}

/** the other nations' outposts the nation has seen: cell and range (their garrisons shoot within it) */
function foreignPosts(ai: Ai, race: number): [number, number, number][] {
  const v = viewFor(ai, race), out: [number, number, number][] = [];
  for (let r = 0; r < 3; r++) if (r !== race) for (const o of v.outposts[r]) out.push([o.x, o.y, o.range]);
  return out;
}
/** the cell lies within the range of one of them, plus 4 cells */
function inRange(ai: Ai, posts: [number, number, number][], x: number, y: number): boolean {
  for (const [px, py, r] of posts) if (ai.dist(px, py, x, y) <= r + 4) return true;
  return false;
}

/**
 * The explorers' grid (2.13 round 4 "Scouts"): of the cells every 8 cells (offset 4), those not
 * explored, not water, on the landmass of (x, y) (add-on: its island), not given up and (`posts`) out of
 * the range + 4 of every outpost seen of another nation: the one with the smallest `cost`, or null
 */
function exploreCell(plus: AiPlus, race: number, x: number, y: number, posts: [number, number, number][] | null, cost: (gx: number, gy: number) => number): [number, number] | null {
  const ai = plus.ai, w = ai.w, sight = plus.sight!, N = w.size;
  const land = (gx: number, gy: number) => (w.addon ? w.islandAt(gx, gy) === w.islandAt(x, y) : w.sameLand(x, y, gx, gy));
  let best: [number, number] | null = null, bs = Infinity;
  for (let gy = 4; gy < N; gy += 8) for (let gx = 4; gx < N; gx += 8) {
    if (sight.explored(race, gx, gy) || w.terrain.cls[(gy << w.bits) | gx] === CLASS_WATER) continue;
    if (!land(gx, gy) || sight.givenUp(race, gx, gy) || (posts && inRange(ai, posts, gx, gy))) continue;
    const c = cost(gx, gy);
    if (c < bs) { bs = c; best = [gx, gy]; }
  }
  return best;
}

// ---------------------------------------------------------------- relations: stop fighting the non-hostile

/**
 * A ceasefire or peace stops nothing by itself (ADT 3.8): the next impact turns the pair back to
 * war. So every unit of the nation outside buildings that attacks an object of a race it is not
 * hostile to has that attack cancelled (the player's "stop"), and army and raids against such a
 * race end.
 */
function calm(ai: Ai, m: MilNation, race: number): void {
  const w = ai.w;
  const friend = [0, 1, 2].map(r => r !== race && !ai.hostile(race, r));
  if (!friend.some(Boolean)) return;
  for (const e of w.entities) {
    if (e.kind !== KIND_UNIT || !e.alive || e.owner !== race) continue;
    const tg = fightTarget(ai, e);
    if (tg && tg.kind !== KIND_NATURE && raceOf(tg) <= 2 && friend[raceOf(tg)]) w.logistics.cancelJob(e);
  }
  if (m.ph && m.tgt >= 0) { const tt = w.economy.towns[m.tgt]; if (tt && friend[tt.race]) endArmy(ai, m, race, false); }
  for (const r of [...m.raids]) if (friend[r[3]]) endRaid(ai, m, r);
}

/** the object a unit fights: the target of its attack job (0x08) or of its garrison fire (0x1B, from inside an outpost) */
function fightTarget(ai: Ai, e: Entity): Entity | undefined {
  const j = job(ai, e);
  if (!j || (j.kind !== ATTACK && j.kind !== GARRISON_FIRE)) return undefined;
  return ai.w.get(j.data[0]);
}

/** a fight is under way between the two nations: a unit of one attacks (or shoots from a tower at) an object of the other */
export function fighting(ai: Ai, a: number, b: number): boolean {
  for (const e of ai.w.entities) {
    if (e.kind !== KIND_UNIT || !e.alive || (e.owner !== a && e.owner !== b)) continue;
    const tg = fightTarget(ai, e);
    if (tg && tg.kind !== KIND_NATURE && raceOf(tg) === (e.owner === a ? b : a)) return true;
  }
  return false;
}

/**
 * The nation wants a truce with race r (diplomacy.ts): its army and raids against r end, and its
 * units outside its own territory stop attacking r's objects, so the fight can end and the offer
 * hold (an impact at ceasefire or peace means war again, `combat.md` 5.1 step 6). Its defenders at
 * home still answer.
 */
export function standDown(plus: AiPlus, race: number, r: number): void {
  const ai = plus.ai, w = ai.w, m = milNation(plus, race);
  if (m.ph && m.tgt >= 0 && w.economy.towns[m.tgt]?.race === r) endArmy(ai, m, race, false);
  for (const x of [...m.raids]) if (x[3] === r) endRaid(ai, m, x);
  for (const e of w.entities) {
    if (e.kind !== KIND_UNIT || !e.alive || e.owner !== race || e.inside >= 0) continue;
    const tg = attacking(ai, e) ? attackTarget(ai, e) : undefined;
    if (!tg || tg.kind === KIND_NATURE || raceOf(tg) !== r) continue;
    const owner = w.economy.town(w.territory.ownerAt(...ai.cell(e)));
    if (!owner || owner.race !== race) w.logistics.cancelJob(e);
  }
}

function ensureJob(ai: Ai, m: MilNation, race: number): void {
  if (ai.live(m.job)) return;
  m.job = ai.w.sched.create(AiJob.Army, race, 1 + (ai.rand() % 50), []).id;
}

// ---------------------------------------------------------------- targets and the rally

interface Candidate { t: Town; def: number; score: number }

/**
 * The attack targets in order of preference (2.9 "Field army"): every living town of a nation the
 * computer player is hostile to; its defence = power of that race's armed units within 40 cells of
 * its town hall plus 2 x every garrison of its outposts there. Score: the defence, the distance
 * (500 per cell), a grudge bonus for who attacked us, the opinion (diplomacy.ts), the opportunist
 * weighs weakness twice. A town
 * the army retreated from is avoided for 6,000 ticks. The builder only targets nations that
 * attacked it in the last 18,000 ticks.
 */
function rankTargets(plus: AiPlus, ps: AiPlayer, m: MilNation, v: View, mine: Town[], cut?: { n: number }): Candidate[] {
  const ai = plus.ai, w = ai.w, eco = w.economy, tick = w.tick, per = persona(ai, ps);
  const op = plus.nation(ps.race).dip.op ?? [0, 0, 0];
  const want = plus.nation(ps.race).dip.want ?? [1, 1, 1];
  const out: Candidate[] = [];
  const sail = w.addon && canSail(ai, ps.race);
  const sight = plus.sight;
  for (let r = 0; r < 3; r++) {
    // hostile, and the opinion asks for war (a nation it wants a truce with is left alone, 2.10)
    if (r === ps.race || !ai.hostile(ps.race, r) || (want[r] ?? 1) >= 2) continue;
    const p = eco.players[r];
    if (!p || p.defeated) continue;
    if (!per.first && !(m.hit[r] >= 0 && tick - m.hit[r] < 18000)) continue;
    // the vision switch: only the towns the nation knows (also one that fell unseen: the last known
    // position), with the defence seen there (2.13 round 4)
    const known = sight ? sight.records(ps.race).filter(k => k.race === r) : null;
    for (const id of known ? known.map(k => k.id) : p.towns) {
      const t = eco.towns[id];
      if (!t || (!t.alive && !known)) continue;
      if (m.back[0] === t.id && tick - m.back[1] < 6000) continue;
      // only towns the army can reach: on the landmass of one of the nation's towns, or by ship
      const near = reachFrom(ai, mine, t, sail);
      if (!near.length) { if (cut) cut.n++; continue; }
      const k = known?.find(x => x.id === id);
      const def = k ? (k.look >= 0 && tick - k.look <= DEF_FRESH ? k.def : -1) : powerNear(ai, v, r, t.x, t.y, R);
      let d = Infinity;
      for (const o of near) d = Math.min(d, ai.dist(o.x, o.y, t.x, t.y));
      // the opinion (tenths) weighs in: the nation it likes least is attacked first (the vision
      // switch: scored with the last defence seen, 0 before any)
      const score = (k ? Math.max(0, k.def) : def) * (ps.profile === 1 ? 2 : 1) + d * 500 - (m.grudge[r] >> 4) * 2000 + (op[r] ?? 0) * 50;
      out.push({ t, def, score });
    }
  }
  return out.sort((a, b) => a.score - b.score || a.t.id - b.t.id);
}

/** the attack targets of a computer nation now, best first, with the defence each is measured by (-1: not seen lately; the think's own ranking, for tests) */
export function attackTargets(plus: AiPlus, race: number): { town: number; def: number }[] {
  const ai = plus.ai, ps = ai.players[race];
  if (!ps) return [];
  return rankTargets(plus, ps, milNation(plus, race), viewFor(ai, race), townsOf(ai, race)).map(c => ({ town: c.t.id, def: c.def }));
}

/**
 * Reachability of a target town (2.9 "Reach"): the nation's towns on its landmass (an army walks,
 * `World.landMass`), or, in add-on worlds while the nation can carry troops (`sail`), all of them
 */
function reachFrom(ai: Ai, mine: Town[], t: Town, sail: boolean): Town[] {
  if (sail) return mine;
  return mine.filter(o => ai.w.sameLand(o.x, o.y, t.x, t.y));
}

/**
 * add-on: the nation has a transport ship. A shipyard alone is not enough: the naval planner orders
 * transports only while more than 3 requests wait (addon.md 8.4), and an army makes one per island
 */
function canSail(ai: Ai, race: number): boolean {
  for (const e of ai.w.entities) if (e.alive && e.kind === KIND_UNIT && e.owner === race && raceOf(e) === race && typeOf(e) === ShipType.Transport) return true;
  return false;
}

/**
 * The rally point: inside the home territory (the nation's town nearest to the intended target, else
 * its first town), 12 cells from the town hall toward the target; kept while home and aim stay.
 */
function setRally(ai: Ai, m: MilNation, towns: Town[], aim: Town | undefined): void {
  // the home town on the aim's landmass (2.9 "Reach"; in add-on worlds the army sails)
  const homes = aim && !ai.w.addon ? towns.filter(t => ai.w.sameLand(t.x, t.y, aim.x, aim.y)) : towns;
  let home = homes[0] ?? towns[0];
  if (aim) for (const t of homes) if (ai.dist(t.x, t.y, aim.x, aim.y) < ai.dist(home.x, home.y, aim.x, aim.y)) home = t;
  const aimId = aim ? aim.id : -1;
  if (m.home === home.id && m.aim === aimId && m.rx | m.ry) return;
  m.home = home.id; m.aim = aimId;
  let [x, y] = aim ? toward(ai, home.x, home.y, aim.x, aim.y, 12) : [home.x + 4, home.y + 4];
  if (ai.w.territory.ownerAt(ai.mask(x), ai.mask(y)) !== home.id) [x, y] = [home.x + 4, home.y + 4];
  const c = freeCell(ai, x, y) ?? [ai.mask(x), ai.mask(y)];
  [m.rx, m.ry] = c;
}

// ---------------------------------------------------------------- the field pool

/** the units of every mission (army members and raiders) */
function missionIds(m: MilNation): Set<number> {
  const s = new Set<number>(m.ph ? m.mem : []);
  for (const r of m.raids) for (let k = 4; k < r.length; k++) s.add(r[k]);
  return s;
}

/** the field army's units not on a mission: group 53, alive, outside */
function poolUnits(ai: Ai, m: MilNation, race: number): Entity[] {
  const busy = missionIds(m);
  const out: Entity[] = [];
  for (const e of ai.w.entities) {
    if (e.kind === KIND_UNIT && e.alive && e.owner === race && e.group === Grp.Army && e.inside < 0 && !busy.has(e.id)) out.push(e);
  }
  return out;
}

/**
 * The pool at the rally: idle units away from it walk there; idle priests there heal (2.9
 * "retreated units ... are healed by priests"). A town of the nation whose defenders are weaker
 * than the intruders (it called for help in the last 300 ticks) gets the pool instead: it walks to
 * that town's hall and fights there as its defenders.
 */
function keepPool(ai: Ai, m: MilNation, race: number): void {
  const pool = poolUnits(ai, m, race);
  let [gx, gy] = [m.rx, m.ry];
  let call = -1;
  for (const t of townsOf(ai, race)) {
    const h = (ai.plus.state.towns[t.id]?.mil as MilTown | undefined)?.help ?? -100000;
    if (ai.w.tick - h < 300 && h > call) { call = h; [gx, gy] = [t.x, t.y]; }
  }
  const away = pool.filter(u => idle(ai, u) && ai.distTo(u, gx, gy) > 12);
  if (away.length) moveGroup(ai, away, gx, gy, 2);
  for (const u of pool) {
    if (typeOf(u) !== U.Priest || !idle(ai, u) || ai.distTo(u, m.rx, m.ry) > 12) continue;
    const [x, y] = ai.cell(u);
    if (ai.w.combat.scan(x, y, 5).some(e => e.kind === KIND_UNIT && e.owner === race && e.hp < (ai.w.rules.get(e.oid)?.hp ?? 0) && ai.w.combat.mayAct(u, e))) {
      ai.w.combat.startHeal(u, undefined, true, 5);
    }
  }
}

// ---------------------------------------------------------------- the army (2.9 "Field army")

/** launch: the gathered units join the army and march toward the staging point in legs */
function launch(ai: Ai, m: MilNation, race: number, t: Town, units: Entity[]): void {
  const w = ai.w;
  m.ph = 1; m.tgt = t.id; m.tx = t.x; m.ty = t.y; m.t0 = w.tick; m.leg = w.tick;
  m.mem = units.map(u => u.id);
  m.n0 = units.filter(u => typeOf(u) !== U.Priest).length;
  m.st[0]++;
  // staging: 15..20 cells outside the target's territory on the side of the rally: from 40 cells
  // out of its town hall, further out until the cell is outside every territory of that race
  let [sx, sy] = toward(ai, t.x, t.y, m.rx, m.ry, R);
  for (let d = R; d <= 70; d += 5) {
    [sx, sy] = toward(ai, t.x, t.y, m.rx, m.ry, d);
    const owner = w.economy.town(w.territory.ownerAt(sx, sy));
    if (!owner || owner.race !== t.race) break;
  }
  [m.sx, m.sy] = freeCell(ai, sx, sy) ?? [sx, sy];
  // add-on: the staging point must be on the target's island (the straight line may end in the sea
  // or on a third island): closer in until it is
  if (w.addon) {
    const isl = w.islandAt(t.x, t.y);
    for (let d = R; d >= 6 && w.islandAt(m.sx, m.sy) !== isl; d -= 4) {
      const [px, py] = toward(ai, t.x, t.y, m.rx, m.ry, d);
      const c = freeCell(ai, px, py, undefined, 6);
      if (c && w.islandAt(c[0], c[1]) === isl) [m.sx, m.sy] = c;
    }
    if (w.islandAt(m.sx, m.sy) !== isl) [m.sx, m.sy] = freeCell(ai, t.x, t.y) ?? [t.x, t.y];
  }
  // add-on: members on another island than the staging point ask the naval planner for a ship
  if (w.addon) askShips(ai, m, race, units);
  nextLeg(ai, m, alive(ai, m.mem));
}

/** add-on: the units on another island than the staging point ask the naval planner for a ship, one request per island, and wait */
function askShips(ai: Ai, m: MilNation, race: number, units: Entity[]): void {
  const w = ai.w, target = w.islandAt(m.sx, m.sy);
  const groups = new Map<number, Entity[]>();
  for (const u of units) { const i = w.islandAt(...ai.cell(u)); if (i !== target) (groups.get(i) ?? groups.set(i, []).get(i)!).push(u); }
  for (const isl of [...groups.keys()].sort((a, b) => a - b)) {
    const g = groups.get(isl)!;
    const [px, py] = ai.cell(g[0]);
    const req = w.naval.request(race, g.length, 0, px, py, m.sx, m.sy, 1);
    for (const u of g) if (req) w.naval.addWaiting(race, req, u); else w.logistics.assign(u, NJ.Wait, 5, []);
  }
}

/** the next waypoint: at most 30 cells from the group's centre toward the staging point; members walk as a group */
function nextLeg(ai: Ai, m: MilNation, mem: Entity[]): void {
  const walkers = mem.filter(u => !ai.w.addon || ai.w.islandAt(...ai.cell(u)) === ai.w.islandAt(m.sx, m.sy));
  // nobody on the staging point's island yet (all wait for ships): the staging point is the waypoint
  if (!walkers.length) { m.wx = m.sx; m.wy = m.sy; m.leg = ai.w.tick; return; }
  const ref = centre(ai, walkers);
  const [wx, wy] = toward(ai, ref[0], ref[1], m.sx, m.sy, LEG);
  [m.wx, m.wy] = freeCell(ai, wx, wy) ?? [wx, wy];
  m.leg = ai.w.tick;
  moveGroup(ai, walkers.filter(u => job(ai, u)?.kind !== NJ.Wait && !attacking(ai, u)), m.wx, m.wy, 2);
}

/** end the army: members back to the pool, walking to the rally; waiting members leave their ship requests */
function endArmy(ai: Ai, m: MilNation, race: number, retreat: boolean): void {
  const w = ai.w;
  const mem = alive(ai, m.mem);
  for (const u of mem) {
    if (w.addon) w.naval.dropWaiting(race, u);
    w.logistics.cancelJob(u);
  }
  moveGroup(ai, mem.filter(u => u.inside < 0), m.rx, m.ry, 2);
  if (retreat) { m.st[3]++; m.back = [m.tgt, w.tick]; }
  m.ph = 0; m.tgt = -1; m.mem = []; m.lastEnd = w.tick;
}

/** add-on: the unit stands on the island of the town (other worlds: always true) */
const onTargetIsland = (ai: Ai, u: Entity, t: Town) => !ai.w.addon || ai.w.islandAt(...ai.cell(u)) === ai.w.islandAt(t.x, t.y);

function runArmy(ai: Ai, m: MilNation, race: number, v: View): void {
  const w = ai.w, tick = w.tick;
  const before = m.mem.length;
  const mem = alive(ai, m.mem).filter(u => u.owner === race && u.group === Grp.Army);
  m.st[5] += before - mem.length;
  m.mem = mem.map(u => u.id);
  const tt = w.economy.towns[m.tgt];
  // the target town fell: a success (the vision switch: once the nation has seen the empty site,
  // which drops its record; until then the army goes on to the last known position)
  if (!tt || (!tt.alive && !ai.plus.sight?.knows(race, tt.id))) { m.st[2]++; if (tt && tt.race >= 0 && tt.race < 3) m.won[tt.race] = tick; endArmy(ai, m, race, false); return; }
  if (!ai.hostile(race, tt.race)) { endArmy(ai, m, race, false); return; }
  const fighters = mem.filter(u => typeOf(u) !== U.Priest);
  // add-on: members standing idle on another island than the staging point (a ship left without them)
  // ask for a ship again
  if (w.addon) { const left = mem.filter(u => idle(ai, u) && w.islandAt(...ai.cell(u)) !== w.islandAt(m.sx, m.sy)); if (left.length) askShips(ai, m, race, left); }
  // too few left to make progress: back home to join the next, larger army
  if (fighters.length < Math.max(3, Math.ceil((m.n0 * 2) / 5))) { endArmy(ai, m, race, true); return; }
  const mine = sumPow(ai, fighters);
  if (m.ph === 1) {
    // a march that never arrives (no way, no ships) ends
    if (tick - m.t0 > MARCH_MAX) { endArmy(ai, m, race, false); return; }
    // marching: retreat when the enemy near the group is stronger than 1 / 0.7 of the army
    const walkers = fighters.filter(u => u.inside < 0 && job(ai, u)?.kind !== NJ.Wait);
    if (walkers.length) {
      const [cx, cy] = centre(ai, walkers);
      const enemy = powerNear(ai, v, tt.race, cx, cy, 20, true);
      if (mine * 10 < enemy * 7) { endArmy(ai, m, race, true); return; }
    }
    const near = (u: Entity) => ai.distTo(u, m.wx, m.wy) <= ARRIVE;
    const arrived = fighters.filter(near).length;
    const atStage = ai.dist(m.wx, m.wy, m.sx, m.sy) <= 3;
    const wait = atStage && w.addon && fighters.some(u => job(ai, u)?.kind === NJ.Wait) ? 3000 : LEG_WAIT;
    if (arrived * 10 >= fighters.length * 8 || tick - m.leg >= wait) {
      if (atStage) { m.ph = 2; m.leg = tick; }
      else { nextLeg(ai, m, mem); return; }
    } else {
      // stragglers that stand still walk on
      const lost = mem.filter(u => idle(ai, u) && !near(u) && (!w.addon || w.islandAt(...ai.cell(u)) === w.islandAt(m.wx, m.wy)));
      if (lost.length) moveGroup(ai, lost, m.wx, m.wy, 2);
      return;
    }
  }
  // attacking: the original's assault and skirmish target rules, decided by the situation
  const enemy = powerNear(ai, v, tt.race, m.tx, m.ty, R);
  if (mine * 10 < enemy * 7) { endArmy(ai, m, race, true); return; }
  if (tick - m.leg > ATTACK_MAX) { endArmy(ai, m, race, false); return; }
  assignTargets(ai, m, tt, fighters, v, race);
  // priests follow the army and heal (add-on: those on the target's island, after its fighters there)
  const there = fighters.filter(u => onTargetIsland(ai, u, tt));
  if (!there.length) return;
  const [cx, cy] = centre(ai, there);
  for (const u of mem) {
    if (typeOf(u) !== U.Priest || !idle(ai, u) || !onTargetIsland(ai, u, tt)) continue;
    if (ai.distTo(u, cx, cy) > 6) { const c = freeCell(ai, cx, cy); if (c) ai.walkToward(u, c[0], c[1], 2); }
    else w.combat.startHeal(u, undefined, true, 5);
  }
}

/**
 * Targets of the attack (ADT 2.5 rules, ordered by the situation): the target race's armed units
 * within 40 cells of the target point or within 12 cells of a member first, three members per
 * target, the nearest members first (the skirmish); with none left, the first building of the
 * important list (barracks, school, laboratory, outposts, town hall) and the town's outposts, six
 * per target (the assault). A member whose running attack is on a target of that tier or lower
 * keeps it. Members on a ship, waiting for one, or walking far away are left alone.
 */
function assignTargets(ai: Ai, m: MilNation, tt: Town, fighters: Entity[], v: View, own: number): void {
  const w = ai.w, sight = ai.plus.sight;
  // the vision switch: buildings only once seen (or in sight)
  const known = (b: Entity) => !sight || sight.seenBuilding(own, b) || sight.sees(own, b);
  // add-on: only the members on the target's island fight; the others wait for their ship (an
  // attack on a target across the water only walks them to their own coast)
  const avail = fighters.filter(u => u.inside < 0 && job(ai, u)?.kind !== NJ.Wait && onTargetIsland(ai, u, tt));
  if (!avail.length) return;
  const [cx, cy] = centre(ai, avail);
  // not across the water: only foes on a landmass the members stand on (2.9 "Reach"; add-on: as before)
  const lands = w.addon ? null : new Set(avail.map(u => w.landMass(...ai.cell(u))));
  const foes = v.armed[tt.race].filter(e => {
    if (!w.combat.valid(e)) return false;
    const [ex, ey] = ai.cell(e);
    if (lands && !lands.has(w.landMass(ex, ey))) return false;
    return ai.dist(ex, ey, m.tx, m.ty) < R || ai.dist(ex, ey, cx, cy) < 12;
  });
  let targets: Entity[];
  let per: number;
  let tier: number;
  if (foes.length) { targets = foes; per = 3; tier = 0; }
  else {
    let important: Entity | undefined;
    for (const ty of IMPORTANT) { important = sight ? ai.list(tt, ty).find(known) : ai.list(tt, ty)[0]; if (important) break; }
    const posts = w.entities.filter(e => e.kind === KIND_BUILDING && e.alive && e.town === tt.id && raceOf(e) === tt.race &&
      (typeOf(e) === B.SmallOutpost || typeOf(e) === B.LargeOutpost) && e.id !== important?.id && known(e));
    targets = important ? [important, ...posts] : posts;
    per = 6; tier = 2;
    if (!targets.length) {
      // nothing important left: any building of the town within the circle
      targets = w.combat.scan(m.tx, m.ty, R).filter(e => e.kind === KIND_BUILDING && raceOf(e) === tt.race && known(e));
    }
  }
  if (!targets.length) {
    // the vision switch: nothing in sight at the target: the idle members walk to the town hall's cell
    if (sight) { const stand = avail.filter(u => idle(ai, u)); if (stand.length) moveGroup(ai, stand, tt.x, tt.y, 2); }
    return;
  }
  const counts = new Map<number, number>();
  const free: Entity[] = [];
  // a running attack is kept when its target is of that tier or lower and lies at the battle (within
  // 45 cells of the target point or 12 of the army): the retarget after a kill does not lead members
  // away after civilians
  const atBattle = (e: Entity) => { const [ex, ey] = ai.cell(e); return ai.dist(ex, ey, m.tx, m.ty) < R + 5 || ai.dist(ex, ey, cx, cy) < 12; };
  for (const u of avail) {
    const cur = attacking(ai, u) ? attackTarget(ai, u) : undefined;
    if (cur && w.combat.valid(cur) && raceOf(cur) === tt.race && w.combat.tier(cur) <= tier && atBattle(cur)) {
      counts.set(cur.id, (counts.get(cur.id) ?? 0) + 1);
      continue;
    }
    // a member walking toward the battle from far away (a straggler) is left walking
    if (!cur && u.path && ai.distTo(u, m.tx, m.ty) >= R + 10) continue;
    free.push(u);
  }
  distribute(ai, free, targets, counts, per);
}

/**
 * Hand out attacks (army and defence): each target in turn takes its nearest free units until it
 * has `per` attackers; the units left over attack the target nearest to them.
 */
function distribute(ai: Ai, free: Entity[], targets: Entity[], counts: Map<number, number>, per: number): void {
  const w = ai.w;
  const give = (u: Entity, x: Entity) => {
    if (w.combat.valid(x) && w.combat.mayAct(u, x)) { w.logistics.cancelJob(u); w.combat.startAttack(u, x, true, false, AI_ATTACK_DELAY, false); }
    counts.set(x.id, (counts.get(x.id) ?? 0) + 1);
  };
  for (const x of targets) {
    const [tx, ty] = ai.cell(x);
    while (free.length && (counts.get(x.id) ?? 0) < per) {
      let bi = 0, bd = Infinity;
      for (let i = 0; i < free.length; i++) { const d = ai.distTo(free[i], tx, ty); if (d < bd) { bd = d; bi = i; } }
      give(free.splice(bi, 1)[0], x);
    }
    if (!free.length) return;
  }
  for (const u of free) {
    const [ux, uy] = ai.cell(u);
    let best = targets[0], bd = Infinity;
    for (const x of targets) { const [tx, ty] = ai.cell(x); const d = ai.dist(ux, uy, tx, ty); if (d < bd) { bd = d; best = x; } }
    give(u, best);
  }
}

// ---------------------------------------------------------------- raids (Störtrupps, 2.9)

/** a raid target: a civilian of that race outside, or a construction site that is not a school or town hall */
function raidable(ai: Ai, e: Entity, race: number): boolean {
  if (!e.alive || raceOf(e) !== race) return false;
  if (e.kind === KIND_UNIT) return e.inside < 0 && (CIVIL as number[]).includes(typeOf(e));
  return e.kind === KIND_BUILDING && !e.complete && typeOf(e) !== B.School && typeOf(e) !== B.TownHall;
}

/** no outpost reaches it and the race's armed units within 12 cells are weaker than the party */
function safe(ai: Ai, v: View, race: number, x: number, y: number, party: number): boolean {
  for (const o of v.outposts[race]) if (ai.dist(o.x, o.y, x, y) <= o.range + 4) return false;
  return powerNear(ai, v, race, x, y, RAID_DANGER) < party;
}

/**
 * A raid (2.9 "Raids"): while no main attack runs, the pool has at least 6 units, the budget allows
 * it and the personality's interval has passed: 2..4 hunters and archers go for the nearest safe
 * raid target of a hostile nation within 100 cells of the rally.
 */
function considerRaid(ai: Ai, ps: AiPlayer, m: MilNation, per: Persona, v: View, pool: Entity[]): void {
  const w = ai.w, tick = w.tick;
  const want = ai.plus.nation(ps.race).dip.want ?? [1, 1, 1];
  const L = levelOf(ai);
  if (!per.raid || m.ph || m.raids.length >= L.parties || tick - m.lastRaid < per.raid || tick < L.firstRaid) return;
  if (pool.filter(u => typeOf(u) !== U.Priest).length < 6 || !raidBudget(m.tr, m.rl, L.budget)) return;
  const fast = pool.filter(u => (RAIDERS as number[]).includes(typeOf(u)) && !u.path && ai.distTo(u, m.rx, m.ry) <= 20);
  if (fast.length < 2) return;
  const size = 2 + (ai.rand() % 3);
  const party = fast.slice(-size);
  const pp = sumPow(ai, party);
  const sight = ai.plus.sight;
  let best: Entity | undefined, bd = 101;
  for (const e of w.entities) {
    if (e.kind === KIND_NATURE || !e.alive) continue;
    const r = raceOf(e);
    if (r > 2 || r === ps.race || !ai.hostile(ps.race, r) || (want[r] ?? 1) >= 2) continue;
    if (!per.first && !(m.hit[r] >= 0 && tick - m.hit[r] < 18000)) continue;
    if (!raidable(ai, e, r)) continue;
    // the vision switch: a target only in sight
    if (sight && !sight.sees(ps.race, e)) continue;
    const [x, y] = ai.cell(e);
    // raids walk, so only targets on the rally's island (add-on) or landmass (2.9 "Reach")
    if (w.addon ? w.islandAt(x, y) !== w.islandAt(m.rx, m.ry) : !w.sameLand(x, y, m.rx, m.ry)) continue;
    const d = ai.dist(x, y, m.rx, m.ry);
    if (d >= bd || !safe(ai, v, r, x, y, pp)) continue;
    best = e; bd = d;
  }
  if (!best) return;
  m.lastRaid = tick;
  m.st[1]++;
  const raid = [best.id, 0, tick, raceOf(best), ...party.map(u => u.id)];
  m.raids.push(raid);
  const [x, y] = ai.cell(best);
  moveGroup(ai, party, x, y, 2);
}

function endRaid(ai: Ai, m: MilNation, r: number[]): void {
  const mem = alive(ai, r.slice(4));
  for (const u of mem) ai.w.logistics.cancelJob(u);
  moveGroup(ai, mem, m.rx, m.ry, 2);
  m.raids = m.raids.filter(x => x !== r);
}

/** the next raid target near (x, y): within 15 cells, safe; under the vision switch in sight of nation `own` */
function nextRaidTarget(ai: Ai, v: View, race: number, x: number, y: number, party: number, own: number): Entity | undefined {
  let best: Entity | undefined, bd = 16;
  const sight = ai.plus.sight;
  for (const e of ai.w.combat.scan(x, y, 15)) {
    if (!raidable(ai, e, race)) continue;
    if (sight && !sight.sees(own, e)) continue;
    const [ex, ey] = ai.cell(e);
    if (!ai.w.addon && !ai.w.sameLand(ex, ey, x, y)) continue;
    const d = ai.dist(ex, ey, x, y);
    if (d < bd && safe(ai, v, race, ex, ey, party)) { best = e; bd = d; }
  }
  return best;
}

function runRaid(ai: Ai, m: MilNation, own: number, r: number[], v: View): void {
  const w = ai.w, tick = w.tick;
  const ids = r.slice(4);
  const mem = alive(ai, ids).filter(u => u.group === Grp.Army);
  const lost = ids.length - mem.length;
  if (lost) { m.rl[0] += lost; m.st[4] += lost; r.length = 4; r.push(...mem.map(u => u.id)); }
  if (!mem.length) { m.raids = m.raids.filter(x => x !== r); return; }
  const race = r[3];
  if (!ai.hostile(own, race) || tick - r[2] > RAID_MAX) { endRaid(ai, m, r); return; }
  const party = sumPow(ai, mem);
  const [cx, cy] = centre(ai, mem);
  // a party returns when it meets defenders stronger than itself, or comes into a tower's range
  if (!safe(ai, v, race, cx, cy, party)) { endRaid(ai, m, r); return; }
  // members never attack towers, outposts or finished buildings other than sites
  for (const u of mem) {
    const tg = attacking(ai, u) ? attackTarget(ai, u) : undefined;
    if (tg && tg.kind === KIND_BUILDING && (tg.complete || typeOf(tg) === B.SmallOutpost || typeOf(tg) === B.LargeOutpost)) w.logistics.cancelJob(u);
  }
  let tg = w.get(r[0]);
  if (!tg || !raidable(ai, tg, race)) {
    tg = nextRaidTarget(ai, v, race, cx, cy, party, own);
    if (!tg) { if (r[1] === 1 || mem.every(u => idle(ai, u))) endRaid(ai, m, r); return; }
    r[0] = tg.id;
  }
  const [tx, ty] = ai.cell(tg);
  if (r[1] === 0) {
    if (ai.dist(cx, cy, tx, ty) <= 10) r[1] = 1;
    else {
      const stand = mem.filter(u => idle(ai, u));
      if (stand.length) moveGroup(ai, stand, tx, ty, 2);
      return;
    }
  }
  for (const u of mem) {
    if (attacking(ai, u) && w.combat.valid(attackTarget(ai, u))) continue;
    // no retarget after the kill (it could pick a school site or a tower): the raid run hands out
    // the next target itself
    if (w.combat.mayAct(u, tg)) { w.logistics.cancelJob(u); w.combat.startAttack(u, tg, false, false, AI_ATTACK_DELAY, false); }
  }
}

// ---------------------------------------------------------------- the army job (every 50 ticks)

/** the nation's army job: its delay (always handled in Enhanced worlds: never the Classic routine) */
export function armyRun(plus: AiPlus, job: Job): number | undefined {
  const ai = plus.ai, w = ai.w, race = job.owner;
  if (!ai.players[race]) return 0;
  const m = milNation(plus, race);
  if (m.job !== job.id) return 0;
  const p = w.economy.players[race];
  if (!p || p.defeated) {
    if (m.ph) endArmy(ai, m, race, false);
    for (const r of [...m.raids]) endRaid(ai, m, r);
    m.job = 0;
    return 0;
  }
  calm(ai, m, race);
  const v = viewFor(ai, race);
  if (m.ph) runArmy(ai, m, race, v);
  for (const r of [...m.raids]) runRaid(ai, m, race, r, v);
  keepPool(ai, m, race);
  return 50;
}

// ---------------------------------------------------------------- the town's defence (job 0x34)

/**
 * The defence heads (2.9 "Defence floor"): the original's budget b = P / 10 (ADT 2.2) times the
 * personality's defence factor.
 */
export function defenceHeads(population: number, defPct: number): number {
  return Math.trunc((population * defPct) / 1000);
}

/**
 * The defence floor: the power a town keeps at home, the full-health power of its defence wants
 * (`wanted`, the heads of B without the garrisons' archers) or 1.2 x the strongest hostile power
 * seen in or near its territory in the last 6,000 ticks, whichever is more.
 */
export function defenceFloor(wanted: number, threat: number): number {
  return Math.max(wanted, Math.trunc((threat * 6) / 5));
}

/** the town's military job: its delay */
export function militaryRun(plus: AiPlus, job: Job): number | undefined {
  const ai = plus.ai;
  const live = aliveTown(ai, job, 'military');
  if (!live) return 0;
  const { t, s } = live;
  const ps = ai.players[t.race];
  if (!ps) return 50;
  const m = milNation(plus, t.race), mt = milTown(plus, t.id);
  const v = viewFor(ai, t.race);
  const intr = intruders(ai, m, t, s);
  threat(ai, mt, t, v);
  if ((mt.ph++ & 1) === 0) defenceGroup(ai, ps, m, mt, t, s, v);
  respond(ai, m, mt, t, intr);
  return 50;
}

/**
 * The intruder records (ADT 2.2, kept by the engine's step and strike hooks) are pruned every run:
 * dead ones and those that fail the original's test leave; one of a race the town is not hostile to
 * stays listed but is not answered. Returns the hostile ones (each once). Attacks on the town feed
 * the nation's grudge against the attacker's race.
 */
function intruders(ai: Ai, m: MilNation, t: Town, s: AiTown): Entity[] {
  const w = ai.w;
  const keep: number[] = [];
  const out: Entity[] = [];
  const seen = new Set<number>();
  for (const id of s.intruders ?? []) {
    if (seen.has(id)) continue;
    seen.add(id);
    const e = w.get(id);
    if (!e || !e.alive || e.kind !== KIND_UNIT) continue;
    const race = raceOf(e), ty = typeOf(e);
    const tg = attacking(ai, e) ? attackTarget(ai, e) : undefined;
    const ok = tg ? tg.kind !== KIND_NATURE && raceOf(tg) === t.race : ai.inTerritory(e, t) && ty !== U.Diplomat && ty !== U.Merchant;
    if (!ok) continue;
    keep.push(id);
    if (race > 2 || !ai.hostile(t.race, race)) continue;
    if (tg) { m.grudge[race] = Math.min(16 * 200, m.grudge[race] + 16); m.hit[race] = w.tick; }
    if (pow(ai, e) > 0 || tg) out.push(e);
  }
  s.intruders = keep;
  return out;
}

/**
 * The threat, kept 6,000 ticks: per hostile nation, the power of its armed units in or near the
 * territory (35 cells around the town hall, not standing in their own nation's territory); the
 * strongest.
 */
function threat(ai: Ai, mt: MilTown, t: Town, v: View): void {
  const w = ai.w;
  let sample = 0;
  for (let r = 0; r < 3; r++) {
    if (r === t.race || !ai.hostile(t.race, r)) continue;
    let sum = 0;
    for (const e of v.armed[r]) {
      const [x, y] = ai.cell(e);
      if (ai.dist(x, y, t.x, t.y) >= 35) continue;
      const owner = w.economy.town(w.territory.ownerAt(x, y));
      if (owner && owner.race === r) continue;
      sum += ai.power(e);
    }
    sample = Math.max(sample, sum);
  }
  if (sample >= mt.thr || w.tick - mt.thrT > 6000) { mt.thr = sample; mt.thrT = w.tick; }
}

/**
 * Defence wants (B) and the defence group (52), every 100 ticks. B: archers for every garrison
 * place (as the original); the defence heads (P / 10 x the personality's factor) over the
 * trainable soldier types, the strongest half, the next half of the rest, ..., hunters min(6,
 * rest), as the original's split (ADT 2.2); when 1.2 x the threat is more than their power, heads
 * of the strongest trainable type (else hunters) are added for the gap (at most 20). The floor is
 * the larger of the wants' power and 1.2 x the threat. The group: units of the town outside
 * buildings, the strongest first (members kept first), until the floor minus the garrisons' power
 * is reached; the rest join the field army (53). Group-0 hunters the economy gang still lacks and
 * group-0 archers for open garrison places stay free.
 */
function defenceGroup(ai: Ai, ps: AiPlayer, m: MilNation, mt: MilTown, t: Town, s: AiTown, v: View): void {
  const w = ai.w, per = persona(ai, ps);
  // garrisons and their open places
  let garPow = 0, open = 0, places = 0;
  for (const o of v.outposts[t.race]) {
    if (o.b.town !== t.id) continue;
    garPow += o.pow;
    open += Math.max(0, (w.rules.get(o.b.oid)?.garrison ?? 0) - o.n);
  }
  for (const e of w.entities) {
    if (e.kind === KIND_BUILDING && e.alive && e.town === t.id && (typeOf(e) === B.SmallOutpost || typeOf(e) === B.LargeOutpost)) places += w.rules.get(e.oid)?.garrison ?? 0;
  }
  // B: training wants (heads, as the original's split), their power the base floor
  s.B.fill(0);
  let b = defenceHeads(t.population, per.def), wanted = 0, best = -1;
  for (let ty = U.LastSoldier; ty >= U.Archer; ty--) {
    if (!ai.trainable(t, ty)) continue;
    if (best < 0) best = ty;
    const share = b >> 1;
    s.B[ty] += share; b -= share;
    wanted += share * typePow(ai, t.race, ty);
  }
  if (ai.trainable(t, U.Hunter)) {
    s.B[U.Hunter] = Math.min(6, b);
    wanted += s.B[U.Hunter] * typePow(ai, t.race, U.Hunter);
    if (best < 0) best = U.Hunter;
  }
  const floor = defenceFloor(wanted, mt.thr);
  mt.floor = floor;
  const gap = Math.trunc((mt.thr * 6) / 5) - wanted;
  if (gap > 0 && best >= 0) s.B[best] += Math.min(20, Math.ceil(gap / Math.max(1, typePow(ai, t.race, best))));
  s.B[U.Archer] += places;
  // the group
  const busy = missionIds(m);
  const gangShort = Math.max(0, (s.A[U.Hunter] ?? 0) - w.entities.filter(e => e.kind === KIND_UNIT && e.alive && e.town === t.id && typeOf(e) === U.Hunter && e.group === Grp.Economy).length);
  // temples without their operator (a priest, 22) get one through their worker request
  let freePriests = 0;
  for (const e of w.entities) if (e.kind === KIND_BUILDING && e.alive && e.complete && e.town === t.id && w.rules.get(e.oid)?.operator === U.Priest && !w.get(e.operatorId)) freePriests++;
  let freeHunters = gangShort, freeArchers = open;
  const cands: Entity[] = [];
  for (const e of w.entities) {
    if (e.kind !== KIND_UNIT || !e.alive || e.town !== t.id || raceOf(e) !== t.race || e.owner !== t.race || e.inside >= 0) continue;
    const ty = typeOf(e);
    if (!isFighterType(ty) && ty !== U.Priest) continue;
    if (e.group !== Grp.None && e.group !== Grp.Defence && e.group !== Grp.Army) continue;
    if (busy.has(e.id)) continue;
    // the economy gang's hunters and the garrisons' archers are taken by their own requests
    if (e.group === Grp.None && ty === U.Hunter && freeHunters > 0 && ai.free(e)) { freeHunters--; continue; }
    if (e.group === Grp.None && ty === U.Archer && freeArchers > 0 && ai.free(e)) { freeArchers--; continue; }
    if (e.group === Grp.None && ty === U.Priest && freePriests > 0 && ai.free(e)) { freePriests--; continue; }
    // the human rules (2.13 step 2): a priest of the field army that is on no mission is sent back
    // to a temple without its operator (otherwise the temple's worker request waits for good: a
    // priest in group 53 is not free, and the training counts him as the temple's operator)
    if (e.group === Grp.Army && ty === U.Priest && freePriests > 0 && humanNeedBuildings(ai) && ai.free(e, Grp.Army)) { e.group = Grp.None; freePriests--; continue; }
    cands.push(e);
  }
  const rank = (e: Entity) => (e.group === Grp.Defence ? 0 : e.group === Grp.None ? 1 : 2);
  const fighters = cands.filter(e => typeOf(e) !== U.Priest)
    .sort((a, b) => rank(a) - rank(b) || pow(ai, b) - pow(ai, a) || a.id - b.id);
  let have = 0;
  const target = Math.max(0, floor - garPow);
  for (const e of fighters) {
    if (have < target) { e.group = Grp.Defence; have += pow(ai, e); }
    else e.group = Grp.Army;
  }
  for (const e of cands) if (typeOf(e) === U.Priest) e.group = Grp.Army;
}

/**
 * The response (2.9 "Defence floor"): defenders are the defence group and the field army's units
 * standing in the town's territory. Stronger than the hostile intruders (or equal): three defenders
 * per intruder, the nearest first, most urgent tier first; weaker: only intruders within 15 cells
 * of the town hall are answered (where the towers help) and the rest of the defenders gather
 * there. Without intruders, idle defenders farther than 15 cells from the town hall walk back, and
 * defenders chasing an enemy out of the territory are called back.
 */
function respond(ai: Ai, m: MilNation, mt: MilTown, t: Town, intr: Entity[]): void {
  const w = ai.w;
  const busy = missionIds(m);
  const defenders: Entity[] = [];
  for (const e of w.entities) {
    if (e.kind !== KIND_UNIT || !e.alive || e.inside >= 0 || e.owner !== t.race || typeOf(e) === U.Priest) continue;
    if (e.group === Grp.Defence && e.town === t.id) defenders.push(e);
    else if (e.group === Grp.Army && !busy.has(e.id) && ai.inTerritory(e, t)) defenders.push(e);
  }
  const home = (l: Entity[]) => {
    const go = l.filter(u => idle(ai, u) && ai.distTo(u, t.x, t.y) > 15 && u.group === Grp.Defence);
    if (go.length) moveGroup(ai, go, t.x, t.y, 5);
  };
  // chasing out of the territory: called back (the leash of the attack job is 29 cells from its anchor)
  for (const u of defenders) {
    if (u.group !== Grp.Defence || !attacking(ai, u)) continue;
    const tg = attackTarget(ai, u);
    if (tg && tg.kind === KIND_UNIT && ai.distTo(tg, t.x, t.y) > 40 && !ai.inTerritory(tg, t)) w.logistics.cancelJob(u);
  }
  const hostile = intr.filter(e => w.combat.valid(e));
  if (!hostile.length) { mt.uat = 0; home(defenders); return; }
  mt.uat = 1;
  const pd = sumPow(ai, defenders), pi = sumPow(ai, hostile);
  // weaker than the intruders: only those in the core or attacking the town's buildings
  const core = (e: Entity) => {
    if (ai.distTo(e, t.x, t.y) <= 15) return true;
    const tg = attacking(ai, e) ? attackTarget(ai, e) : undefined;
    return !!tg && tg.kind === KIND_BUILDING && tg.town === t.id;
  };
  const answer = (pd >= pi ? hostile : hostile.filter(core))
    .sort((a, b) => w.combat.tier(a) - w.combat.tier(b) || ai.distTo(a, t.x, t.y) - ai.distTo(b, t.x, t.y) || a.id - b.id);
  if (!answer.length) { home(defenders); return; }
  const counts = new Map<number, number>();
  const free: Entity[] = [];
  for (const u of defenders) {
    const cur = attacking(ai, u) ? attackTarget(ai, u) : undefined;
    if (cur && w.combat.valid(cur) && answer.includes(cur)) { counts.set(cur.id, (counts.get(cur.id) ?? 0) + 1); continue; }
    // a unit already fighting an enemy fighter keeps it
    if (cur && w.combat.valid(cur) && raceOf(cur) !== t.race && w.combat.tier(cur) === 0) continue;
    free.push(u);
  }
  if (pd >= pi) { distribute(ai, free, answer, counts, 3); return; }
  // weaker: the field army is called (keepPool)
  mt.help = w.tick;
  // weaker: three per intruder, the rest gather at the town hall
  for (const x of answer) {
    while (free.length && (counts.get(x.id) ?? 0) < 3) {
      const [tx, ty] = ai.cell(x);
      let bi = 0, bd = Infinity;
      for (let i = 0; i < free.length; i++) { const d = ai.distTo(free[i], tx, ty); if (d < bd) { bd = d; bi = i; } }
      distribute(ai, free.splice(bi, 1), [x], counts, 3);
    }
  }
  home(free);
}

// ---------------------------------------------------------------- warships (2.11)

/**
 * The patrol of a computer warship (the gang's explore job 0x28, addon.md 8.2) in an Enhanced
 * world: instead of a random map cell, a random point within 20 cells of the coast nearest its
 * town (the first ship cell of a spiral around the town hall), then the nearest ship cell to that
 * point; the next round after rand() % 5 + 1 ticks once the walk is over. Undefined: Classic.
 * Under the vision switch the explore job of a ship on a look trip runs the trip first (`lookTrip`).
 */
export function shipPatrol(plus: AiPlus, u: Entity, j: Job): number | undefined {
  const ai = plus.ai, w = ai.w;
  // the vision switch: a look trip (2.13 round 6)
  if (plus.sight && (j.data[LT_TOWN] ?? 0) > 0) { const r = lookTrip(plus, u, j); if (r !== undefined) return r; }
  const t = w.economy.town(u.town);
  if (!t || !t.alive) return undefined;
  const coast = homeCoast(ai, t);
  if (!coast) return undefined;
  const x = coast[0] + (ai.rand() % 41) - 20, y = coast[1] + (ai.rand() % 41) - 20;
  const c = w.naval.spiral(ai.mask(x), ai.mask(y), 30, (px, py) => shipCell(ai, px, py));
  if (c) ai.walk(u, c[0], c[1]);
  return 1 + (ai.rand() % 5);
}

/** a cell a ship may use (open sea without objects, addon.md 2.3) */
const shipCell = (ai: Ai, x: number, y: number) => ai.w.shipBlocked[(ai.mask(y) << ai.w.bits) | ai.mask(x)] === 0;
/** the coast nearest a town: the first ship cell of a spiral around its town hall (within 60) */
function homeCoast(ai: Ai, t: Town): [number, number] | null {
  return ai.w.naval.spiral(t.x, t.y, 60, (x, y) => shipCell(ai, x, y));
}

// ---------------------------------------------------------------- the look by ship (2.13 round 6)

/** a ship's explore job on a look trip: data [goal x, goal y, (unused), (unused), target town id + 1, tick the trip started] */
const LT_TOWN = 4, LT_START = 5;
/** a look trip that has not seen the town hall after this many ticks gives up */
const LOOK_TRIP_MAX = 6000;

/** the town a ship's look trip is for (the explore job's data), -1 none */
function lookTripOf(ai: Ai, u: Entity): number {
  const j = job(ai, u);
  return j && j.kind === AiJob.Explore && (j.data[LT_TOWN] ?? 0) > 0 ? j.data[LT_TOWN] - 1 : -1;
}

/** the cell (x, y) lies in the sight disc of radius r around (cx, cy) (dx^2 + dy^2 < r^2 on the torus, fog-of-war.md 2) */
function inSightDisc(ai: Ai, x: number, y: number, cx: number, cy: number, r: number): boolean {
  const dx = ai.wrap(x - cx), dy = ai.wrap(y - cy);
  return dx * dx + dy * dy < r * r;
}

/**
 * The ship's look point for a town hall at (hx, hy) (2.13 round 6): of the cells a ship may use in the
 * ship's own sea within its sight of the town hall, the one out of the range + 4 of every outpost the
 * nation has seen, with a cell's margin inside the sight disc, nearest to the ship (each test first);
 * with the distance from the ship, or null when the ship cannot see the town hall from the sea.
 */
function lookPoint(ai: Ai, u: Entity, hx: number, hy: number, posts: [number, number, number][]): [number, number, number] | null {
  const w = ai.w, r = w.rules.get(u.oid)?.radius ?? 0;
  if (r <= 0) return null;
  const [ux, uy] = ai.cell(u);
  const comp = w.naval.seaComp[(uy << w.bits) | ux];
  let best: [number, number, number] | null = null, bk = Infinity;
  for (let dy = 1 - r; dy < r; dy++) for (let dx = 1 - r; dx < r; dx++) {
    const d2 = dx * dx + dy * dy;
    if (d2 >= r * r) continue;
    const x = ai.mask(hx + dx), y = ai.mask(hy + dy);
    if (!shipCell(ai, x, y) || (comp > 0 && w.naval.seaComp[(y << w.bits) | x] !== comp)) continue;
    const d = ai.dist(ux, uy, x, y);
    const k = (inRange(ai, posts, x, y) ? 2 : 0) + (d2 < (r - 1) * (r - 1) ? 0 : 1);
    const key = k * 100000 + d;
    if (key < bk) { bk = key; best = [x, y, d]; }
  }
  return best;
}

/**
 * The look by ship (2.13 round 6, the vision switch, add-on worlds): a main attack needs a look at the
 * target's town hall in the last DEF_FRESH ticks, and the explorers look only on their own island. So,
 * every think, while no ship of the nation is on a look trip: of the attack targets in their order
 * (`rankTargets`), the first that was not looked at lately and stands on an island without a town of
 * the nation, and that a free ship can see from the sea, gets a look trip: the ship sails to its look
 * point (`lookPoint`), waits there for the knowledge's next update and goes back. A warship of the
 * economy gang on its patrol first (the nearest that can see the town hall), else a transport the naval
 * planner holds idle, without passengers and without a job (the planner takes it back at once for a
 * request, which ends the trip). The look itself is the knowledge's (`Sight.update`: the town hall's
 * cell in the ship's sight disc).
 */
function shipLook(plus: AiPlus, ps: AiPlayer, towns: Town[], ranked: Candidate[]): void {
  const ai = plus.ai, w = ai.w, race = ps.race, sight = plus.sight!;
  const ships: Entity[] = [];
  for (const e of w.entities) if (e.kind === KIND_UNIT && e.alive && e.owner === race && raceOf(e) === race && w.isShip(e)) ships.push(e);
  if (!ships.length || ships.some(u => lookTripOf(ai, u) >= 0)) return;
  const pl = w.naval.planner(race);
  const war = ships.filter(u => (typeOf(u) === ShipType.Light || typeOf(u) === ShipType.Heavy) && job(ai, u)?.kind === AiJob.Explore);
  const trans = ships.filter(u => typeOf(u) === ShipType.Transport && !u.job && !u.passengers.length && pl?.ships.find(s => s.id === u.id)?.state === 1);
  if (!war.length && !trans.length) return;
  const isl = new Set(towns.map(t => w.islandAt(t.x, t.y)));
  const posts = foreignPosts(ai, race);
  for (const c of ranked) {
    if (c.def >= 0 || isl.has(w.islandAt(c.t.x, c.t.y))) continue;
    const k = sight.record(race, c.t.id);
    if (!k) continue;
    for (const group of [war, trans]) {
      let pick: Entity | undefined, at: [number, number, number] | null = null;
      for (const u of group) { const p = lookPoint(ai, u, k.x, k.y, posts); if (p && (!at || p[2] < at[2])) { pick = u; at = p; } }
      if (!pick || !at) continue;
      if (typeOf(pick) === ShipType.Transport) w.logistics.assign(pick, AiJob.Explore, 1, [at[0], at[1], 0, 0, 0, 0]);
      const d = job(ai, pick)!.data;
      d[0] = at[0]; d[1] = at[1]; d[LT_TOWN] = k.id + 1; d[LT_START] = w.tick;
      ai.walk(pick, at[0], at[1]);
      return;
    }
  }
}

/** the look by ship of the nation's think now (for tests): the id of the ship that started a look trip, -1 none */
export function shipLookNow(plus: AiPlus, race: number): number {
  const ai = plus.ai, ps = ai.players[race];
  if (!ps || !plus.sight || !ai.w.addon) return -1;
  const towns = townsOf(ai, race);
  shipLook(plus, ps, towns, rankTargets(plus, ps, milNation(plus, race), viewFor(ai, race), towns));
  for (const e of ai.w.entities) if (e.kind === KIND_UNIT && e.alive && e.owner === race && ai.w.isShip(e) && lookTripOf(ai, e) >= 0) return e.id;
  return -1;
}

/**
 * A ship's look trip (the explore job, from `shipPatrol`): the trip is over once the knowledge has a
 * look at the town hall since the trip started, or the town is gone, no longer hostile, or the trip has
 * run LOOK_TRIP_MAX ticks; then a warship patrols again (undefined: the patrol's next leg) and a
 * transport sails back to the coast of its town and ends the job. Otherwise a ship within its sight of
 * the town hall waits for the knowledge's next update, one elsewhere sails to the look point again.
 */
function lookTrip(plus: AiPlus, u: Entity, j: Job): number | undefined {
  const ai = plus.ai, w = ai.w, d = j.data, race = raceOf(u);
  const k = plus.sight!.record(race, d[LT_TOWN] - 1);
  const t = k ? w.economy.towns[k.id] : undefined;
  const over = !k || !t || !t.alive || k.look >= d[LT_START] || !ai.hostile(race, k.race) || w.tick - d[LT_START] > LOOK_TRIP_MAX;
  if (!over) {
    const [x, y] = ai.cell(u);
    if (inSightDisc(ai, x, y, k!.x, k!.y, w.rules.get(u.oid)?.radius ?? 0)) return SIGHT_EVERY;
    if (ai.walk(u, d[0], d[1])) return 10;
  }
  d[LT_TOWN] = 0; d[LT_START] = 0;
  if (typeOf(u) !== ShipType.Transport) return undefined;
  const home = w.economy.town(u.town);
  const coast = home && home.alive ? homeCoast(ai, home) : null;
  if (coast) ai.walk(u, coast[0], coast[1]);
  return w.combat.endUnitJob(u);
}
