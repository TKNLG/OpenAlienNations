// Enhanced diplomacy (docs/game/enhanced-edition.md 2.10): opinions of the other nations, offers
// with hysteresis through the diplomat. Runs in the nation's think. Not replaced yet: the Classic
// diplomacy evaluation runs.

import type { AiPlayer } from '../ai.ts';
import type { AiPlus } from './index.ts';
import { mixValue } from './mix.ts';

/** per-nation diplomacy state (integers only) */
export interface DipNation {
  v: number;
}

export const newDipNation = (): DipNation => ({ v: 0 });
export function digestDipNation(s: DipNation, mix: (n: number) => void): void { mixValue(s, mix); }

/** the diplomacy part of the nation's think; true when it handled it */
export function diplomacyThink(_plus: AiPlus, _ps: AiPlayer): boolean { return false; }
