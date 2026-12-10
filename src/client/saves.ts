// Savegames in the browser: IndexedDB (large, async, binary-friendly) with export/import as
// gzip-compressed files so players can keep backups outside the browser. In the desktop window
// the backend keeps them as .ansave files instead (storage.ts, /api/saves).

import type { Edition, WorldSnapshot } from '../engine/world.ts';
import type { Mission } from '../formats/mission.ts';
import { t } from './i18n.ts';
import { usesFiles } from './storage.ts';

export interface SaveGame {
  id: string;
  name: string;
  savedAt: number;
  /** what to rebuild the static world from */
  mission: { campaign: string; index: number };
  player: number;
  snapshot: WorldSnapshot;
  /** free play: the mission record with the world-parameter overrides and the seed used */
  missionData?: Mission;
  /** the game's edition (docs/roadmap.md "Enhanced Edition"); absent (older saves) = classic.
   *  The load list shows only the saves of the edition in use */
  edition?: Edition;
}

export interface SaveInfo { id: string; name: string; savedAt: number; mission: { campaign: string; index: number }; edition?: Edition; }

const DB = 'an-rebuild', STORE = 'saves', FILE_MAGIC = 'an-rebuild-save';

/**
 * A fresh save id. `crypto.randomUUID` exists only in secure contexts (HTTPS or localhost); a
 * server reached over plain http://host:port (a NAS on the LAN) has none, so fall back to
 * `getRandomValues`, which every context has.
 */
export function newSaveId(): string {
  if (typeof crypto.randomUUID === 'function') { try { return crypto.randomUUID(); } catch { /* fall through */ } }
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map(v => v.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** an error with the underlying cause's name and message (DOMException names such as
 *  QuotaExceededError or DataCloneError say more than the message alone) */
function storageError(what: string, cause: unknown): Error {
  const detail = cause instanceof DOMException ? `${cause.name}: ${cause.message}` : cause instanceof Error ? cause.message : String(cause ?? t('unbekannter Fehler'));
  return new Error(t('{0}: {1}', what, detail), { cause });
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error(t('IndexedDB nicht verfügbar (privates Fenster oder blockierter Websitespeicher?)'))); return; }
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => { req.result.createObjectStore(STORE, { keyPath: 'id' }); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(storageError(t('IndexedDB nicht verfügbar'), req.error));
    req.onblocked = () => reject(new Error(t('IndexedDB blockiert (Spiel in einem anderen Tab geöffnet?)')));
  });
}

/**
 * One request in its own transaction. Writes resolve only when the transaction has committed: a
 * full disk (QuotaExceededError) aborts the transaction after the request itself succeeded.
 */
function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return open().then(db => new Promise<T>((resolve, reject) => {
    let result: T;
    const fail = (err: unknown) => { db.close(); reject(storageError(mode === 'readwrite' ? t('Speichern fehlgeschlagen') : t('Lesen fehlgeschlagen'), err)); };
    let tx: IDBTransaction;
    try {
      tx = db.transaction(STORE, mode);
      // put() throws synchronously for values structured clone cannot copy (DataCloneError)
      const req = fn(tx.objectStore(STORE));
      req.onsuccess = () => { result = req.result; };
    } catch (err) { fail(err); return; }
    tx.oncomplete = () => { db.close(); resolve(result); };
    // a failed request aborts the transaction (its error event is not prevented)
    tx.onabort = () => fail(tx.error);
  }));
}

/** the desktop backend's save files (docs/architecture/desktop-client.md 4.5) */
async function api<T>(method: string, id?: string, body?: unknown): Promise<T> {
  const what = method === 'GET' ? t('Lesen fehlgeschlagen') : t('Speichern fehlgeschlagen');
  let r: Response;
  try {
    r = await fetch(`/api/saves${id === undefined ? '' : `/${encodeURIComponent(id)}`}`,
      { method, cache: 'no-store', body: body === undefined ? undefined : JSON.stringify(body) });
  } catch (err) { throw storageError(what, err); }
  if (method === 'GET' && r.status === 404) return undefined as T;
  if (!r.ok) throw storageError(what, new Error(`HTTP ${r.status}`));
  return (r.status === 204 ? undefined : await r.json()) as T;
}

/** ask the browser not to evict our storage under disk pressure (best effort) */
export async function requestPersistence(): Promise<boolean> {
  if (usesFiles()) return true;
  try { return await navigator.storage?.persist?.() ?? false; } catch { return false; }
}

export const saves = {
  async list(): Promise<SaveInfo[]> {
    if (usesFiles()) return api<SaveInfo[]>('GET');
    const all = await run<SaveGame[]>('readonly', s => s.getAll() as IDBRequest<SaveGame[]>);
    return all.map(({ id, name, savedAt, mission, edition }) => ({ id, name, savedAt, mission, edition }))
      .sort((a, b) => b.savedAt - a.savedAt);
  },
  async put(save: SaveGame): Promise<void> {
    if (usesFiles()) { await api('PUT', save.id, save); return; }
    await run('readwrite', s => s.put(save));
  },
  async get(id: string): Promise<SaveGame | undefined> {
    if (usesFiles()) return api<SaveGame | undefined>('GET', id);
    return run<SaveGame | undefined>('readonly', s => s.get(id) as IDBRequest<SaveGame | undefined>);
  },
  async remove(id: string): Promise<void> {
    if (usesFiles()) { await api('DELETE', id); return; }
    await run('readwrite', s => s.delete(id));
  },

  /** download a save as a .ansave file (gzip-compressed JSON) */
  async exportFile(save: SaveGame): Promise<void> {
    download(await packGzip([JSON.stringify({ magic: FILE_MAGIC, save })]), `${save.name.replace(/[^\p{L}\p{N} _-]+/gu, '_')}.ansave`);
  },

  /** read a .ansave file and store it (its edition kept); returns the stored save */
  async importFile(file: File): Promise<SaveGame> {
    const save = saveOfFile(await readGzipJson(file));
    if (!save) throw new Error(t('Keine gültige Spielstand-Datei'));
    return this.importSave(save);
  },

  /** store a save read from a .ansave file under a new id (its edition kept); returns the stored save */
  async importSave(save: SaveGame): Promise<SaveGame> {
    const copy = { ...save, id: newSaveId() };
    await this.put(copy);
    return copy;
  },
};

// ---------------------------------------------------------------- files (export, import, backup.ts)

/** text parts gzip-compressed into one blob (the parts need not be one string: a backup's saves
 *  stay separate strings) */
export async function packGzip(parts: BlobPart[]): Promise<Blob> {
  return new Response(new Blob(parts).stream().pipeThrough(new CompressionStream('gzip'))).blob();
}

/** offer a blob as a file download (the desktop window saves it to the user's Downloads folder) */
export function download(blob: Blob, fileName: string): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

/** the JSON inside a gzip-compressed file; throws when the file is not gzip or not JSON */
export async function readGzipJson(file: Blob): Promise<unknown> {
  return JSON.parse(await new Response(file.stream().pipeThrough(new DecompressionStream('gzip'))).text()) as unknown;
}

/** the save of a decoded .ansave file ({ magic, save }), or null when the data is not one */
export function saveOfFile(data: unknown): SaveGame | null {
  const d = data as { magic?: unknown; save?: unknown } | null;
  return d && typeof d === 'object' && d.magic === FILE_MAGIC && d.save && typeof d.save === 'object' && !Array.isArray(d.save) ? d.save as SaveGame : null;
}
