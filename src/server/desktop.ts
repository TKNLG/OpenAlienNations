// Desktop mode: the window host (desktop/) starts the server with --desktop and talks to it over
// stdin and stdout. The rules are docs/architecture/desktop-client.md 4.5:
//
//   - events to the host: one line each, `OAN_<KIND> <json>` (READY, NEED_GAME, FATAL);
//   - answers from the host: JSON lines on stdin; the end of stdin means the host is gone;
//   - the loopback listener only answers requests that carry the per-launch cookie, which the
//     host's one-time launch URL sets, and only for Host headers naming this listener.

import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { existsSync } from 'node:fs';
import { tr } from './i18n.ts';
import { findGameRoot, findMusic, detectInstalls, loadConfig, saveConfig, migrateConfig, configPath } from './launcher.ts';

export type HostEvent = 'READY' | 'NEED_GAME' | 'FATAL';

/** one event line for the host (the only lines on stdout that start with OAN_) */
export function eventLine(kind: HostEvent, data: object): string {
  return `OAN_${kind} ${JSON.stringify(data)}\n`;
}

export function emit(kind: HostEvent, data: object): void {
  process.stdout.write(eventLine(kind, data));
}

export type HostMessage = { game?: unknown; quit?: unknown };

/** Splits stdin into JSON lines. Lines that are not JSON objects are ignored. */
export function lineSplitter(onMessage: (m: HostMessage) => void): (chunk: string) => void {
  let rest = '';
  return chunk => {
    rest += chunk;
    let nl: number;
    while ((nl = rest.indexOf('\n')) >= 0) {
      const line = rest.slice(0, nl).trim();
      rest = rest.slice(nl + 1);
      if (!line) continue;
      try {
        const m = JSON.parse(line) as unknown;
        if (m && typeof m === 'object' && !Array.isArray(m)) onMessage(m as HostMessage);
      } catch { /* not JSON: ignored */ }
    }
  };
}

/** The host's stdin: messages are queued until someone waits for them; the end of stdin (the
 *  host is gone, also after a crash) or {"quit":true} ends this process. */
export class HostInput {
  private queue: HostMessage[] = [];
  private waiting: ((m: HostMessage) => void) | null = null;

  constructor(onQuit: () => never) {
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', lineSplitter(m => {
      if (m.quit === true) onQuit();
      if (this.waiting) { const w = this.waiting; this.waiting = null; w(m); } else this.queue.push(m);
    }));
    process.stdin.on('end', () => onQuit());
    process.stdin.on('error', () => onQuit());
  }

  next(): Promise<HostMessage> {
    const m = this.queue.shift();
    return m ? Promise.resolve(m) : new Promise(resolve => { this.waiting = resolve; });
  }
}

export function newToken(): string { return randomBytes(24).toString('hex'); }

export interface Gate { port: number; token: string; }

const enc = new TextEncoder();

function sameToken(a: string, b: string): boolean {
  const x = enc.encode(a), y = enc.encode(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** the Host header names this listener (stops DNS rebinding: a foreign site's name never matches) */
export function hostAllowed(host: string | undefined, port: number): boolean {
  return host === `127.0.0.1:${port}` || host === `localhost:${port}`;
}

export function cookieName(port: number): string { return `oan_${port}`; }

/** the value of one cookie in a Cookie header, or null */
export function cookieValue(header: string | undefined, name: string): string | null {
  for (const part of (header ?? '').split(';')) {
    const eq = part.indexOf('=');
    if (eq > 0 && part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim();
  }
  return null;
}

function hasCookie(req: IncomingMessage, gate: Gate): boolean {
  const v = cookieValue(req.headers.cookie, cookieName(gate.port));
  return v !== null && sameToken(v, gate.token);
}

/**
 * The loopback listener's checks for plain HTTP requests. Returns true when the request was
 * answered here (refused, or the launch redirect); false lets it through.
 */
export function gateRequest(req: IncomingMessage, res: ServerResponse, gate: Gate): boolean {
  if (!hostAllowed(req.headers.host, gate.port)) { res.writeHead(403); res.end(); return true; }
  const url = new URL(req.url ?? '/', 'http://x');
  if (url.pathname === '/launch') {
    const t = url.searchParams.get('t') ?? '';
    if (!sameToken(t, gate.token)) { res.writeHead(403); res.end(); return true; }
    res.writeHead(302, {
      'Set-Cookie': `${cookieName(gate.port)}=${gate.token}; HttpOnly; SameSite=Strict; Path=/`,
      'Location': '/client/',
      'Cache-Control': 'no-store',
    });
    res.end();
    return true;
  }
  if (!hasCookie(req, gate)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('OpenAlienNations: please start the game from its window.\n');
    return true;
  }
  return false;
}

/** the checks for the WebSocket upgrade on /ws: Host, cookie and the page's own origin */
export function upgradeAllowed(req: IncomingMessage, gate: Gate): boolean {
  if (!hostAllowed(req.headers.host, gate.port) || !hasCookie(req, gate)) return false;
  const origin = req.headers.origin;
  return origin === `http://127.0.0.1:${gate.port}` || origin === `http://localhost:${gate.port}`;
}

/** The host's own dialog texts in the player's language (contract: OAN_READY texts). */
export function hostTexts(): Record<string, string> {
  const s = tr();
  return { title: 'OpenAlienNations', closeInGame: s.hostCloseInGame, webview2Missing: s.hostWebview2Missing,
    backendFailed: s.hostBackendFailed, openLogFolder: s.hostOpenLogFolder };
}

/** The texts for choosing the game folder (contract: OAN_NEED_GAME texts). */
export function needGameTexts(): Record<string, string> {
  const s = tr();
  return { title: 'OpenAlienNations', useFolder: s.hostUseFolder, pickFolder: s.pickTitle, invalidFolder: s.notInstall('{0}') };
}

/**
 * The game folder in desktop mode (contract 4.5): --game; the host's own folder (its parent when
 * the host sits in Bin, or an "Alien Nations" folder inside it, as findGameRoot allows); the saved
 * config; else ask the host (OAN_NEED_GAME) until it names a valid folder. A folder chosen there
 * is saved like the launcher's choice. Quitting ends the process (HostInput).
 */
/** The music for the game folder next to the host: its own, else another install's. Finding
 *  other installs reads the registry and probes every drive, about a second on Windows before
 *  the window can appear, so it runs once per game folder and config.json remembers the result
 *  (a found folder as `music`, the search itself as `musicSearched`). */
export function nearMusic(root: string, file = configPath()): string {
  const own = findMusic(root, []);
  if (own) return own;
  migrateConfig(file);
  const cfg = loadConfig(file);
  if (cfg.music && existsSync(cfg.music)) return cfg.music;
  const same = (a: string) => (process.platform === 'win32' ? a.toLowerCase() === root.toLowerCase() : a === root);
  if (cfg.musicSearched && same(cfg.musicSearched)) return '';
  const music = findMusic(root, detectInstalls());
  try { saveConfig({ ...cfg, ...(music ? { music } : {}), musicSearched: root }, file); } catch { /* searched again next time */ }
  return music;
}

export async function desktopGameFolder(given: string | null, near: string, input: HostInput): Promise<{ game: string; music: string }> {
  let invalid: string | null = null;
  if (given) {
    const root = findGameRoot(given);
    if (root) return { game: root, music: findMusic(root, []) };
    invalid = given;
  } else {
    const root = near ? findGameRoot(near) : null;
    if (root) return { game: root, music: nearMusic(root) };
    migrateConfig();
    const cfg = loadConfig();
    const saved = cfg.game ? findGameRoot(cfg.game) : null;
    if (saved) return { game: saved, music: cfg.music && existsSync(cfg.music) ? cfg.music : findMusic(saved, []) };
  }
  const detected = detectInstalls();
  for (;;) {
    emit('NEED_GAME', { detected, ...(invalid ? { invalid } : {}), texts: needGameTexts() });
    const m = await input.next();
    if (typeof m.game !== 'string') continue;
    const root = findGameRoot(m.game);
    if (!root) { invalid = m.game; continue; }
    const music = findMusic(root, detected);
    try { saveConfig(music ? { game: root, music } : { game: root }); } catch { /* the game still starts */ }
    return { game: root, music };
  }
}
