// Stored options and campaign progress (docs/ui/front-end.md 3.9 "All options", 4.1, 5).
// Kept in localStorage, or the desktop backend's settings.json (storage.ts; wrapped in try/catch: storage may be unavailable). The side-panel UI
// scale lives under its own key 'an.uiScale' (read by the side panel). The comfort options exist
// only in the Enhanced Edition (comfortOn); campaign progress is kept per edition (progressKey).

import { edition, type Edition } from '../edition.ts';
import { store } from '../storage.ts';

/** the stored options (one JSON object) */
export const SETTINGS_KEY = 'an.settings';
export const UI_SCALE_KEY = 'an.uiScale';
export const UI_SCALES = [0, 1, 1.25, 1.5, 2, 3];

export interface Settings {
  alphaShadows: boolean;
  soundOn: boolean;
  /** 0..100 */
  effects: number;
  music: number;
  speech: number;
  eax: boolean;
  menuScroll: boolean;
  /** 0 off, 1 = 10 min, 2 = 20 min, 3 = 30 min */
  autosave: number;
  /** HD art (side-panel.md "HD art"): 'all' = pack art plus every building picture rendered from
   *  its world sprite, 'partly' = pack art plus the exact shrunk world sprites, 'off' = originals.
   *  Older settings stored a boolean (true = 'all', false = 'off'). */
  hd: 'all' | 'partly' | 'off';
  /** Enhanced Edition comfort option: a nation-coloured ring on the ground under selected objects instead of
   * the original's blue tint (docs/rendering/objects.md 7.1, 7.3) */
  selectionRings: boolean;
  /** Enhanced Edition comfort option: units glide at constant speed with time-based walk frames, instead of the
   * original's step drawing (jumps of more than 3/64 cell, walk frames by distance, a short stand
   * at every cell; docs/rendering/unit-motion.md 2) */
  smoothMovement: boolean;
  /** Enhanced Edition comfort option: the world-view cursor hints at the right-click order under the mouse (attack,
   * board, harvest, order). The original's cursor only follows the selection (docs/ui/cursors.md 4) */
  cursorHints: boolean;
  /** Enhanced Edition comfort option, "Advisor: queue lines": the advisor's voice player keeps a real pending queue
   * (each queued line plays when the previous voice ends) with a client-side 60 s repeat guard,
   * instead of the original's player that gives a queued line one frame and hears a burst as its
   * first line only (docs/ui/side-panel.md 1.1.2; client/advisor-voice.ts AdvisorQueue). Only the
   * playback differs: which lines the simulation says (120 s per-line cooldowns, arming, line 28
   * never, line 80 only at the end of a collapse) is the same in both modes */
  advisorQueue: boolean;
  /** Enhanced Edition comfort option, "Glattes Gelände": terrain tiles at full 8-bit colour with bilinear/mipmap
   * filtering, instead of the original's software renderer look (4-bit texels, nearest texel,
   * 5-6-5 truncation; docs/rendering/terrain-drawing.md "Brightness"). The brightness rule
   * (tile x g / 256, fog folded into the corners) is the same in both modes */
  smoothTerrain: boolean;
  /** Enhanced Edition comfort option, "Silhouetten": the part of a unit hidden behind a building or a nature
   * object (tree, bush, stone, crop) shows over it as a see-through shape in the unit's nation
   * colour. The original draws nothing there (docs/rendering/objects.md 15) */
  silhouettes: boolean;
}

/** defaults of a new configuration (3.9; music = the GOG sample value) */
const DEFAULTS: Settings = { alphaShadows: true, soundOn: true, effects: 100, music: 67, speech: 100, eax: false, menuScroll: false, autosave: 1, hd: 'all', selectionRings: false, smoothMovement: false, cursorHints: false, advisorQueue: false, smoothTerrain: false, silhouettes: false };

/** settings stored by older builds */
export function migrate(s: Settings): Settings {
  const hd = s.hd as unknown;
  if (hd === true) s.hd = 'all';
  else if (hd === false) s.hd = 'off';
  else if (hd !== 'all' && hd !== 'partly' && hd !== 'off') s.hd = DEFAULTS.hd;
  return s;
}

export function loadSettings(): Settings {
  try {
    const raw = store.getItem(SETTINGS_KEY);
    if (raw) return migrate({ ...DEFAULTS, ...JSON.parse(raw) as Partial<Settings> });
  } catch { /* storage unavailable or broken */ }
  return { ...DEFAULTS };
}

export function saveSettings(s: Settings): void {
  try { store.setItem(SETTINGS_KEY, JSON.stringify(s)); } catch { /* storage unavailable */ }
}

/** the comfort options of the "Erweitert" menu (docs/roadmap.md "Enhanced Edition") */
export type ComfortKey = 'selectionRings' | 'smoothMovement' | 'cursorHints' | 'advisorQueue' | 'smoothTerrain' | 'silhouettes';

/**
 * A comfort option as it applies now: its stored value in the Enhanced Edition, always off in
 * Classic whatever is stored (the original has none of them). Every reader goes through here.
 */
export function comfortOn(key: ComfortKey, s: Settings = loadSettings()): boolean { return edition() === 'enhanced' && s[key] === true; }

export function getUiScale(): number {
  try { const v = Number(store.getItem(UI_SCALE_KEY) ?? 0); return UI_SCALES.includes(v) ? v : 0; } catch { return 0; }
}

export function setUiScale(v: number): void {
  try { store.setItem(UI_SCALE_KEY, String(v)); } catch { /* storage unavailable */ }
  // the side panel re-reads the scale on resize
  window.dispatchEvent(new Event('resize'));
}

// ---------------------------------------------------------------- campaign progress (5)

/** default progress: campaigns 0 (first mission only), tutorials 4 (all five open) */
const progressDefault = (campaign: string) => (campaign === 'tutorials' ? 4 : 0);

/** storage key of a campaign's progress: Classic keeps the old key (existing progress stays
 *  there), the Enhanced Edition has its own */
export function progressKey(campaign: string, e: Edition): string { return e === 'classic' ? `an.progress.${campaign}` : `an.enhanced.progress.${campaign}`; }

/** highest mission index the player may choose in this campaign of an edition */
export function getProgress(campaign: string, e: Edition): number {
  try {
    const v = store.getItem(progressKey(campaign, e));
    if (v !== null && Number.isFinite(Number(v))) return Math.max(progressDefault(campaign), Number(v));
  } catch { /* storage unavailable */ }
  return progressDefault(campaign);
}

/** winning mission i: progress = max(progress, i + 1) */
export function recordWin(campaign: string, index: number, e: Edition): void {
  const p = Math.max(getProgress(campaign, e), index + 1);
  try { store.setItem(progressKey(campaign, e), String(p)); } catch { /* storage unavailable */ }
}
