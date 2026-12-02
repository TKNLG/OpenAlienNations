// Enhanced town economy (docs/game/enhanced-edition.md 2.5): goods ledger, reserves, producer
// control, gatherers without range limit, storage, porters. Runs in the town's economy job
// (kind 0x33, every 50 ticks). Not replaced yet: every hook leaves the job to Classic.

import type { Job } from '../scheduler.ts';
import type { AiPlus } from './index.ts';
import { mixValue } from './mix.ts';

/** per-town economy state (integers only) */
export interface EcoTown {
  /** placeholder until the economy is implemented */
  v: number;
}

export const newEcoTown = (): EcoTown => ({ v: 0 });
export function digestEcoTown(s: EcoTown, mix: (n: number) => void): void { mixValue(s, mix); }

/** the economy job of an Enhanced town: its delay, or undefined for the Classic routine */
export function economyRun(_plus: AiPlus, _job: Job): number | undefined { return undefined; }
