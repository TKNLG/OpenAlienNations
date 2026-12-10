// The edition the player chose on the edition screen (docs/ui/front-end.md 3.14, docs/roadmap.md
// "Enhanced Edition"): Classic (the faithful rebuild) or the Enhanced Edition. Chosen at every
// page load; the last choice is remembered only to mark it on that screen. A world's own edition
// (World.edition) comes from this choice for a new single-player game, from the snapshot for a
// save and from the host's setup in multiplayer; the client never changes a running world's.

import type { Edition } from '../engine/world.ts';
import { t, type Lang } from './i18n.ts';
import { store } from './storage.ts';

export type { Edition } from '../engine/world.ts';

/** the names of the two editions: the one place to rename them */
export function editionName(e: Edition): string { return e === 'enhanced' ? t('Enhanced Edition') : t('Klassisch'); }

let current: Edition = 'classic';
const listeners = new Set<(e: Edition) => void>();

/** the edition in use (classic until the player chooses; dev mode: ?edition=enhanced) */
export function edition(): Edition { return current; }

export function setEdition(e: Edition): void {
  const next: Edition = e === 'enhanced' ? 'enhanced' : 'classic';
  if (next === current) return;
  current = next;
  for (const f of listeners) f(next);
}

/** called whenever the edition changes (edition art, ui-assets.ts) */
export function onEditionChange(f: (e: Edition) => void): void { listeners.add(f); }

/** the edition of a save or a session setup: absent (older saves, older peers) = classic */
export function editionOf(x: { edition?: Edition } | null | undefined): Edition { return x?.edition === 'enhanced' ? 'enhanced' : 'classic'; }

// ---------------------------------------------------------------- remembered choice

const KEY = 'an.edition';

/** the edition chosen last time, to mark it on the edition screen; null = never chosen */
export function rememberedEdition(): Edition | null {
  try {
    const v = store.getItem(KEY);
    return v === 'classic' || v === 'enhanced' ? v : null;
  } catch { return null; }
}

export function rememberEdition(e: Edition): void {
  try { store.setItem(KEY, e); } catch { /* storage unavailable */ }
}

// ---------------------------------------------------------------- saves

/** id of the autosave / quicksave slot (front-end.md 3.10: slot 000 / 001) of an edition:
 *  classic keeps the old fixed ids, the Enhanced Edition has its own slots */
export function specialSaveId(kind: 'autosave' | 'quicksave', e: Edition): string { return e === 'classic' ? kind : `${kind}.enhanced`; }

// ---------------------------------------------------------------- edition art

/**
 * Edition art (docs/ui/side-panel.md 10 "Edition art"): the optional "enhanced" map of
 * hd/manifest.json, key `<archive>|<name>|<frame>` (archive as the HD pack names it, e.g.
 * "mainmenu.gd"), value per language of the player's game data ("de", "en", "fr") or "*" for any:
 * a file under hd/enhanced/. Used only in the Enhanced Edition, whatever the HD setting.
 */
export interface EditionArtManifest { enhanced?: Record<string, Partial<Record<Lang | '*', string>>>; }

/** a plain relative path below an hd/ subfolder (no "..", no leading "/", no backslash) */
function plainFile(file: unknown): file is string {
  return typeof file === 'string' && file !== '' && !file.startsWith('/') && !file.includes('..') && !file.includes('\\');
}

/** the edition art file (relative to hd/enhanced/) for a picture, or undefined */
export function pickEditionArt(m: EditionArtManifest | null | undefined, archive: string, name: string, frame: number, lang: Lang): string | undefined {
  const entry = m?.enhanced?.[`${archive}|${name}|${frame}`];
  const file = entry?.[lang] ?? entry?.['*'];
  return plainFile(file) ? file : undefined;
}

/** an overlay: a file under hd/overlays/ and its rectangle in the picture's own (logical) pixels */
export interface Overlay { file: string; x: number; y: number; w: number; h: number; }

/**
 * Overlays (docs/ui/side-panel.md 10 "Overlays"): the optional "overlays" map of hd/manifest.json,
 * same key as the edition art, value a list of overlays drawn on top of the picture in every
 * edition and at every HD level. Entries with a bad file name or rectangle are skipped.
 */
export function pickOverlays(m: { overlays?: Record<string, unknown> } | null | undefined, archive: string, name: string, frame: number): Overlay[] {
  const list = m?.overlays?.[`${archive}|${name}|${frame}`];
  if (!Array.isArray(list)) return [];
  const out: Overlay[] = [];
  for (const v of list as Partial<Overlay>[]) {
    if (!v || !plainFile(v.file)) continue;
    const { x, y, w, h } = v;
    if (![x, y, w, h].every(n => typeof n === 'number' && Number.isFinite(n)) || w! <= 0 || h! <= 0) continue;
    out.push({ file: v.file, x: x!, y: y!, w: w!, h: h! });
  }
  return out;
}
