// Enhanced military (docs/game/enhanced-edition.md 2.9): defence floor, field army with staging,
// retreat, loss-budgeted raids. Runs in the town military jobs (kind 0x34), the army job (0x35)
// and the nation's think. Not replaced yet: every hook leaves the work to Classic.

import type { Job } from '../scheduler.ts';
import type { AiPlayer } from '../ai.ts';
import type { AiPlus } from './index.ts';
import { mixValue } from './mix.ts';

/** per-nation military state (integers only) */
export interface MilNation {
  v: number;
}
/** per-town military state (integers only) */
export interface MilTown {
  v: number;
}

export const newMilNation = (): MilNation => ({ v: 0 });
export const newMilTown = (): MilTown => ({ v: 0 });
export function digestMilNation(s: MilNation, mix: (n: number) => void): void { mixValue(s, mix); }
export function digestMilTown(s: MilTown, mix: (n: number) => void): void { mixValue(s, mix); }

/** the military part of the nation's think; true when it handled the think */
export function militaryThink(_plus: AiPlus, _ps: AiPlayer): boolean { return false; }

/** a town's military job: its delay, or undefined for the Classic routine */
export function militaryRun(_plus: AiPlus, _job: Job): number | undefined { return undefined; }

/** the nation's army job: its delay, or undefined for the Classic routine */
export function armyRun(_plus: AiPlus, _job: Job): number | undefined { return undefined; }
