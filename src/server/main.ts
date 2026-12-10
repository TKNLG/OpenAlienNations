// OpenAlienNations server: serves the browser client and the operator's own game files.
// Fully offline, no dependencies. Usage:
//
//   node dist/server.mjs --game "/path/to/Alien Nations" [--music <folder>] [--hd <folder>] [--port 8080] [--host 0.0.0.0]
//
// --music: where the soundtrack is when the game folder has none (the Gold Edition played its
// music from the CD). Any folder with Track02..Track11 files (.ogg, .mp3, .flac or .wav), e.g. the
// GOG install's Bin/music or a rip of the CD's audio tracks.
//
// The game folder is the GOG install (containing Data/ and Bin/). It is served read-only and
// never modified. Lookups are case-insensitive, because the original file names mix case and
// NAS file systems usually do not ignore case.
//
// Packaged builds (single executable, tools/sea/build-sea.mjs) carry the client and the HD pack
// inside the executable and run as a launcher (launcher.ts): without --game they use the saved
// game folder or ask for it, and they open the browser. `--setup` gives the launcher behaviour
// to plain `node dist/server.mjs` runs too. Texts in German or English (i18n.ts, --lang de|en).

import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createReadStream, readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join, resolve, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Socket } from 'node:net';
import { acceptUpgrade } from './ws.ts';
import { Lobby } from './lobby.ts';
import { embeddedAssets, type Embedded } from './embedded.ts';
import { resolveGameFolder, lanAddresses, openBrowser, hasGui, waitForEnter, configPath } from './launcher.ts';
import { emit, HostInput, newToken, gateRequest, upgradeAllowed, hostTexts, desktopGameFolder, type Gate } from './desktop.ts';
import { GameListener, passThrough, lanQuery, hostAddresses } from './direct.ts';
import { GAME_PORT, type NetHostInfo } from '../net/protocol.ts';
import { Storage, storageFolder, validSaveId, SETTINGS_LIMIT, SAVE_LIMIT } from './storage.ts';
import { dataFingerprint } from '../formats/fingerprint.ts';
import { tr, configureLang, langArg, badLangValue, intlLocale, windowsUiCulture } from './i18n.ts';

interface Options {
  game: string; music: string; hd: string; port: number; host: string;
  /** given on the command line or in the environment (not a default) */
  gameGiven: boolean; portGiven: boolean; hostGiven: boolean;
  setup: boolean; browser: 'auto' | 'yes' | 'no';
  /** started by the desktop window host (desktop.ts): loopback only, events on stdout */
  desktop: boolean;
  /** desktop mode: the host's own folder (where to look for the game first) */
  near: string;
  /** desktop mode: the game port for direct and LAN play (docs/architecture/desktop-client.md 5.4a) */
  gamePort: number;
  /** log the folders in use and every game file served, with its full path */
  verbose: boolean;
}

function parseArgs(argv: string[]): Options {
  const env = process.env;
  const opt: Options = {
    game: env.AN_GAME ?? './game',
    music: env.AN_MUSIC ?? '',
    hd: env.AN_HD ?? '',
    port: Number(env.AN_PORT ?? 8080),
    host: env.AN_HOST ?? '0.0.0.0',
    gameGiven: env.AN_GAME !== undefined, portGiven: env.AN_PORT !== undefined, hostGiven: env.AN_HOST !== undefined,
    setup: false, browser: 'auto', verbose: env.AN_VERBOSE === '1', desktop: false, near: '', gamePort: GAME_PORT,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i], v = argv[i + 1];
    if (a === '--game') { opt.game = v; opt.gameGiven = true; i++; }
    else if (a === '--music') { opt.music = v; i++; }
    else if (a === '--hd') { opt.hd = v; i++; }
    else if (a === '--port') { opt.port = Number(v); opt.portGiven = true; i++; }
    else if (a === '--host') { opt.host = v; opt.hostGiven = true; i++; }
    else if (a === '--setup' || a === '--reset') opt.setup = true;
    else if (a === '--no-browser') opt.browser = 'no';
    else if (a === '--verbose') opt.verbose = true;
    else if (a === '--open') opt.browser = 'yes';
    else if (a === '--desktop') opt.desktop = true;
    else if (a === '--near') { opt.near = v ?? ''; i++; }
    else if (a === '--game-port') { const n = Number(v); if (Number.isInteger(n) && n > 0 && n < 65536) opt.gamePort = n; else console.warn(tr().badPort); i++; }
    else if (a === '--multi') { /* the host's flag, passed through; each instance has its own port anyway */ }
    else if (a === '--lang') i++; // read before (i18n.ts langArg)
    else if (a.startsWith('--lang=')) { /* likewise */ }
    else if (a === '--version' || a === '-v') { console.log(VERSION); process.exit(0); }
    else if (a === '--help' || a === '-h' || a === '/?') { console.log(tr().usage(configPath())); process.exit(0); }
    else console.warn(tr().unknownOption(a));
  }
  if (!Number.isInteger(opt.port) || opt.port < 0 || opt.port > 65535) { console.warn(tr().badPort); opt.port = 8080; }
  if (opt.desktop) {
    // loopback only, on a free port unless one was given; never a browser of its own
    opt.host = '127.0.0.1'; opt.hostGiven = true;
    if (!opt.portGiven) opt.port = 0;
    opt.browser = 'no';
  }
  return opt;
}

/** lower-case relative path ("data/dv.gd") -> absolute path */
function indexGameFolder(root: string, skipped: string[] = []): Map<string, string> {
  const map = new Map<string, string>();
  const why = (err: unknown) => (err as { code?: string }).code ?? String(err);
  // an entry this user may not read (or a broken link) is skipped and reported, never fatal: only
  // reading is needed, so the server must not depend on running as administrator
  const walk = (dir: string, rel: string) => {
    let names: string[];
    try { names = readdirSync(dir); } catch (err) { skipped.push(`${dir} (${why(err)})`); return; }
    for (const name of names) {
      const abs = join(dir, name);
      const r = rel ? `${rel}/${name}` : name;
      let isDir: boolean;
      try { isDir = statSync(abs).isDirectory(); } catch (err) { skipped.push(`${abs} (${why(err)})`); continue; }
      if (isDir) walk(abs, r);
      else map.set(r.toLowerCase(), abs);
    }
  };
  if (existsSync(root)) walk(root, '');
  return map;
}

/** the game's executables in Bin/ (their resources hold the mouse cursors, docs/ui/cursors.md 7):
 *  the known names first (GOG AN.exe, Gold dvge.exe), then any other .exe there */
function executables(game: Map<string, string>): string[] {
  const known = ['bin/an.exe', 'bin/dvge.exe'];
  const all = [...game.keys()].filter(k => /^bin\/[^/]+\.exe$/.test(k));
  return [...known.filter(k => game.has(k)), ...all.filter(k => !known.includes(k)).sort()];
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.mp3': 'audio/mpeg',
  '.flac': 'audio/flac',
  '.webp': 'image/webp',
};

/** soundtrack files by track number: "Track02.ogg", "02 - xyz.mp3", "track2.flac" -> 2 */
function indexMusic(root: string): Map<number, string> {
  const map = new Map<number, string>();
  if (!root || !existsSync(root)) return map;
  for (const [rel, abs] of indexGameFolder(root)) {
    const m = /(?:^|\/)(?:track\s*)?(\d{1,2})[^/]*\.(ogg|mp3|flac|wav)$/.exec(rel);
    if (m && !map.has(Number(m[1]))) map.set(Number(m[1]), abs);
  }
  return map;
}

/** short FNV-1a tag of a path (part of a file's ETag) */
function pathTag(p: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < p.length; i++) { h ^= p.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16);
}

/** a static file: on disk, or bytes embedded in the single executable */
type Asset = { file: string } | { data: Uint8Array };

function sendFile(req: IncomingMessage, res: ServerResponse, asset: Asset, mime: string, cache: string): void {
  let size: number, etag: string;
  if ('file' in asset) {
    const st = statSync(asset.file);
    size = st.size;
    // the path is part of the tag: a file of another install (switched game folder) never
    // matches a copy the browser still has
    etag = `"${st.size.toString(16)}-${Math.floor(st.mtimeMs).toString(16)}-${pathTag(asset.file)}"`;
  } else {
    size = asset.data.length;
    etag = `"${size.toString(16)}-${VERSION}"`; // embedded files only change with the executable
  }
  const body = (start: number, end: number) => {
    if ('file' in asset) {
      // a file Windows will not let this user open: report it and fail this request only
      const s = createReadStream(asset.file, { start, end });
      s.on('error', err => { console.warn(tr().readFailed(asset.file, err.message)); res.destroy(); });
      s.pipe(res);
    }
    else res.end(asset.data.subarray(start, end + 1));
  };
  res.setHeader('ETag', etag);
  res.setHeader('Cache-Control', cache);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Type', mime);
  if (req.headers['if-none-match'] === etag) { res.writeHead(304); res.end(); return; }

  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
  if (range) {
    let start = range[1] === '' ? size - Number(range[2]) : Number(range[1]);
    let end = range[1] === '' || range[2] === '' ? size - 1 : Number(range[2]);
    start = Math.max(0, start); end = Math.min(size - 1, end);
    if (start > end) {
      res.writeHead(416, { 'Content-Range': `bytes */${size}` }); res.end(); return;
    }
    res.writeHead(206, { 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1 });
    if (req.method === 'HEAD') { res.end(); return; }
    body(start, end);
    return;
  }
  res.writeHead(200, { 'Content-Length': size });
  if (req.method === 'HEAD') { res.end(); return; }
  if (size === 0) { res.end(); return; }
  body(0, size - 1);
}

/** a file below a folder on disk, or null */
function diskAsset(root: string, rel: string): Asset | null {
  const file = join(root, rel);
  return existsSync(file) && statSync(file).isFile() ? { file } : null;
}

/** a file from the executable ("public/...", "hd/..."), or null */
function embeddedAsset(embedded: Embedded, key: string): Asset | null {
  const data = embedded.get(key);
  return data ? { data } : null;
}

const embedded = embeddedAssets();
const here = embedded ? dirname(process.execPath) : dirname(fileURLToPath(import.meta.url));

/** version from package.json (build.mjs copies it to dist/package.json) */
const VERSION: string = (() => {
  try {
    const text = embedded ? new TextDecoder().decode(embedded.get('package.json') ?? new Uint8Array(0))
                          : readFileSync(join(here, '..', 'package.json'), 'utf8');
    return (JSON.parse(text) as { version?: string }).version ?? 'dev';
  } catch { return 'dev'; }
})();

let desktopMode = false;

/** packaged runs: show an error and keep the window open long enough to read it; in desktop
 *  mode the window host shows it */
async function fatal(message: string, launcher: boolean): Promise<never> {
  if (desktopMode) { emit('FATAL', { message }); process.exit(1); }
  console.error(`\n${message}`);
  if (launcher) await waitForEnter();
  process.exit(1);
}

/** a request body up to `limit` bytes as text, or null when it is larger or fails */
function readBody(req: IncomingMessage, limit: number): Promise<string | null> {
  return new Promise(resolve => {
    const parts: Uint8Array[] = [];
    let size = 0, done = false;
    const finish = (v: string | null) => { if (!done) { done = true; resolve(v); } };
    req.on('data', chunk => {
      size += chunk.length;
      if (size > limit) { finish(null); req.destroy(); return; }
      parts.push(chunk);
    });
    req.on('end', () => {
      const all = new Uint8Array(size);
      let at = 0;
      for (const p of parts) { all.set(p, at); at += p.length; }
      finish(new TextDecoder().decode(all));
    });
    req.on('error', () => finish(null));
  });
}

function sendJson(res: ServerResponse, status: number, value?: unknown): void {
  if (value === undefined) { res.writeHead(status, { 'Cache-Control': 'no-store' }); res.end(); return; }
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(value));
}

/**
 * Desktop mode's storage endpoints (docs/architecture/desktop-client.md 4.5): /api/settings and
 * /api/saves[/<id>]. Returns false for any other path. Writes are refused as a whole when the
 * body is too large or not JSON.
 */
function storageRoute(req: IncomingMessage, res: ServerResponse, path: string, storage: Storage): boolean {
  const m = /^\/api\/saves(?:\/([^/]*))?$/.exec(path);
  if (path !== '/api/settings' && !m) return false;
  const method = req.method ?? 'GET';
  const fail = (err: unknown) => { console.error(err); if (!res.headersSent) sendJson(res, 500); else res.end(); };
  const withBody = (limit: number, use: (v: unknown) => boolean) => {
    readBody(req, limit).then(text => {
      if (text === null) { sendJson(res, 413); return; }
      let v: unknown;
      try { v = JSON.parse(text); } catch { sendJson(res, 400); return; }
      sendJson(res, use(v) ? 204 : 400);
    }).catch(fail);
  };
  try {
    if (path === '/api/settings') {
      if (method === 'GET') sendJson(res, 200, storage.getSettings());
      else if (method === 'PUT') withBody(SETTINGS_LIMIT, v => storage.putSettings(v));
      else sendJson(res, 405);
      return true;
    }
    const id = m![1];
    if (id === undefined) {
      if (method === 'GET') sendJson(res, 200, storage.list()); else sendJson(res, 405);
      return true;
    }
    if (!validSaveId(id)) { sendJson(res, 400); return true; }
    if (method === 'GET') { const save = storage.get(id); sendJson(res, save ? 200 : 404, save ?? undefined); }
    else if (method === 'PUT') withBody(SAVE_LIMIT, v => storage.put(id, v));
    else if (method === 'DELETE') sendJson(res, storage.remove(id) ? 204 : 404);
    else sendJson(res, 405);
  } catch (err) { fail(err); }
  return true;
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  // language first: --lang de|en|fr, AN_LANG, else the system language (detected on first use)
  configureLang({ arg: langArg(argv), env: process.env, platform: process.platform, intlLocale: intlLocale(), uiCulture: windowsUiCulture });
  const bad = badLangValue(langArg(argv), process.env);
  if (bad !== null) console.warn(tr().badLang(bad));
  const opt = parseArgs(argv);
  desktopMode = opt.desktop;
  const launcher = (embedded !== null || opt.setup) && !opt.desktop;
  if (embedded) process.title = 'OpenAlienNations';
  if (launcher || opt.desktop) console.log(`OpenAlienNations ${VERSION}\n`);

  // desktop mode: the host's answers arrive on stdin; when it goes away, so does this process
  const hostInput = opt.desktop ? new HostInput(() => process.exit(0)) : null;
  if (hostInput) {
    const chosen = await desktopGameFolder(opt.gameGiven ? opt.game : null, opt.near, hostInput);
    opt.game = chosen.game;
    if (!opt.music && chosen.music) opt.music = chosen.music;
  } else if (launcher && !opt.gameGiven) {
    const chosen = await resolveGameFolder(opt.setup);
    if (!chosen) await fatal(tr().noFolder, launcher);
    else { opt.game = chosen.game; if (!opt.music && chosen.music) opt.music = chosen.music; }
  }

  const publicDir = resolve(here, '..', 'public');
  const gameRoot = resolve(opt.game);
  const skipped: string[] = [];
  let game = indexGameFolder(gameRoot, skipped);
  if (skipped.length) console.warn(tr().unreadable(skipped.length, skipped.slice(0, 10).map(s => `    ${s}`).join('\n') + (skipped.length > 10 ? '\n    ...' : '')));
  const music = indexMusic(opt.music ? resolve(opt.music) : '');
  if (music.size) console.log(tr().soundtrack(resolve(opt.music), music.size));
  // HD UI pack (tools/hdpack): --hd, else built into the executable, else next to dist/
  const hdRoot = opt.hd || !embedded ? resolve(opt.hd || join(here, '..', '..', 'hd')) : '';
  const hdFile = (rel: string): Asset | null => hdRoot ? diskAsset(hdRoot, rel) : embeddedAsset(embedded!, `hd/${rel}`);
  const publicFile = (rel: string): Asset | null => embedded ? embeddedAsset(embedded, `public/${rel}`) : diskAsset(publicDir, rel);
  if (hdFile('manifest.json')) console.log(tr().hdPack(hdRoot || tr().builtIn));
  const hasData = () => game.has('data/dv.gd');
  // the game data fingerprints (docs/architecture/desktop-client.md 5.5), worked out on first use
  let fingerprints: { base: string | null; addon: string | null } | null = null;
  const fingerprint = () => {
    if (!fingerprints && hasData()) {
      const read = (rel: string) => {
        const file = game.get(`data/${rel.replace(/\\/g, '/').toLowerCase()}`);
        try { return file ? readFileSync(file) : null; } catch { return null; }
      };
      fingerprints = { base: dataFingerprint(read, false), addon: dataFingerprint(read, true) };
    }
    return fingerprints;
  };

  if (opt.verbose) {
    console.log(launcher && !opt.gameGiven ? tr().verboseConfig(configPath()) : tr().verboseConfigSkipped(configPath()));
    console.log(tr().verboseFolders(gameRoot, opt.music ? resolve(opt.music) : ''));
  }
  if (!hasData()) {
    console.warn(tr().noData(gameRoot));
  } else {
    console.log(tr().gameData(gameRoot, game.size));
  }

  // desktop mode: the per-launch gate (set once the port is known) and the file storage
  let gate: Gate | null = null;
  const storage = opt.desktop ? new Storage(storageFolder(here)) : null;

  const lobby = new Lobby();
  // desktop mode: other players reach the sessions hosted here through the game listener, open
  // while there are any
  const direct = opt.desktop ? new GameListener(lobby, opt.gamePort) : null;
  if (direct) {
    direct.log = line => console.log(line);
    lobby.onHosting = on => { if (on) void direct.open(); else direct.close(); };
  }

  const server = createServer((req, res) => {
    try {
      if (opt.desktop) {
        if (!gate) { res.writeHead(503); res.end(); return; }
        if (gateRequest(req, res, gate)) return;
      }
      const url = new URL(req.url ?? '/', 'http://x');
      const path = decodeURIComponent(url.pathname);
      if (storage && storageRoute(req, res, path, storage)) return;
      if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); res.end(); return; }

      if (path === '/api/info') {
        if (!hasData()) game = indexGameFolder(gameRoot);
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ gameData: hasData(), version: VERSION, data: fingerprint(), exes: executables(game), ...(opt.desktop ? { desktop: true, net: { port: opt.gamePort } } : {}) }));
        return;
      }
      // direct and LAN play (desktop mode only)
      if (direct && path === '/api/net/host') {
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ port: direct.port, addresses: direct.port === null ? [] : hostAddresses() } satisfies NetHostInfo));
        return;
      }
      if (direct && path === '/api/net/lan') {
        void lanQuery({ port: opt.gamePort }).then(hosts => {
          res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
          res.end(JSON.stringify({ hosts }));
        });
        return;
      }

      if (path.startsWith('/hd/')) {
        const rel = path.slice(4);
        if (rel.includes('..')) { res.writeHead(400); res.end(); return; }
        const asset = hdFile(rel);
        if (!asset) { res.writeHead(404); res.end('not found'); return; }
        sendFile(req, res, asset, MIME[extname(rel).toLowerCase()] ?? 'application/octet-stream', rel === 'manifest.json' ? 'no-cache' : 'public, max-age=86400');
        return;
      }
      if (path.startsWith('/game/')) {
        const key = path.slice(6).toLowerCase();
        if (key.includes('..')) { res.writeHead(400); res.end(); return; }
        let file = game.get(key);
        // music: the game folder's own Bin/music first, then the --music folder (any extension)
        const track = /^bin\/music\/track(\d+)\.ogg$/.exec(key);
        if (!file && track) file = music.get(Number(track[1]));
        if (opt.verbose) console.log(file ? tr().verboseFile(path, file) : tr().verboseMissing(path));
        if (!file) { res.writeHead(404); res.end('not found'); return; }
        // no-cache: the browser asks every time (a cheap 304 when unchanged), so after switching
        // to another install it never plays the old one's files from its cache
        sendFile(req, res, { file }, MIME[extname(file).toLowerCase()] ?? 'application/octet-stream', 'no-cache');
        return;
      }

      // client files
      if (path === '/' || path === '/client') {
        res.writeHead(302, { Location: `/client/${url.search}` }); res.end(); return;
      }
      const rel = path.endsWith('/') ? `${path.slice(1)}index.html` : path.slice(1);
      if (rel.includes('..')) { res.writeHead(400); res.end(); return; }
      const asset = publicFile(rel);
      if (!asset) { res.writeHead(404); res.end('not found'); return; }
      sendFile(req, res, asset, MIME[extname(rel)] ?? 'application/octet-stream', 'no-cache');
    } catch (err) {
      console.error(err);
      if (!res.headersSent) res.writeHead(500);
      res.end();
    }
  });

  server.on('upgrade', (req: IncomingMessage, socket: Socket) => {
    const url = new URL(req.url ?? '/', 'http://x');
    if (url.pathname !== '/ws') { socket.end('HTTP/1.1 404 Not Found\r\n\r\n'); return; }
    if (opt.desktop && (!gate || !upgradeAllowed(req, gate))) { socket.end('HTTP/1.1 403 Forbidden\r\n\r\n'); return; }
    const ws = acceptUpgrade(req, socket);
    if (!ws) return;
    // desktop mode: `to` joins another host through this backend
    const to = direct ? url.searchParams.get('to') : null;
    if (to !== null) passThrough(ws, to, { defPort: opt.gamePort });
    else lobby.connect(ws, req.socket.remoteAddress ?? '');
  });

  // a busy default port moves on to the next one; an explicit --port / AN_PORT must be that port
  let port = opt.port;
  for (let attempt = 0; ; attempt++) {
    const err = await new Promise<(Error & { code?: string }) | null>(done => {
      const onError = (e: Error & { code?: string }) => done(e);
      server.once('error', onError);
      server.listen(port, opt.host, () => { server.off('error', onError); done(null); });
    });
    if (!err) break;
    if (err.code === 'EADDRINUSE' && !opt.portGiven && attempt < 20 && port > 0) {
      console.log(tr().portNext(port));
      port++;
      continue;
    }
    await fatal(err.code === 'EADDRINUSE' ? tr().portBusy(port) : tr().listenFailed(`${opt.host}:${port}`, err.message), launcher);
  }
  port = server.address()?.port ?? port;

  if (opt.desktop) {
    // the host opens the launch URL; the token in it is never printed anywhere else
    gate = { port, token: newToken() };
    console.log(`desktop mode: 127.0.0.1:${port}, saves and settings in ${storage!.folder}`);
    emit('READY', { url: `http://127.0.0.1:${port}/launch?t=${gate.token}`, version: VERSION, texts: hostTexts() });
    return;
  }

  const local = `http://localhost:${port}/`;
  const anyHost = opt.host === '0.0.0.0' || opt.host === '::';
  const loopback = /^(127\.|localhost$|::1$)/.test(opt.host);
  const s = tr();
  const lines = [''];
  if (anyHost || loopback) lines.push(`  ${s.playHere}  ${local}`);
  else lines.push(`  ${s.listeningOn}  http://${opt.host.includes(':') ? `[${opt.host}]` : opt.host}:${port}/`);
  if (anyHost) {
    const lan = lanAddresses();
    if (lan.length) {
      lines.push('', `  ${s.friends}`);
      for (const a of lan) lines.push(`      http://${a}:${port}/`);
      lines.push(`  ${s.internet(port)}`);
    }
  } else if (loopback) {
    lines.push(`  ${s.onlyHere}`);
  }
  lines.push('', `  ${launcher ? s.keepOpen : s.ctrlC}`, '');
  console.log(s.listening(VERSION, `${opt.host}:${port}`));
  console.log(lines.join('\n'));

  // open the browser for packaged runs, unless told not to, the host was chosen (a server setup)
  // or there is no desktop (no DISPLAY / WAYLAND_DISPLAY on Linux, e.g. Docker or ssh)
  if (opt.browser === 'yes' || (opt.browser === 'auto' && launcher && !opt.hostGiven && hasGui())) {
    openBrowser(anyHost || loopback ? local : `http://${opt.host}:${port}/`);
  }
}

main().catch(async err => {
  console.error(err);
  if (desktopMode) { emit('FATAL', { message: err instanceof Error ? err.message : String(err) }); process.exit(1); }
  if (embedded) await waitForEnter();
  process.exit(1);
});
