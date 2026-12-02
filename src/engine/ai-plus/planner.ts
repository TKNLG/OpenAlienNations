// Enhanced town planner (docs/game/enhanced-edition.md 2.6): building and training wants on the
// original's targets, anti-stall rules, site finder. Runs in the town's planner job (kind 0x32,
// every 50 ticks). Not replaced yet: every hook leaves the job to Classic.

import type { Job } from '../scheduler.ts';
import type { AiPlus } from './index.ts';
import { mixValue } from './mix.ts';

/** per-town planner state (integers only) */
export interface PlanTown {
  v: number;
}

export const newPlanTown = (): PlanTown => ({ v: 0 });
export function digestPlanTown(s: PlanTown, mix: (n: number) => void): void { mixValue(s, mix); }

/** the planner job of an Enhanced town: its delay, or undefined for the Classic routine */
export function plannerRun(_plus: AiPlus, _job: Job): number | undefined { return undefined; }
