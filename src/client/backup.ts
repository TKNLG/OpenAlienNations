// "Export all" and its import (docs/architecture/desktop-client.md 4.3): one file with every save of
// both editions plus the game's stored settings and campaign progress. It carries a player's state
// from the browser build (localStorage, IndexedDB) to the desktop window (files kept by the
// backend; its page has a new origin at every launch), and works as a backup in either build.
//
// File: <name>.anbackup, gzip-compressed JSON (like .ansave, saves.ts):
//   { "magic": "an-rebuild-backup", "v": 1, "exportedAt": <ms since 1970>, "version": "<game version>",
//     "settings": { "<key>": "<value>", ... },   every stored key of the game (the "an." keys)
//     "saves": [ <SaveGame>, ... ] }             every save of both editions, as saves.ts keeps them
// "v" goes up only for a change older builds cannot read; new optional fields keep it.
//
// Import (the load menu's "Importieren" takes this file as well as .ansave files):
// - settings: an imported value replaces the stored one, except campaign progress, which only
//   grows (the larger of both), and the options object, whose imported fields are laid over the
//   stored ones (options this build has and the file's build had not stay);
// - saves are added, never overwritten: a save already there (same id and time, or same time,
//   name, mission and edition) is skipped, so importing the same file twice adds nothing; a save
//   whose id is taken by another save gets a new id (an autosave then becomes an ordinary save).

import { saves, newSaveId, packGzip, download, readGzipJson, saveOfFile, type SaveGame, type SaveInfo } from './saves.ts';
import { store } from './storage.ts';
import { editionOf, specialSaveId } from './edition.ts';
import { SETTINGS_KEY } from './frontend/settings.ts';
import { t } from './i18n.ts';

export const BACKUP_MAGIC = 'an-rebuild-backup';
export const BACKUP_VERSION = 1;
export const BACKUP_EXT = '.anbackup';

export interface Backup {
  magic: typeof BACKUP_MAGIC;
  v: number;
  /** when it was written, ms since 1970 */
  exportedAt: number;
  /** the game version that wrote it (information only) */
  version?: string;
  settings: Record<string, string>;
  saves: SaveGame[];
}

// ---------------------------------------------------------------- which settings

/** stored keys that only make sense on one machine or in one build: neither exported nor imported.
 *  None so far (the desktop window keeps its window mode in the host, not in the settings) */
const LOCAL_KEYS: ReadonlySet<string> = new Set<string>();

/** a key of the game's own settings: everything it stores starts with "an." (the browser's
 *  localStorage may hold other keys of the same origin, which are not ours) */
export function isGameKey(key: string): boolean { return key.startsWith('an.') && !LOCAL_KEYS.has(key); }

/** a campaign-progress key (settings.ts progressKey, either edition) */
export function isProgressKey(key: string): boolean { return /^an\.(enhanced\.)?progress\./.test(key); }

// ---------------------------------------------------------------- writing

/** the backup of these settings (only the game's keys are kept) and saves */
export function buildBackup(settings: Record<string, string>, all: SaveGame[], exportedAt: number, version?: string): Backup {
  const kept: Record<string, string> = {};
  for (const k of Object.keys(settings).sort()) if (isGameKey(k) && typeof settings[k] === 'string') kept[k] = settings[k];
  return { magic: BACKUP_MAGIC, v: BACKUP_VERSION, exportedAt, ...(version ? { version } : {}), settings: kept, saves: all };
}

/** the backup's JSON text in parts, one per save, so that no single string holds every save */
export function backupParts(b: Backup): string[] {
  const { saves: all, ...head } = b;
  const parts = [JSON.stringify(head).slice(0, -1), ',"saves":['];
  all.forEach((s, i) => parts.push((i ? ',' : '') + JSON.stringify(s)));
  parts.push(']}');
  return parts;
}

/** the file name for a backup written at `d` (local time): OpenAlienNations-2026-12-10-1530.anbackup */
export function backupFileName(d: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `OpenAlienNations-${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}${BACKUP_EXT}`;
}

// ---------------------------------------------------------------- reading

const isObject = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);

/** enough of a save to list and load it */
function isSaveGame(x: unknown): x is SaveGame {
  if (!isObject(x) || !isObject(x.mission) || !isObject(x.snapshot)) return false;
  return typeof x.id === 'string' && x.id !== '' && typeof x.name === 'string' && typeof x.savedAt === 'number' && Number.isFinite(x.savedAt)
    && typeof x.mission.campaign === 'string' && typeof x.mission.index === 'number' && typeof x.player === 'number';
}

/**
 * The backup in decoded file data, or null when the data is not a backup. Throws for a backup of a
 * newer format. Settings other than the game's string values and entries that are not saves are
 * dropped.
 */
export function readBackup(data: unknown): Backup | null {
  if (!isObject(data) || data.magic !== BACKUP_MAGIC) return null;
  const v = data.v;
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 1) return null;
  if (v > BACKUP_VERSION) throw new Error(t('Die Sicherung stammt aus einer neueren Version des Spiels.'));
  const settings: Record<string, string> = {};
  if (isObject(data.settings)) for (const [k, x] of Object.entries(data.settings)) if (isGameKey(k) && typeof x === 'string') settings[k] = x;
  const all = Array.isArray(data.saves) ? data.saves.filter(isSaveGame) : [];
  const exportedAt = typeof data.exportedAt === 'number' ? data.exportedAt : 0;
  return { magic: BACKUP_MAGIC, v, exportedAt, ...(typeof data.version === 'string' ? { version: data.version } : {}), settings, saves: all };
}

// ---------------------------------------------------------------- merging

const parseObject = (s: string | null): Record<string, unknown> | null => {
  if (s === null) return null;
  try { const v = JSON.parse(s) as unknown; return isObject(v) ? v : null; } catch { return null; }
};

/**
 * The settings to write when importing `incoming` over the stored settings (`get` reads one):
 * key -> new value, only keys whose value changes. Campaign progress never goes down, the
 * options object is merged field by field, every other imported value replaces the stored one.
 */
export function mergeSettings(get: (key: string) => string | null, incoming: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(incoming)) {
    if (!isGameKey(key) || typeof value !== 'string') continue;
    const now = get(key);
    let next = value;
    if (isProgressKey(key)) {
      const n = Number(value), cur = now === null || now.trim() === '' ? NaN : Number(now);
      if (value.trim() === '' || !Number.isFinite(n) || (Number.isFinite(cur) && cur >= n)) continue;
      next = String(n);
    } else if (key === SETTINGS_KEY) {
      const inc = parseObject(value);
      if (!inc) continue;   // broken options would reset the stored ones to the defaults
      const cur = parseObject(now);
      next = JSON.stringify(cur ? { ...cur, ...inc } : inc);
    }
    if (next !== now) out[key] = next;
  }
  return out;
}

/** ids an imported save may keep: the autosave and quicksave slots, and UUIDs (newSaveId).
 *  Anything else (the desktop's ids of hand-copied files) gets a new id */
const SLOT_IDS: ReadonlySet<string> = new Set([specialSaveId('autosave', 'classic'), specialSaveId('autosave', 'enhanced'), specialSaveId('quicksave', 'classic'), specialSaveId('quicksave', 'enhanced')]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** the same save: same time and either the same id or the same name, mission and edition (the
 *  second catches a save that an earlier import stored under a new id) */
export function sameSave(a: SaveInfo, b: SaveInfo): boolean {
  return a.savedAt === b.savedAt && (a.id === b.id
    || (a.name === b.name && a.mission.campaign === b.mission.campaign && a.mission.index === b.mission.index && editionOf(a) === editionOf(b)));
}

export interface SaveImportPlan {
  /** the saves to store, with the ids to store them under */
  add: SaveGame[];
  /** saves of the backup that are already there */
  skipped: number;
}

/** which saves of a backup to add to the `existing` ones; existing saves are never replaced */
export function planSaveImport(existing: readonly SaveInfo[], incoming: readonly SaveGame[], newId: () => string): SaveImportPlan {
  const known: SaveInfo[] = [...existing];
  const ids = new Set(existing.map(i => i.id));
  const add: SaveGame[] = [];
  let skipped = 0;
  for (const s of incoming) {
    if (known.some(k => sameSave(k, s))) { skipped++; continue; }
    let id = s.id;
    if ((!UUID.test(id) && !SLOT_IDS.has(id)) || ids.has(id)) { do id = newId(); while (ids.has(id)); }
    const save: SaveGame = { ...s, id };
    add.push(save);
    known.push(save);
    ids.add(id);
  }
  return { add, skipped };
}

// ---------------------------------------------------------------- the menu's actions

/** "Alles exportieren": download every save of both editions and the game's settings as one
 *  .anbackup file; returns its name and the number of saves in it */
export async function exportAll(version: string): Promise<{ file: string; saves: number }> {
  const all: SaveGame[] = [];
  for (const info of await saves.list()) {
    const s = await saves.get(info.id);
    if (s) all.push(s);
  }
  const settings: Record<string, string> = {};
  for (const k of store.keys()) {
    if (!isGameKey(k)) continue;
    const v = store.getItem(k);
    if (v !== null) settings[k] = v;
  }
  const b = buildBackup(settings, all, Date.now(), version);
  const file = backupFileName(new Date(b.exportedAt));
  download(await packGzip(backupParts(b)), file);
  return { file, saves: all.length };
}

export type ImportResult =
  | { kind: 'save'; save: SaveGame }
  | { kind: 'backup'; added: SaveGame[]; skipped: number; settings: number };

/** the load menu's "Importieren": a .ansave file is stored as a new save, a backup's settings are
 *  taken over and its saves added (see the top of this file) */
export async function importSaveOrBackup(file: Blob): Promise<ImportResult> {
  const invalid = () => new Error(t('Keine gültige Spielstand- oder Sicherungsdatei'));
  let data: unknown;
  try { data = await readGzipJson(file); } catch { throw invalid(); }
  const save = saveOfFile(data);
  if (save) return { kind: 'save', save: await saves.importSave(save) };
  const b = readBackup(data);
  if (!b) throw invalid();
  const writes = mergeSettings(k => store.getItem(k), b.settings);
  for (const [k, v] of Object.entries(writes)) store.setItem(k, v);
  const plan = planSaveImport(await saves.list(), b.saves, newSaveId);
  for (const s of plan.add) await saves.put(s);
  return { kind: 'backup', added: plan.add, skipped: plan.skipped, settings: Object.keys(writes).length };
}
