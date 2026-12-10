// Where settings and saves live. The browser keeps localStorage and IndexedDB (saves.ts). In the
// desktop window the page's origin changes with every launch (a new port), so the backend keeps
// them as files instead (docs/architecture/desktop-client.md 4.3, 4.5): settings are loaded once
// at start and written through, saves go to /api/saves.
//
// Callers keep their try/catch around `store` calls, as they had around localStorage.

let files: Map<string, string> | null = null;
let flushTimer: ReturnType<typeof setTimeout> | null = null;

/** true when the backend keeps settings and saves (desktop window) */
export function usesFiles(): boolean { return files !== null; }

/** Call once before anything reads settings: `desktop` is /api/info's desktop flag. */
export async function initStorage(desktop: boolean): Promise<void> {
  if (!desktop) return;
  const r = await fetch('/api/settings', { cache: 'no-store' });
  if (!r.ok) throw new Error(`settings: HTTP ${r.status}`);
  files = new Map(Object.entries(await r.json() as Record<string, string>));
  // a write still waiting when the window closes
  addEventListener('pagehide', () => flush(true));
}

function flush(closing = false): void {
  if (!files) return;
  if (flushTimer) { clearTimeout(flushTimer); flushTimer = null; }
  const body = JSON.stringify(Object.fromEntries(files));
  void fetch('/api/settings', { method: 'PUT', body, keepalive: closing && body.length < 60000 }).catch(() => {});
}

function schedule(): void {
  if (flushTimer) clearTimeout(flushTimer);
  flushTimer = setTimeout(() => flush(), 250);
}

/** localStorage's interface, backed by the backend's settings.json in the desktop window */
export const store = {
  getItem(key: string): string | null {
    return files ? files.get(key) ?? null : localStorage.getItem(key);
  },
  setItem(key: string, value: string): void {
    if (files) { files.set(key, String(value)); schedule(); } else localStorage.setItem(key, value);
  },
  removeItem(key: string): void {
    if (files) { files.delete(key); schedule(); } else localStorage.removeItem(key);
  },
  /** every stored key (in the browser: all of the origin's localStorage, not only the game's) */
  keys(): string[] {
    if (files) return [...files.keys()];
    const out: string[] = [];
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k !== null) out.push(k); }
    return out;
  },
};
