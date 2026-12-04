// The Enhanced Edition's computer player (docs/game/enhanced-edition.md 2). It runs on the job
// skeleton of the original (ai.ts, ai-town.ts: think, planner, economy, military, army, founding
// jobs) and only in worlds of the Enhanced Edition: `Ai.runJob` asks `AiPlus.runJob` first, and a
// hook that returns `undefined` leaves the job to the Classic routine. So every part can be
// replaced on its own, and an Enhanced world without replaced parts behaves like Classic.
//
// Modules (each owns its state type, factory, digest and hooks):
//   economy.ts    town economy: ledger, reserves, producer control, gatherers, storage (2.5)
//   planner.ts    building and training wants, anti-stall rules, site finder (2.6)
//   expansion.ts  outposts, garrisons, founding new towns (2.7), research order (2.8)
//   military.ts   defence floor, field army, raids (2.9)
//   diplomacy.ts  opinions and offers (2.10)
//   needs.ts      food, need buildings, own luxury, crop pickers, police under the human
//                 happiness switch (2.13 step 2); the porters under the hauling switch: planner.ts
//   sight.ts      the computer nations' knowledge of the map under the vision switch (2.13 step 2
//                 round 4); its users: military.ts (targets, army, raids, threat, scouts),
//                 expansion.ts (founding sites), diplomacy.ts (opinions), sites.ts (watchtowers)
// All state is integer / JSON and lives in `PlusState` (the AI snapshot's `plus`, hashed through
// `digest`), except the knowledge (`sight`), which the World saves and hashes itself, only while the
// vision switch is set. Randomness only through `ai.rand()`.

import type { Job } from '../scheduler.ts';
import type { Entity } from '../world.ts';
import type { Ai, AiPlayer } from '../ai.ts';
import { AiJob } from '../ai-defs.ts';
import * as eco from './economy.ts';
import * as plan from './planner.ts';
import * as exp from './expansion.ts';
import * as mil from './military.ts';
import * as dip from './diplomacy.ts';
import type { Sight } from './sight.ts';

/** per computer nation */
export interface PlusNation {
  race: number;
  exp: exp.ExpNation;
  mil: mil.MilNation;
  dip: dip.DipNation;
}

/** per computer town */
export interface PlusTown {
  town: number;
  eco: eco.EcoTown;
  plan: plan.PlanTown;
  mil: mil.MilTown;
}

export interface PlusState {
  v: 1;
  nations: (PlusNation | null)[];
  towns: (PlusTown | null)[];
}

export class AiPlus {
  readonly ai: Ai;
  state: PlusState = { v: 1, nations: [null, null, null], towns: [] };
  /** the computer nations' knowledge (sight.ts): only under the vision switch (made, saved and hashed by the World), else null */
  sight: Sight | null = null;

  constructor(ai: Ai) { this.ai = ai; }

  /** the state of a computer nation, made on first use */
  nation(race: number): PlusNation {
    let n = this.state.nations[race];
    if (!n) this.state.nations[race] = n = { race, exp: exp.newExpNation(), mil: mil.newMilNation(), dip: dip.newDipNation() };
    return n;
  }

  /** the state of a computer town, made on first use */
  town(id: number): PlusTown {
    let t = this.state.towns[id];
    if (!t) this.state.towns[id] = t = { town: id, eco: eco.newEcoTown(), plan: plan.newPlanTown(), mil: mil.newMilTown() };
    return t;
  }

  /**
   * An AI job of an Enhanced world: the job's delay when an enhanced routine handled it, or
   * `undefined` to run the Classic routine.
   */
  runJob(job: Job): number | undefined {
    switch (job.kind) {
      case AiJob.Planner: return plan.plannerRun(this, job);
      case AiJob.Economy: return eco.economyRun(this, job);
      case AiJob.Military: return mil.militaryRun(this, job);
      case AiJob.Army: return mil.armyRun(this, job);
      case AiJob.Founding: return exp.foundingRun(this, job);
      default: return undefined;
    }
  }

  // The nation's think (every 150 ticks) stays the Classic routine `Ai.runThink`; in an Enhanced
  // world each of its three parts asks its hook first and runs the Classic part when the hook
  // returns false: diplomacy, then the military part (scouts, troop wants, candidates, attack or
  // join), then expansion (founding).
  diplomacyThink(ps: AiPlayer): boolean { return dip.diplomacyThink(this, ps); }
  militaryThink(ps: AiPlayer): boolean { return mil.militaryThink(this, ps); }
  expansionThink(ps: AiPlayer): boolean { return exp.expansionThink(this, ps); }

  /** the patrol of a computer warship, or a ship's look trip under the vision switch (explore job 0x28): its delay, or undefined for the Classic random cell (2.11, 2.13 round 6) */
  shipPatrol(u: Entity, job: Job): number | undefined { return mil.shipPatrol(this, u, job); }
  /** an explorer's next leg under the vision switch (explore job 0x28): its delay, or undefined for the Classic random cell (2.13 round 4) */
  scoutLeg(u: Entity, job: Job): number | undefined { return mil.scoutLeg(this, u, job); }

  /** a Classic hook point the enhanced research order replaces (laboratory activation, 1.11 / 2.8) */
  labActive(ps: AiPlayer, townId: number): boolean { return exp.labActive(this, ps, townId); }
  /** a Classic hook point the enhanced research order replaces (project completed) */
  researchDone(ps: AiPlayer, townId: number): boolean { return exp.researchDone(this, ps, townId); }

  /** true once any enhanced state exists (Classic worlds never make any) */
  active(): boolean { return this.state.nations.some(Boolean) || this.state.towns.some(Boolean); }

  snapshot(): PlusState { return JSON.parse(JSON.stringify(this.state)) as PlusState; }

  restore(s: PlusState | undefined): void {
    this.state = s ? (JSON.parse(JSON.stringify(s)) as PlusState) : { v: 1, nations: [null, null, null], towns: [] };
  }

  digest(mix: (v: number) => void): void {
    for (const n of this.state.nations) {
      if (!n) { mix(-1); continue; }
      mix(n.race); exp.digestExpNation(n.exp, mix); mil.digestMilNation(n.mil, mix); dip.digestDipNation(n.dip, mix);
    }
    for (const t of this.state.towns) {
      if (!t) { mix(-1); continue; }
      mix(t.town); eco.digestEcoTown(t.eco, mix); plan.digestPlanTown(t.plan, mix); mil.digestMilTown(t.mil, mix);
    }
  }
}
