// Enhanced expansion and research (docs/game/enhanced-edition.md 2.7, 2.8, 2.11): outposts toward
// resources and space, founding new towns at scored sites with the founder fixes (S8), and the
// research order that never leaves an available invention open (S7). The outpost wish is asked by
// the planner (planner.ts), the research choices come from the laboratory events and the
// economy's re-scan, the founding from the nation's think and its mission job (0x36).

import type { Job } from '../scheduler.ts';
import type { Entity } from '../world.ts';
import type { Town } from '../economy.ts';
import type { Ai, AiPlayer } from '../ai.ts';
import type { Census } from '../ai-town.ts';
import type { AiPlus } from './index.ts';
import type { EcoTown } from './economy.ts';
import type { PlanTown } from './planner.ts';
import { mixValue } from './mix.ts';
import { AiJob, Grp, U, B, KIND_UNIT, KIND_BUILDING, KIND_NATURE } from '../ai-defs.ts';
import { NC } from '../logistics.ts';
import { NJ, ShipType, HARBOUR, SHIPYARD } from '../naval.ts';
import { MAX_TOWNS } from '../economy.ts';
import { CLASS_WATER } from '../../world/terrain.ts';
import { ecoOf, FAR } from './economy.ts';
import { planOf, ROOM_WANT } from './planner.ts';
import { ruleOf } from './sites.ts';
import { levelOf } from './military.ts';
import { humanNeeds, dueResearch } from './needs.ts';

/** a needed resource up to this far from the stores (and outside the territory) asks for an outpost
 *  toward it; one outpost reaches 10..20 cells, so farther resources are reached by a chain of them */
const OUTPOST_REACH = 70;
/** a nation founds at most this many towns (2.7), and one per this many free land cells */
const MAX_PLUS_TOWNS = 8, LAND_PER_TOWN = 2500;
/** founding: smallest town above this population (military.ts `DIFFICULTY` `found`: 25 on Normal), or a town without sites (2.7) */
/** new town sites: distance to own towns, minimum distance to foreign towns (2.7) */
const OWN_MIN = 35, OWN_MAX = 70, FOREIGN_MIN = 40;
/** the free land is recounted, the best site searched again, after this many ticks */
const LAND_EVERY = 3000, SITE_EVERY = 1500;
/** a founding mission gives up after this many ticks */
const MISSION_TICKS = 9000;
/** a laboratory without a topic looks again every this many ticks (2.8) */
const RESCAN = 500;
/** outposts get research priority once a town has this many buildings (2.7) */
const OUTPOST_RESEARCH_BUILDINGS = 15;
/** 16 directions at radius 30 (integers: no trigonometry in the simulation) */
const DIRS: [number, number][] = [[30, 0], [28, 11], [21, 21], [11, 28], [0, 30], [-11, 28], [-21, 21], [-28, 11],
  [-30, 0], [-28, -11], [-21, -21], [-11, -28], [0, -30], [11, -28], [21, -21], [28, -11]];

/** per-nation expansion state (integers only; every field defaults on first use) */
export interface ExpNation {
  /** placeholder of the first Enhanced saves (always 0) */
  v: number;
  /** the founding mission's job id (0 none) and the tick it started */
  found: number; start: number;
  /** the best founding site found (x, y; -1 none) and the tick of that search */
  site: number[]; siteAt: number;
  /** founding sites given up (flat x, y; the last 16) */
  bad: number[];
  /** free land cells (land below the mountains, in no territory) and the tick they were counted (-1 never) */
  land: number; landAt: number;
  /** failed walks of the running mission's founder */
  walkFails: number;
  /** the tick the nation's last new town was founded (absent: none yet; the founding gap counts from it) */
  last?: number;
}

export const newExpNation = (): ExpNation => ({ v: 0, found: 0, start: 0, site: [-1, -1], siteAt: -SITE_EVERY, bad: [], land: -1, landAt: -LAND_EVERY, walkFails: 0 });
export function digestExpNation(s: ExpNation, mix: (n: number) => void): void { mixValue(s, mix); }

/** the nation's expansion state with every field present (older Enhanced saves lack some) */
export function expOf(plus: AiPlus, race: number): ExpNation {
  const s = plus.nation(race).exp;
  const d = newExpNation();
  for (const k of Object.keys(d) as (keyof ExpNation)[]) if (s[k] === undefined || s[k] === null) (s as unknown as Record<string, unknown>)[k] = d[k];
  return s;
}

// ---------------------------------------------------------------- outposts (2.7, fixes S4)

/**
 * Does the town want one more outpost (asked by the planner's targets)? Not while an outpost site
 * is open. Wanted (and the goal set) when (b) a short good (wanted buildings and sites ask for
 * more than the stock) has its nearest wood or stone more than 25 and at most 70 cells from every
 * store and outside the territory: toward it; (a) wanted buildings found no site in the last three
 * evaluations, (d) fewer than 8 house sites are left in the territory (`PlanTown.room`, 2.6 "Room
 * for outposts"), or (c) the town has more than 40 people and fewer outposts than population / 20
 * (the difficulty's `perOutpost`): toward the direction with the most free land.
 */
export function outpostWanted(plus: AiPlus, t: Town, p: PlanTown, c: Census): boolean {
  const ai = plus.ai, w = ai.w;
  const all = c.all[B.SmallOutpost] + c.all[B.LargeOutpost], done = c.done[B.SmallOutpost] + c.done[B.LargeOutpost];
  if (all > done) return false;
  const e = ecoOf(plus, t.id), need = p.need;
  for (let k = 0; k < 2; k++) {
    // only a good that is short (the wanted buildings and sites ask for more than the stock)
    const good = k + 1;
    if (e.far[k] <= FAR || e.far[k] > OUTPOST_REACH || (need[good] ?? 0) <= t.stock[good]) continue;
    const x = e.farAt[2 * k], y = e.farAt[2 * k + 1];
    if (w.territory.ownerAt(x, y) === t.id) continue;
    p.goal = [x, y, 2];
    return true;
  }
  const reason = p.fails >= 3 ? 1 : p.room >= 0 && p.room < ROOM_WANT ? 4 : t.population > 40 && all < Math.trunc(t.population / levelOf(ai).perOutpost) ? 3 : 0;
  if (!reason) return false;
  const g = freeDirection(ai, t);
  if (!g) { p.goal = [-1, -1, 0]; return false; }
  p.goal = [g[0], g[1], reason];
  return true;
}

/** the point 30 cells from the town centre, of 16 directions, with the most free land around it (land below the mountains, in no territory) */
function freeDirection(ai: Ai, t: Town): [number, number] | null {
  const w = ai.w, m = w.size - 1;
  let best: [number, number] | null = null, bs = 8;
  for (const [dx, dy] of DIRS) {
    const cx = (t.x + dx) & m, cy = (t.y + dy) & m;
    let s = 0;
    for (let oy = -8; oy <= 8; oy += 4) for (let ox = -8; ox <= 8; ox += 4) {
      const x = (cx + ox) & m, y = (cy + oy) & m, i = (y << w.bits) | x;
      if (w.terrain.cls[i] !== CLASS_WATER && w.terrain.height[i] <= w.mountain && w.territory.ownerAt(x, y) < 0) s++;
    }
    if (s > bs) { bs = s; best = [cx, cy]; }
  }
  return best;
}

// ---------------------------------------------------------------- research (2.8, fixes S7)

/**
 * The enhanced research choice for town t: the first invention that is not complete, not the
 * project of another town of the nation, and whose prerequisites are complete, in the race's
 * priority order (the stonemason's and the woodcutter's inventions, hunting, in the add-on the
 * shipyard, harbour, fishing boat and transport ship, the outposts once a town has 15 buildings,
 * the warehouse, the barracks, the outposts, the mine, the armoury; for a priority invention
 * whose prerequisites are open, the first open prerequisite that is available),
 * then in table order. The whole table is scanned every time; the original's cursor is not used.
 */
export function pickResearch(plus: AiPlus, t: Town): number {
  const ai = plus.ai, w = ai.w, eco = w.economy, p = eco.players[t.race];
  if (!p) return -1;
  const n = p.costs.length;
  const pre = ai.prerequisites[t.race] ?? [];
  const busy = new Set<number>();
  for (const o of eco.towns) if (o && o.alive && o.race === t.race && o.id !== t.id && o.research >= 0 && !eco.researched(p, o.research)) busy.add(o.research);
  const done = (i: number) => i >= 0 && i < n && eco.researched(p, i);
  const ok = (i: number) => i >= 0 && i < n && !done(i) && !busy.has(i) && (pre[i] ?? []).every(q => q < 0 || done(q));
  const resolve = (i: number, depth: number): number => {
    if (i < 0 || i >= n || done(i) || depth > n) return -1;
    if (ok(i)) return i;
    for (const q of pre[i] ?? []) if (q >= 0 && !done(q)) { const r = resolve(q, depth + 1); if (r >= 0) return r; }
    return -1;
  };
  const inv = (ty: number) => ruleOf(ai, t, ty)?.invention ?? -1;
  const big = eco.towns.some(o => o && o.alive && o.race === t.race && townBuildings(ai, o) >= OUTPOST_RESEARCH_BUILDINGS);
  const outposts = [inv(B.SmallOutpost), inv(B.LargeOutpost)];
  // add-on: the shipyard, the harbour, the fishing boat and the transport ship after hunting (an
  // island town grows only by sea)
  const naval = w.addon ? [inv(SHIPYARD), inv(HARBOUR), inv(ShipType.Fishing), inv(ShipType.Transport)] : [];
  // the human rules (2.13 step 2): the farm's and the need buildings' inventions once they are due
  const due = humanNeeds(ai) ? dueResearch(ai, t, inv) : [];
  const order = [inv(U.Stonemason), inv(U.Woodcutter), inv(U.Hunter), ...due, ...naval, ...(big ? outposts : []), inv(B.Warehouse), inv(B.Barracks),
    ...outposts, inv(B.Mine), inv(B.Armoury)];
  for (const i of order) { const r = resolve(i, 0); if (r >= 0) return r; }
  for (let i = 0; i < n; i++) if (ok(i)) return i;
  return -1;
}

function townBuildings(ai: Ai, t: Town): number {
  let n = 0;
  for (const e of ai.w.entities) if (e.kind === KIND_BUILDING && e.town === t.id && e.alive && e.complete) n++;
  return n;
}

/** select a project in a town (`0045a570`): the invention is marked started for the race, as in Classic */
function invent(ai: Ai, ps: AiPlayer, t: Town, i: number): void {
  ps.started ??= [];
  if (!ps.started.includes(i)) { ps.started.push(i); ps.started.sort((a, b) => a - b); }
  ai.w.economy.selectResearch(t, i);
}

/**
 * A laboratory of the town became active: a running project is kept (the original replaces it and
 * leaves it orphaned, ADT 1.11), otherwise the enhanced pick. Always handled.
 */
export function labActive(plus: AiPlus, ps: AiPlayer, town: number): boolean {
  const ai = plus.ai, eco = ai.w.economy, t = eco.towns[town], p = eco.players[ps.race];
  if (!t || !p) return true;
  if (t.research >= 0 && !eco.researched(p, t.research)) return true;
  const i = pickResearch(plus, t);
  if (i >= 0) invent(ai, ps, t, i);
  return true;
}

/** the town's research project completed: the enhanced pick (no override, no cursor). Always handled */
export function researchDone(plus: AiPlus, ps: AiPlayer, town: number): boolean {
  const ai = plus.ai, t = ai.w.economy.towns[town];
  if (!t) return true;
  const i = pickResearch(plus, t);
  if (i >= 0) invent(ai, ps, t, i);
  return true;
}

/**
 * The re-scan (economy phase 0, every 500 ticks): a town whose first laboratory is active and that
 * has no open project picks one, so nothing stays open for good (2.8).
 */
export function researchRescan(plus: AiPlus, t: Town, e: EcoTown): void {
  const ai = plus.ai, w = ai.w, eco = w.economy, p = eco.players[t.race], ps = ai.players[t.race];
  if (!p || !ps || w.tick - e.scan < RESCAN) return;
  e.scan = w.tick;
  if (t.research >= 0 && !eco.researched(p, t.research)) return;
  if (!ai.list(t, B.Lab)[0]?.active) return;
  const i = pickResearch(plus, t);
  if (i >= 0) invent(ai, ps, t, i);
}

// ---------------------------------------------------------------- new towns (2.7, fixes S8)

/**
 * The expansion part of the nation's think (every 150 ticks; replaces the original's founding
 * check 1.12): founders in group 54 without a running mission are released; a new town is wanted
 * while the nation has fewer living towns than the difficulty allows (Leicht 4, Mittel 6, Schwer
 * 8; never more than 8 or the UI's 10 entries), the difficulty's gap since its last new town has
 * passed (Leicht 15,000, Mittel 9,000, Schwer 6,000 ticks), the map still has 2,500 free land
 * cells, a founding site exists and the towns are developed: the smallest above the difficulty's
 * population (25; Schwer 20), or a town that is really full (its wanted buildings found no site
 * three times in a row **and** it has room for at most one house; a single building type that
 * fits nowhere, a harbour or a mine, does not count). Then the largest town wants a founder
 * (C[10] = 1), and a free founder outside the buildings of any town of the nation starts the
 * mission.
 */
export function expansionThink(plus: AiPlus, ps: AiPlayer): boolean {
  const ai = plus.ai, w = ai.w, eco = w.economy, p = eco.players[ps.race];
  if (!p) return true;
  const x = expOf(plus, ps.race);
  const towns = p.towns.map(id => eco.towns[id]).filter((t): t is Town => !!t && t.alive && !!ai.town(t.id));
  if (!ai.live(x.found)) x.found = 0;
  const missionFounder = x.found ? (w.sched.get(x.found)?.data[1] ?? 0) : 0;
  for (const e of w.entities) {
    if (e.kind === KIND_UNIT && e.owner === ps.race && e.group === Grp.Founder && e.alive && e.id !== missionFounder) e.group = Grp.None;
  }
  for (const t of towns) ai.town(t.id)!.C[U.Founder] = 0;
  if (!towns.length) return true;
  if (w.tick - x.landAt >= LAND_EVERY || x.land < 0) { x.land = freeLand(ai); x.landAt = w.tick; }
  let small = towns[0], large = towns[0];
  for (const t of towns) { if (t.population < small.population) small = t; if (t.population > large.population) large = t; }
  const L = levelOf(ai);
  const full = (t: Town) => { const pl = planOf(plus, t.id); return pl.fails >= 3 && pl.room >= 0 && pl.room <= 1; };
  const developed = small.population > L.found || towns.some(full);
  if (towns.length >= L.maxTowns || p.towns.length >= Math.min(MAX_PLUS_TOWNS, MAX_TOWNS) || x.land < LAND_PER_TOWN || !developed) return true;
  if (x.last !== undefined && w.tick - x.last < L.foundGap) return true;
  if (w.tick - x.siteAt >= SITE_EVERY) {
    x.site = townSite(plus, ps.race) ?? [-1, -1];
    x.siteAt = w.tick;
  }
  if (x.site[0] < 0) return true;
  ai.town(large.id)!.C[U.Founder] = 1;
  if (x.found) return true;
  let f: Entity | undefined;
  // R5: without ships only a founder on the site's landmass can found there
  const reach = (e: Entity) => w.addon || w.sameLand(...ai.cell(e), x.site[0], x.site[1]);
  for (const t of [large, ...towns]) {
    f = w.entities.find(e => e.kind === KIND_UNIT && e.town === t.id && (e.oid & 0xffff) === U.Founder && (e.oid >>> 16) === t.race && ai.free(e) && e.inside < 0 && reach(e));
    if (f) break;
  }
  if (!f) return true;
  x.found = w.sched.create(AiJob.Founding, ps.race, 1 + (ai.rand() % 50), [f.town, f.id, x.site[0], x.site[1], 1, ...(w.addon ? [0] : [])]).id;
  x.start = w.tick;
  x.walkFails = 0;
  f.group = Grp.Founder;
  return true;
}

/** land cells below the mountains that lie in no territory */
function freeLand(ai: Ai): number {
  const w = ai.w, ter = w.territory, n = w.size, cls = w.terrain.cls, h = w.terrain.height;
  let c = 0;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = (y << w.bits) | x;
    if (cls[i] !== CLASS_WATER && h[i] <= w.mountain && ter.owner[ter.blockOf(x, y)] === 0xffff) c++;
  }
  return c;
}

/**
 * The best founding site (2.7): candidates are the map's start candidates and a grid of points
 * every 8 cells around each own town; a candidate must lie in no territory, on land, 35..70 cells
 * from the nearest own town and at least 40 from every foreign town. Score: free land within 12
 * cells, forest (up to 30) and stone (up to 20) within about 20 cells, a little less with distance.
 * Around the best candidates the original's site test (`Ai.siteValid`, the radius-20 ring walk)
 * gives the exact site. Under the vision switch (2.13 round 4) the candidates and the site lie on
 * explored cells and the foreign towns are the known ones (their recorded positions).
 */
function townSite(plus: AiPlus, race: number): [number, number] | null {
  const ai = plus.ai, w = ai.w, eco = w.economy, m = w.size - 1, x = expOf(plus, race);
  const own: [number, number][] = [], foreign: [number, number][] = [];
  const sight = plus.sight;
  for (const t of eco.towns) if (t && t.alive) { if (t.race === race) own.push([t.x, t.y]); else if (!sight) foreign.push([t.x, t.y]); }
  if (sight) for (const k of sight.records(race)) foreign.push([k.x, k.y]);
  if (!own.length) return null;
  // trees and stones per 8 x 8 block
  const G = Math.max(1, w.size >> 3), gm = G - 1;
  const trees = new Uint16Array(G * G), stones = new Uint16Array(G * G);
  for (const e of w.entities) {
    if (e.kind !== KIND_NATURE || !e.alive) continue;
    const cls = w.rules.get(e.oid)?.cls ?? -1;
    if (cls !== NC.Tree && cls !== NC.Stone) continue;
    const [ex, ey] = ai.cell(e);
    const b = ((ey >> 3) & gm) * G + ((ex >> 3) & gm);
    if (cls === NC.Tree) trees[b]++; else stones[b]++;
  }
  const lands = ownLands(ai, race);
  const cands: [number, number][] = [...ai.points(3)];
  for (const [tx, ty] of own) for (let dy = -OWN_MAX; dy <= OWN_MAX; dy += 8) for (let dx = -OWN_MAX; dx <= OWN_MAX; dx += 8) cands.push([tx + dx, ty + dy]);
  const scored: [number, number, number][] = [];
  const seen = new Set<number>();
  for (const [px, py] of cands) {
    const cx = px & m, cy = py & m, ci = (cy << w.bits) | cx;
    if (seen.has(ci)) continue;
    seen.add(ci);
    if (sight && !sight.explored(race, cx, cy)) continue;
    if (w.terrain.cls[ci] === CLASS_WATER || w.territory.ownerAt(cx, cy) >= 0) continue;
    if (lands && !lands.has(w.landMass(cx, cy))) continue;
    let bad = false;
    for (let k = 0; k + 1 < x.bad.length; k += 2) if (ai.dist(cx, cy, x.bad[k], x.bad[k + 1]) < 8) bad = true;
    if (bad) continue;
    let dOwn = Infinity, dFor = Infinity;
    for (const [ox, oy] of own) dOwn = Math.min(dOwn, ai.dist(cx, cy, ox, oy));
    for (const [ox, oy] of foreign) dFor = Math.min(dFor, ai.dist(cx, cy, ox, oy));
    if (dOwn < OWN_MIN || dOwn > OWN_MAX || dFor < FOREIGN_MIN) continue;
    let land = 0;
    for (let oy = -12; oy <= 12; oy += 3) for (let ox = -12; ox <= 12; ox += 3) {
      const lx = (cx + ox) & m, ly = (cy + oy) & m, i = (ly << w.bits) | lx;
      if (w.terrain.cls[i] !== CLASS_WATER && w.terrain.height[i] <= w.mountain && w.territory.ownerAt(lx, ly) < 0) land++;
    }
    if (land < 40) continue;
    let tr = 0, st = 0;
    const gx = cx >> 3, gy = cy >> 3;
    for (let oy = -2; oy <= 2; oy++) for (let ox = -2; ox <= 2; ox++) {
      const b = ((gy + oy) & gm) * G + ((gx + ox) & gm);
      tr += trees[b]; st += stones[b];
    }
    scored.push([land + 2 * Math.min(30, tr) + 3 * Math.min(20, st) - Math.trunc(dOwn / 4), cx, cy]);
  }
  scored.sort((a, b) => b[0] - a[0] || a[2] - b[2] || a[1] - b[1]);
  for (const [, cx, cy] of scored.slice(0, 6)) {
    const site = w.naval.siteSearch(cx, cy, 20, (sx, sy) => (!sight || sight.explored(race, sx, sy)) && ai.siteValid(race, sx, sy) && (!lands || lands.has(w.landMass(sx, sy))));
    if (site) return site;
  }
  return null;
}

/** the founding site the nation would choose now (`townSite`, for tests) */
export function foundingSite(plus: AiPlus, race: number): [number, number] | null { return townSite(plus, race); }

/**
 * R5 (enhanced-edition.md): in a world without ships a founder can found only on his own
 * landmass, so sites only on the landmasses of the nation's towns (null in add-on worlds, where
 * the founder sails, 2.11)
 */
function ownLands(ai: Ai, race: number): Set<number> | null {
  const w = ai.w;
  if (w.addon) return null;
  const s = new Set<number>();
  for (const t of w.economy.towns) if (t && t.alive && t.race === race) s.add(w.landMass(t.x, t.y));
  return s;
}

/**
 * The founder's goal (1.12 step f): the original's approach cell (`Ai.approachCell`) when it lies on
 * the site's landmass, else the first cell of the same search that does (R5: a goal across the
 * water would leave the founder on the wrong shore)
 */
function approachOn(ai: Ai, x: number, y: number): [number, number] | null {
  const w = ai.w, c = ai.approachCell(x, y);
  if (!c || w.sameLand(c[0], c[1], x, y)) return c;
  return w.naval.siteSearch(x, y, 30, (px, py) => {
    const d = ai.dist(px, py, x, y);
    return d >= 8 && d <= 15 && !w.blocked[(py << w.bits) | px] && w.landMass(px, py) !== 0 && w.sameLand(px, py, x, y);
  });
}

/** remember a founding site that did not work out (the last 16) */
function giveUp(x: ExpNation, sx: number, sy: number): void {
  x.bad.push(sx, sy);
  while (x.bad.length > 32) x.bad.splice(0, 2);
  x.site = [-1, -1];
  x.siteAt = -SITE_EVERY;
}

/**
 * A founding mission (kind 0x36, every 50 ticks; the original's run order a..f of 1.12 with the
 * fixes of S8): data [town, founder, x, y, has target] plus, in the add-on, [ship request]. The
 * founder must be free and outside the buildings; aboard a ship the mission waits and goes on
 * after the trip; a mission that finds no site, cannot reach it or runs longer than 9,000 ticks
 * releases its founder (group 0) and ends.
 */
export function foundingRun(plus: AiPlus, job: Job): number | undefined {
  const ai = plus.ai, w = ai.w, eco = w.economy, lg = w.logistics;
  const ps = ai.players[job.owner];
  if (!ps) return 0;
  const x = expOf(plus, ps.race);
  const d = job.data;
  const stop = (f?: Entity) => {
    if (f) {
      const j = f.job ? w.sched.get(f.job) : undefined;
      if (j && !j.cancelled && j.kind === NJ.Wait) { if (d[5]) w.naval.cancelRequest(ps.race, d[5]); lg.cancelJob(f); }
      if (f.group === Grp.Founder) f.group = Grp.None;
    }
    if (x.found === job.id) x.found = 0;
    return 0;
  };
  const t = eco.town(d[0]);
  if (!t || !t.alive) return stop(d[1] ? w.get(d[1]) : undefined);
  if (!d[1]) {
    const f = w.entities.find(e => e.kind === KIND_UNIT && e.town === t.id && (e.oid & 0xffff) === U.Founder && (e.oid >>> 16) === t.race && ai.free(e) && e.inside < 0);
    if (!f) return stop();
    f.group = Grp.Founder;
    d[1] = f.id;
  }
  const f = w.get(d[1]);
  if (!f || !f.alive || (f.oid & 0xffff) !== U.Founder || f.group !== Grp.Founder) return stop(f);
  if (w.tick - x.start > MISSION_TICKS) { giveUp(x, d[2], d[3]); return stop(f); }
  // b: aboard a ship the mission goes on after the trip (2.11); inside a building it ends
  if (f.inside >= 0) return w.get(f.inside)?.kind === KIND_UNIT ? 50 : stop(f);
  // c: the target is not (or no longer) valid: a new site; the founder's job (and a ship request) is dropped
  if (!d[4] || !ai.siteValid(ps.race, d[2], d[3])) {
    const site = townSite(plus, ps.race);
    if (!site) { giveUp(x, d[2], d[3]); return stop(f); }
    [d[2], d[3]] = site; d[4] = 1;
    x.site = [site[0], site[1]]; x.siteAt = w.tick;
    const j = f.job ? w.sched.get(f.job) : undefined;
    if (j && !j.cancelled) {
      if (j.kind === NJ.Wait && d[5]) w.naval.cancelRequest(ps.race, d[5]);
      lg.cancelJob(f);
    }
    if (f.path) w.halt(f);
    if (d.length > 5) d[5] = 0;
    return 50;
  }
  // R5: the founder can found only on his landmass; without ships one on another landmass never gets there
  const sameLand = w.sameLand(...ai.cell(f), d[2], d[3]);
  if (!sameLand && !w.addon) { giveUp(x, d[2], d[3]); return stop(f); }
  const dist = ai.distTo(f, d[2], d[3]);
  // d: 8..15 cells from the site (and on its landmass, R5): the town is founded there (the engine's founding)
  if (dist >= 8 && dist <= 15 && sameLand) {
    const j = f.job ? w.sched.get(f.job) : undefined;
    if (j && !j.cancelled && j.kind === 0x0e) return 50;
    f.group = Grp.None;
    if (lg.found(f, d[2], d[3], false)) {
      x.last = w.tick;
      for (const id of eco.players[ps.race]?.towns ?? []) { const s = ai.town(id); if (s) s.C[U.Founder] = 0; }
      x.site = [-1, -1]; x.siteAt = -SITE_EVERY;
      if (x.found === job.id) x.found = 0;
      return 0;
    }
    f.group = Grp.Founder;
    d[4] = 0;
    return 50;
  }
  // e: busy: a job or a walk under way (waiting for a ship whose request ended: ask again)
  if (f.job || f.path) {
    const j = f.job ? w.sched.get(f.job) : undefined;
    if (j && !j.cancelled && j.kind === NJ.Wait && d[5] && !w.naval.requestOpen(ps.race, d[5])) lg.cancelJob(f);
    return 50;
  }
  // f: a free cell 8..15 from the site, on its landmass (R5); on another island a ship is asked for
  const c = approachOn(ai, d[2], d[3]);
  if (!c) { giveUp(x, d[2], d[3]); d[4] = 0; return 50; }
  if (w.addon) {
    const here = w.islandAt(...ai.cell(f)), there = w.islandAt(c[0], c[1]);
    if (here !== there) {
      const [fx, fy] = ai.cell(f);
      d[5] = w.naval.request(ps.race, 1, 0, fx, fy, c[0], c[1]);
      if (d[5]) w.naval.addWaiting(ps.race, d[5], f);
      return 50;
    }
  }
  if (!ai.walkToward(f, c[0], c[1], 5) && ++x.walkFails >= 5) { giveUp(x, d[2], d[3]); return stop(f); }
  return 50;
}
