// Saves and settings as files, for the desktop window (docs/architecture/desktop-client.md 4.3 and
// 4.5). The browser build keeps IndexedDB and localStorage; in the window, the page's origin
// changes with every launch (a new port), so the backend keeps them instead:
//
//   <folder>/settings.json      the page's localStorage entries (string keys and values)
//   <folder>/saves/<id>.ansave  one save each, in the export format of src/client/saves.ts
//                               (gzip of {"magic":"an-rebuild-save","save":{...}}), so a save can
//                               be copied in and out of the folder by hand
//   <folder>/saves/index.json   a cache of each file's list entry; rebuilt from the files
//
// <folder> is the per-user folder of config.json, or `data` next to the executable when a
// `portable` file sits there.

import { readFileSync, writeFileSync, readdirSync, statSync, existsSync, mkdirSync, renameSync, unlinkSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { gzipSync, gunzipSync } from 'node:zlib';
import { configPath } from './launcher.ts';

const FILE_MAGIC = 'an-rebuild-save';
/** save ids: UUIDs, "autosave", "quicksave.enhanced" (src/client/edition.ts); no "..", no
 *  Windows device names (CON, NUL, COM1 ...), which cannot be file names there */
const ID = /^(?!.*\.\.)[A-Za-z0-9][A-Za-z0-9.-]{0,63}$/;
const DEVICE = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i;
export const SETTINGS_LIMIT = 1 << 20;
export const SAVE_LIMIT = 64 << 20;

/** the storage folder: `data` next to the executable in portable mode, else config.json's folder */
export function storageFolder(exeDir: string, env: Record<string, string | undefined> = process.env, platform = process.platform): string {
  return existsSync(join(exeDir, 'portable')) ? join(exeDir, 'data') : dirname(configPath(env, platform));
}

export function validSaveId(id: string): boolean { return ID.test(id) && !DEVICE.test(id) && !id.endsWith('.'); }

/** what the load list shows (SaveInfo in src/client/saves.ts) */
export interface SaveInfo { id: string; name: string; savedAt: number; mission: { campaign: string; index: number }; edition?: string; }

interface IndexEntry { id: string; size: number; mtimeMs: number; info: SaveInfo; }

/** short FNV-1a hash, for ids of hand-copied files whose names are not valid ids */
function fnv(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** the save id of a file: its name without .ansave when that is a valid id, else a stable hash */
export function idOfFile(file: string): string {
  const stem = file.replace(/\.ansave$/i, '');
  return validSaveId(stem) ? stem : `file-${fnv(file)}`;
}

function infoOf(id: string, save: Record<string, unknown>): SaveInfo {
  const m = save.mission as { campaign?: unknown; index?: unknown } | undefined;
  const info: SaveInfo = {
    id,
    name: typeof save.name === 'string' ? save.name : id,
    savedAt: typeof save.savedAt === 'number' ? save.savedAt : 0,
    mission: { campaign: typeof m?.campaign === 'string' ? m.campaign : '', index: typeof m?.index === 'number' ? m.index : 0 },
  };
  if (typeof save.edition === 'string') info.edition = save.edition;
  return info;
}

/** write a file so that a crash never leaves half of it: write a temporary file, then rename */
function writeAtomic(file: string, data: string | Uint8Array): void {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, data);
  renameSync(tmp, file);
}

export class Storage {
  readonly folder: string;
  private readonly savesDir: string;

  constructor(folder: string) {
    this.folder = folder;
    this.savesDir = join(folder, 'saves');
  }

  // ---- settings ----

  getSettings(): Record<string, string> {
    try {
      const v = JSON.parse(readFileSync(join(this.folder, 'settings.json'), 'utf8')) as unknown;
      if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
      const out: Record<string, string> = {};
      for (const [k, x] of Object.entries(v as Record<string, unknown>)) if (typeof x === 'string') out[k] = x;
      return out;
    } catch { return {}; }
  }

  /** replaces all settings; only string values are kept */
  putSettings(v: unknown): boolean {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
    const out: Record<string, string> = {};
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) if (typeof x === 'string') out[k] = x;
    writeAtomic(join(this.folder, 'settings.json'), JSON.stringify(out, null, 1) + '\n');
    return true;
  }

  // ---- saves ----

  private readIndex(): Record<string, IndexEntry> {
    try {
      const v = JSON.parse(readFileSync(join(this.savesDir, 'index.json'), 'utf8')) as { files?: Record<string, IndexEntry> };
      return v.files && typeof v.files === 'object' ? v.files : {};
    } catch { return {}; }
  }

  private writeIndex(files: Record<string, IndexEntry>): void {
    try { writeAtomic(join(this.savesDir, 'index.json'), JSON.stringify({ version: 1, files }) + '\n'); } catch { /* only a cache */ }
  }

  /** a save file's content: { magic, save } inside gzip, or null when it is not a save */
  private static readFile(path: string): Record<string, unknown> | null {
    try {
      const data = JSON.parse(new TextDecoder().decode(gunzipSync(readFileSync(path)))) as { magic?: unknown; save?: unknown };
      return data.magic === FILE_MAGIC && data.save && typeof data.save === 'object' ? data.save as Record<string, unknown> : null;
    } catch { return null; }
  }

  /** every save's list entry, newest first; refreshes the index for added, changed or removed files */
  list(): SaveInfo[] {
    let names: string[];
    try { names = readdirSync(this.savesDir).filter(n => /\.ansave$/i.test(n)); } catch { return []; }
    const old = this.readIndex(), next: Record<string, IndexEntry> = {};
    let changed = Object.keys(old).length !== names.length;
    for (const name of names) {
      let st: { size: number; mtimeMs: number };
      try { st = statSync(join(this.savesDir, name)); } catch { changed = true; continue; }
      const e = old[name];
      if (e && e.size === st.size && e.mtimeMs === st.mtimeMs) { next[name] = e; continue; }
      changed = true;
      const save = Storage.readFile(join(this.savesDir, name));
      if (!save) continue;
      const id = idOfFile(name);
      next[name] = { id, size: st.size, mtimeMs: st.mtimeMs, info: infoOf(id, save) };
    }
    if (changed) this.writeIndex(next);
    return Object.values(next).map(e => e.info).sort((a, b) => b.savedAt - a.savedAt);
  }

  /** the file holding a save id: <id>.ansave, else a hand-copied file whose derived id it is */
  private fileOf(id: string): string | null {
    if (!validSaveId(id)) return null;
    const direct = join(this.savesDir, `${id}.ansave`);
    if (existsSync(direct)) return direct;
    try {
      const name = readdirSync(this.savesDir).find(n => /\.ansave$/i.test(n) && idOfFile(n) === id);
      return name ? join(this.savesDir, name) : null;
    } catch { return null; }
  }

  get(id: string): Record<string, unknown> | null {
    const file = this.fileOf(id);
    const save = file ? Storage.readFile(file) : null;
    return save ? { ...save, id } : null;
  }

  put(id: string, save: unknown): boolean {
    if (!validSaveId(id) || !save || typeof save !== 'object' || Array.isArray(save)) return false;
    const target = this.fileOf(id) ?? join(this.savesDir, `${id}.ansave`);
    writeAtomic(target, gzipSync(JSON.stringify({ magic: FILE_MAGIC, save: { ...(save as object), id } })));
    return true;
  }

  remove(id: string): boolean {
    const file = this.fileOf(id);
    if (!file) return false;
    unlinkSync(file);
    return true;
  }
}
