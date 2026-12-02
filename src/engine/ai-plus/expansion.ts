// Enhanced expansion and research (docs/game/enhanced-edition.md 2.7, 2.8): outposts toward
// resources and space, garrisons, founding new towns, the research order. Not replaced yet:
// every hook leaves the work to Classic.

import type { Job } from '../scheduler.ts';
import type { AiPlayer } from '../ai.ts';
import type { AiPlus } from './index.ts';
import { mixValue } from './mix.ts';

/** per-nation expansion state (integers only) */
export interface ExpNation {
  v: number;
}

export const newExpNation = (): ExpNation => ({ v: 0 });
export function digestExpNation(s: ExpNation, mix: (n: number) => void): void { mixValue(s, mix); }

/** the expansion part of the nation's think; true when it handled the think */
export function expansionThink(_plus: AiPlus, _ps: AiPlayer): boolean { return false; }

/** a founding mission job (kind 0x36): its delay, or undefined for the Classic routine */
export function foundingRun(_plus: AiPlus, _job: Job): number | undefined { return undefined; }

/** a laboratory of the town became active: true when the enhanced research order chose */
export function labActive(_plus: AiPlus, _ps: AiPlayer, _town: number): boolean { return false; }

/** the town's research project completed: true when the enhanced research order chose */
export function researchDone(_plus: AiPlus, _ps: AiPlayer, _town: number): boolean { return false; }
