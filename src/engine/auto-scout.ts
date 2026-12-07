// The player's auto-scout (Enhanced Edition, docs/game/enhanced-edition.md R8): a button on a scout's
// info page sends it exploring on its own, as the computer players' scouts do, but toward the land
// its nation has not explored yet. It is the scout job of the computer players (0x28, combat.md 15)
// with a marker in its data, so walking, fleeing and resuming, saving and the HUD all work as for
// theirs; any other order for the scout replaces the job and so ends the auto-scout.
//
// The nation's knowledge (what it has explored, the foreign outposts it has seen) is kept in the
// simulation for every human nation of an Enhanced world (`World.scouting`, a `Sight` of its own:
// the computer nations' one is the vision switch's and stays absent in normal games), from tick 0,
// so the scout knows what the player has already seen. Display state (the client's fog) is never
// read. Deterministic: integer state, the world generator only.

import type { World, Entity } from './world.ts';
import type { Job } from './scheduler.ts';
import { Sight } from './ai-plus/sight.ts';
import { CLASS_WATER } from '../world/terrain.ts';

/** the scout job (0x28, combat.md 15; AiJob.Explore) */
export const EXPLORE_JOB = 0x28;
/** unit type of the scout */
export const SCOUT = 24;
/** job data [4]: the player's auto-scout (the computer players' scout job has 4 entries) */
export const AUTO_SCOUT = 1;
/** the explorers' grid: cells every GRID cells, from GRID / 2 (as the computer players' explorers) */
const GRID = 8;
/** a goal not reached: given up when the walk ended farther than this from it */
const GIVE_UP = 12;
/** another auto-scout of the nation already goes within this distance: the goal costs SPREAD more */
const SPREAD_RADIUS = 24, SPREAD = 40;
/** stay this far outside the range of a seen outpost of a nation the player is hostile to */
const OUTPOST_MARGIN = 4;
const SMALL_OUTPOST = 52, LARGE_OUTPOST = 53;
const KIND_UNIT = 0, KIND_BUILDING = 1;
/** sub-cell units per cell (World SUB) */
const SUB = 256;

/** the human nations of the world (a player that is not a computer), in race order */
export function humanRaces(w: World): number[] {
  const out: number[] = [];
  for (let r = 0; r < 3; r++) { const p = w.economy.players[r]; if (p && !p.computer) out.push(r); }
  return out;
}

/** a new knowledge for the human nations of an Enhanced world, updated once; undefined when there is none to keep */
export function newScouting(w: World): Sight | undefined {
  if (w.edition !== 'enhanced') return undefined;
  const races = humanRaces(w);
  if (!races.length) return undefined;
  const s = new Sight(w, races);
  s.update();
  return s;
}

/** the unit's auto-scout job: its current job, or the job suspended behind a flight (combat.md 7.4) */
export function autoScoutJob(w: World, u: Entity): Job | undefined {
  const mine = (id: number) => {
    const j = id ? w.sched.get(id) : undefined;
    return j && !j.cancelled && j.kind === EXPLORE_JOB && j.data[4] === AUTO_SCOUT ? j : undefined;
  };
  return mine(u.job) ?? u.suspended.map(mine).find(Boolean);
}

export function autoScouting(w: World, u: Entity): boolean { return !!autoScoutJob(w, u); }

/** the command may act on this unit: an own scout on the map, alive, in an Enhanced world */
export function canAutoScout(w: World, u: Entity | undefined, player: number): u is Entity {
  return !!u && w.edition === 'enhanced' && u.kind === KIND_UNIT && u.alive && u.owner === player
    && (u.oid & 0xffff) === SCOUT && (u.oid >>> 16) === player && u.inside < 0;
}

/** start: the scout stops where it is going and explores, first leg 1 tick later (nothing when it already does) */
export function startAutoScout(w: World, u: Entity): void {
  if (autoScouting(w, u)) return;
  w.stopWalk(u);
  w.logistics.assign(u, EXPLORE_JOB, 1, [0, 0, 0, 0, AUTO_SCOUT]);
}

/** stop: the job ends and the scout stands where its current step ends */
export function stopAutoScout(w: World, u: Entity): void {
  if (!autoScouting(w, u)) return;
  w.logistics.cancelJob(u);
  w.stopWalk(u);
}

/**
 * The next leg of an auto-scout (the scout job's run when its walk has ended): the last goal, when
 * still unexplored and the scout more than GIVE_UP cells from it, is given up; the new goal is the
 * best cell of `scoutGoal`, the walk to the first free cell of the spiral around it, first plan
 * 1 + rand() % 5 ticks later, which is also the job's delay. A walk that cannot be planned gives
 * the goal up at once. Data [goal x, goal y, a walk was made, legs, AUTO_SCOUT]. Undefined: nothing
 * left to explore (the caller goes on as the computer players' scouts: a random cell).
 */
export function autoScoutLeg(w: World, u: Entity, j: Job, rand: () => number): number | undefined {
  const sight = w.scouting, race = u.oid >>> 16;
  if (!sight?.nation(race)) return undefined;
  const d = j.data, [ux, uy] = cellOf(u);
  if (d[2] && !sight.explored(race, d[0], d[1]) && w.logistics.dist(ux, uy, d[0], d[1]) > GIVE_UP) sight.giveUp(race, d[0], d[1]);
  const goal = scoutGoal(w, sight, race, u);
  if (!goal) return undefined;
  const m = w.size - 1;
  const c = w.naval.spiral(goal[0], goal[1], GRID, (px, py) => w.blocked[((py & m) << w.bits) | (px & m)] === 0) ?? goal;
  const delay = 1 + (rand() % 5);
  d[0] = goal[0]; d[1] = goal[1]; d[2] = 0; d[3] = (d[3] ?? 0) + 1;
  if (w.follow(u, c[0], c[1], 0, delay)) d[2] = 1;
  else sight.giveUp(race, goal[0], goal[1]);
  return delay;
}

/**
 * The goal (R8): of the cells every GRID cells (offset GRID / 2), those the nation has not explored,
 * not water, on the scout's landmass (add-on: its island), not given up, farther from the scout than
 * its own sight radius (it sees those anyway) and out of the range + OUTPOST_MARGIN of every
 * completed outpost the nation has seen of a nation it is hostile to; the one with the smallest cost:
 * the distance from the scout plus half the distance from the nation's nearest town (the land near
 * home first), plus SPREAD within SPREAD_RADIUS of another of its auto-scouts' goals. Null: none left.
 */
export function scoutGoal(w: World, sight: Sight, race: number, u: Entity): [number, number] | null {
  const [ux, uy] = cellOf(u), N = w.size, dist = (ax: number, ay: number, bx: number, by: number) => w.logistics.dist(ax, ay, bx, by);
  const radius = w.rules.get(u.oid)?.radius ?? 0;
  const land = (x: number, y: number) => (w.addon ? w.islandAt(x, y) === w.islandAt(ux, uy) : w.sameLand(ux, uy, x, y));
  const towns = w.economy.towns.filter(t => t && t.alive && t.race === race);
  // the goals of the nation's other auto-scouts
  const goals: [number, number][] = [];
  // the outposts seen of the nations it is hostile to: cell and range
  const posts: [number, number, number][] = [];
  const nation = sight.nation(race)!;
  for (const e of w.entities) {
    if (!e.alive) continue;
    if (e.kind === KIND_UNIT && e.id !== u.id && e.owner === race && (e.oid & 0xffff) === SCOUT) {
      const oj = autoScoutJob(w, e);
      if (oj && oj.data[2]) goals.push([oj.data[0], oj.data[1]]);
    } else if (e.kind === KIND_BUILDING && e.complete && nation.seen.has(e.id)) {
      const type = e.oid & 0xffff, r = e.oid >>> 16;
      if ((type === SMALL_OUTPOST || type === LARGE_OUTPOST) && r !== race && r <= 2 && w.diplomacy.hostile(race, r)) {
        const [x, y] = cellOf(e);
        posts.push([x, y, w.rules.get(e.oid)?.radius || 15]);
      }
    }
  }
  let best: [number, number] | null = null, bs = Infinity;
  for (let gy = GRID >> 1; gy < N; gy += GRID) {
    for (let gx = GRID >> 1; gx < N; gx += GRID) {
      if (sight.explored(race, gx, gy) || w.terrain.cls[(gy << w.bits) | gx] === CLASS_WATER) continue;
      const du = dist(ux, uy, gx, gy);
      if (du <= radius || !land(gx, gy) || sight.givenUp(race, gx, gy)) continue;
      if (posts.some(([px, py, r]) => dist(px, py, gx, gy) <= r + OUTPOST_MARGIN)) continue;
      let c = du, dt = Infinity;
      for (const t of towns) dt = Math.min(dt, dist(t.x, t.y, gx, gy));
      if (dt < Infinity) c += dt >> 1;
      if (goals.some(([ox, oy]) => dist(ox, oy, gx, gy) < SPREAD_RADIUS)) c += SPREAD;
      if (c < bs) { bs = c; best = [gx, gy]; }
    }
  }
  return best;
}

const cellOf = (e: Entity): [number, number] => [Math.floor(e.x / SUB), Math.floor(e.y / SUB)];
