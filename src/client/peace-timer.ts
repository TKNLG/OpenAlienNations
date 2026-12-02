// The Enhanced Edition's peace-time countdown in the world view (docs/game/enhanced-edition.md R1,
// our addition; docs/ui/side-panel.md 1.2): its text and placement. Pure (no DOM), so node tests
// can check it; overlay.ts draws it.

import { TICKS_PER_MINUTE } from '../engine/world.ts';
import { t } from './i18n.ts';

/** the countdown's font: the menus' button and label font (front-end.md 1.3) */
export const PEACE_FONT = 'dv14pt';
/** top edge of the countdown's text in the world view (logical pixels) */
export const PEACE_TOP = 6;
/** the message list's first line (side-panel.md 1: y = 12) moves below the countdown while it
 *  shows: its top = PEACE_TOP + font height + this gap */
export const PEACE_LINES_GAP = 10;

/** game ticks of peace time left (0 when there is none or it is over; a Classic world has none) */
export const peaceLeft = (w: { tick: number; peaceEnd: number }): number => Math.max(0, w.peaceEnd - w.tick);

/** "m:ss" of a tick count in game time (600 ticks a minute at normal speed), whole seconds
 *  rounded up, so the clock shows 0:01 in the last second and goes when the peace time ends */
export function peaceClock(ticks: number): string {
  const s = Math.ceil(Math.max(0, ticks) / (TICKS_PER_MINUTE / 60));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** the countdown line, e.g. "Friedenszeit 4:25"; '' while no peace time lasts */
export function peaceTimerText(w: { tick: number; peaceEnd: number }): string {
  const left = peaceLeft(w);
  return left > 0 ? t('Friedenszeit {0}', peaceClock(left)) : '';
}
