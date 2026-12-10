// Direct and LAN play of the desktop build (docs/architecture/desktop-client.md 5.4, 5.4a):
// - the game listener, which lets other players into the sessions hosted on this PC (open only
//   while there are any; it speaks only the lobby protocol, and its connections are *remote*);
// - the pass-through, which connects this player's page to another host's game listener and
//   passes the lobby protocol through unchanged, so the page stays on its own backend;
// - LAN discovery: a joiner's query by UDP broadcast, answered by every host on the network.

import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { Socket } from 'node:net';
import { createSocket, type UdpSocket } from 'node:dgram';
import { networkInterfaces } from 'node:os';
import { randomBytes } from 'node:crypto';
import { acceptUpgrade, MAX_MESSAGE } from './ws.ts';
import type { Lobby, LobbyConnection } from './lobby.ts';
import { GAME_PORT, type LanHost, type RoomInfo, type ServerMsg } from '../net/protocol.ts';
import { BUILD_VERSION, PROTOCOL_VERSION } from '../net/version.ts';

/** how long joining waits for the other host before giving up (a firewall that drops the
 *  packets would otherwise keep the page waiting for the system's 20 s or more) */
export const DIAL_TIMEOUT_MS = 5000;
/** a taken game port moves on by up to this many ports (a second instance on the same PC) */
const PORT_TRIES = 20;
/** connections the game listener holds at once (3 players and a few lists; the lobby limits the
 *  connections per address as well) */
const MAX_CONNECTIONS = 64;
/** a LAN answer stays below this size, so that it fits one datagram on every network */
const LAN_ANSWER_MAX = 1200;
/** LAN answers per second at most (queries are tiny: answering a flood would multiply it) */
const LAN_ANSWERS_PER_SECOND = 20;
const LAN_QUERY = JSON.stringify({ oan: 'lan?', proto: 1 });
/** this backend in LAN answers: one host answers once per address the query reached it under */
const LAN_ID = Array.from(randomBytes(6), b => b.toString(16).padStart(2, '0')).join('');

// ---------------------------------------------------------------- addresses

/** where to dial: `host`, `host:port`, `[v6]`, `[v6]:port` or a bare IPv6 address; no scheme, no
 *  path, no zone. null when `to` is none of these */
export function parseTarget(to: string, defPort = GAME_PORT): { host: string; port: number } | null {
  const s = to.trim();
  if (!s || s.length > 255) return null;
  let host: string, port = defPort;
  const v6 = /^\[([0-9A-Fa-f:.]+)\](?::(\d{1,5}))?$/.exec(s);
  const named = /^([A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?)(?::(\d{1,5}))?$/.exec(s);
  if (v6) { host = v6[1]; if (v6[2]) port = Number(v6[2]); }
  else if (named) { host = named[1]; if (named[2]) port = Number(named[2]); }
  else if (/^[0-9A-Fa-f:.]+$/.test(s) && s.split(':').length > 2) host = s;
  else return null;
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  // the URL parser knows every valid form of IPv4, IPv6 and host names
  try { new URL(targetUrl({ host, port })); } catch { return null; }
  return { host, port };
}

/** the WebSocket URL of a host's game listener */
export function targetUrl(t: { host: string; port: number }): string {
  return `ws://${t.host.includes(':') ? `[${t.host}]` : t.host}:${t.port}/ws`;
}

/** an IPv4 address in an IPv6 socket's notation ("::ffff:192.168.1.5") as plain IPv4 */
export function plainAddress(a: string): string { return a.startsWith('::ffff:') && a.includes('.') ? a.slice(7) : a; }

/** private, loopback, link-local and carrier-grade NAT IPv4 addresses (the last are used by some
 *  VPNs, 5.3a): the only sources a LAN query may come from */
export function isLocalIPv4(a: string): boolean {
  const p = a.split('.').map(Number);
  if (p.length !== 4 || p.some(n => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  return p[0] === 10 || p[0] === 127 || (p[0] === 172 && p[1] >= 16 && p[1] <= 31) || (p[0] === 192 && p[1] === 168)
    || (p[0] === 169 && p[1] === 254) || (p[0] === 100 && p[1] >= 64 && p[1] <= 127);
}

const isV4 = (f: string | number) => f === 'IPv4' || f === 4;

/** the addresses others can reach this PC under: IPv4 first, then global IPv6; no loopback, no
 *  link-local */
export function hostAddresses(): string[] {
  const v4: string[] = [], v6: string[] = [];
  for (const list of Object.values(networkInterfaces())) {
    for (const a of list ?? []) {
      if (a.internal) continue;
      if (isV4(a.family)) { if (!a.address.startsWith('169.254.')) v4.push(a.address); }
      else if (!/^fe[89ab]/i.test(a.address)) v6.push(a.address);
    }
  }
  return [...new Set([...v4, ...v6])];
}

/** each IPv4 interface's broadcast address (a broadcast to 255.255.255.255 leaves through one
 *  interface only on Windows) */
export function broadcastAddresses(): string[] {
  const out: string[] = [];
  for (const list of Object.values(networkInterfaces())) {
    for (const a of list ?? []) {
      if (a.internal || !isV4(a.family) || !a.netmask) continue;
      const ip = a.address.split('.').map(Number), mask = a.netmask.split('.').map(Number);
      if (ip.length !== 4 || mask.length !== 4) continue;
      out.push(ip.map((b, i) => (b | (~mask[i] & 255)) & 255).join('.'));
    }
  }
  return [...new Set(out)];
}

// ---------------------------------------------------------------- joining: the pass-through

/**
 * Connects the page's socket to the host at `to` and passes every message through unchanged, in
 * both directions. What the page sends before the host answers waits (its `hello` comes at once).
 * A host that cannot be reached gives the page an `error` of code 'connect'; when either side
 * closes, so does the other.
 */
export function passThrough(page: LobbyConnection, to: string, opt: { timeoutMs?: number; defPort?: number } = {}): void {
  const fail = (message: string) => {
    page.send(JSON.stringify({ t: 'error', code: 'connect', message } satisfies ServerMsg));
    page.close(1000);
  };
  const target = parseTarget(to, opt.defPort);
  if (!target) { fail('Ungültige Adresse'); return; }
  let remote: WebSocket;
  try { remote = new WebSocket(targetUrl(target)); } catch { fail('Der Gastgeber ist nicht erreichbar'); return; }
  const waiting: string[] = [];
  let open = false, done = false;
  const timer = setTimeout(() => {
    if (open || done) return;
    done = true;
    try { remote.close(); } catch { /* already failing */ }
    fail('Der Gastgeber ist nicht erreichbar');
  }, opt.timeoutMs ?? DIAL_TIMEOUT_MS);
  page.onMessage = text => {
    if (open) remote.send(text);
    else if (waiting.length < 32) waiting.push(text);
    else page.close(1008);
  };
  page.onClose = () => {
    done = true;
    clearTimeout(timer);
    try { remote.close(); } catch { /* already closed */ }
  };
  remote.onopen = () => {
    if (done) { remote.close(); return; }
    open = true;
    clearTimeout(timer);
    for (const m of waiting) remote.send(m);
    waiting.length = 0;
  };
  remote.onmessage = ev => {
    // the lobby protocol is text only, and its messages are small
    if (typeof ev.data !== 'string' || ev.data.length > MAX_MESSAGE) { remote.close(); return; }
    page.send(ev.data);
  };
  // Node 22's WebSocket reports a refused connection with an error and no close event
  const lost = () => {
    clearTimeout(timer);
    if (done) return;
    done = true;
    if (open) page.close(1000);
    else fail('Der Gastgeber ist nicht erreichbar');
  };
  remote.onerror = lost;
  remote.onclose = lost;
}

// ---------------------------------------------------------------- hosting: the game listener

/** listens on `port` (or up to PORT_TRIES ports above it when taken) on every address, IPv6 and
 *  IPv4 where the system has both; resolves to the port in use */
async function listenAny(server: Server, port: number): Promise<number> {
  const tryListen = (p: number, host: string) => new Promise<(Error & { code?: string }) | null>(done => {
    const onError = (e: Error & { code?: string }) => done(e);
    server.once('error', onError);
    server.listen(p, host, () => { server.off('error', onError); done(null); });
  });
  for (let p = port; p <= Math.min(65535, port + PORT_TRIES); p++) {
    let err = await tryListen(p, '::');
    // a system without IPv6
    if (err && (err.code === 'EAFNOSUPPORT' || err.code === 'EADDRNOTAVAIL')) err = await tryListen(p, '0.0.0.0');
    if (!err) return server.address()?.port ?? p;
    if (err.code !== 'EADDRINUSE') throw err;
  }
  throw new Error(`ports ${port}..${port + PORT_TRIES} are in use`);
}

/** The game listener and the LAN answers of a host (both open only while it hosts a session). */
export class GameListener {
  private lobby: Lobby;
  private wanted: number;
  private server: Server | null = null;
  private udp: UdpSocket | null = null;
  private opening: Promise<void> | null = null;
  private answers = 0;
  private second = 0;
  /** the port in use, null while closed */
  port: number | null = null;
  /** where it reports opening and closing (the backend's log) */
  log: (line: string) => void = () => {};

  constructor(lobby: Lobby, port = GAME_PORT) { this.lobby = lobby; this.wanted = port; }

  /** opens the listener and the LAN answers; failures are logged, never thrown */
  open(): Promise<void> {
    if (this.server || this.opening) return this.opening ?? Promise.resolve();
    this.opening = this.start().finally(() => { this.opening = null; });
    return this.opening;
  }

  private async start(): Promise<void> {
    const server = createServer((_req, res) => { res.writeHead(404); res.end(); });
    server.maxConnections = MAX_CONNECTIONS;
    server.headersTimeout = 10_000;
    server.requestTimeout = 10_000;
    server.on('upgrade', (req: IncomingMessage, socket: Socket) => {
      let path = '';
      try { path = new URL(req.url ?? '/', 'http://x').pathname; } catch { /* answered below */ }
      if (path !== '/ws') { socket.end('HTTP/1.1 404 Not Found\r\n\r\n'); return; }
      // browsers always send an Origin, the joining backend never does: no web page may join
      if (req.headers.origin !== undefined) { socket.end('HTTP/1.1 403 Forbidden\r\n\r\n'); return; }
      const ws = acceptUpgrade(req, socket);
      if (ws) this.lobby.connect(ws, plainAddress(req.socket.remoteAddress ?? ''), 'remote');
    });
    try {
      this.port = await listenAny(server, this.wanted);
      this.server = server;
      this.log(`game listener open on port ${this.port}`);
    } catch (err) {
      this.log(`game listener could not open: ${err instanceof Error ? err.message : String(err)}`);
      return;
    }
    this.openLan();
  }

  private openLan(): void {
    const udp = createSocket({ type: 'udp4', reuseAddr: true });
    udp.on('error', err => { this.log(`LAN answers off: ${err.message}`); udp.close(); if (this.udp === udp) this.udp = null; });
    udp.on('message', (msg, from) => this.answer(udp, msg, from));
    udp.bind(this.wanted);
    this.udp = udp;
  }

  private answer(udp: UdpSocket, msg: Uint8Array, from: { address: string; port: number }): void {
    if (msg.length > 256 || !isLocalIPv4(from.address) || this.port === null) return;
    const now = Math.floor(Date.now() / 1000);
    if (now !== this.second) { this.second = now; this.answers = 0; }
    if (++this.answers > LAN_ANSWERS_PER_SECOND) return;
    let q: { oan?: unknown };
    try { q = JSON.parse(new TextDecoder().decode(msg)) as { oan?: unknown }; } catch { return; }
    if (!q || q.oan !== 'lan?') return;
    udp.send(new TextEncoder().encode(lanAnswer(this.port, this.lobby.openSessions())), from.port, from.address);
  }

  /** stops taking new players (those connected stay) and the LAN answers */
  close(): void {
    if (this.udp) { try { this.udp.close(); } catch { /* closed */ } this.udp = null; }
    if (!this.server) return;
    this.server.close();
    this.server = null;
    this.log(`game listener closed (port ${this.port})`);
    this.port = null;
  }
}

/** the LAN answer of a host whose game listener has `port`: as many sessions as fit */
export function lanAnswer(port: number, rooms: RoomInfo[]): string {
  const head = { oan: 'lan', id: LAN_ID, proto: PROTOCOL_VERSION, version: BUILD_VERSION, port };
  const kept = [...rooms];
  for (;;) {
    const text = JSON.stringify({ ...head, rooms: kept });
    if (new TextEncoder().encode(text).length <= LAN_ANSWER_MAX || kept.length === 0) return text;
    kept.pop();
  }
}

// ---------------------------------------------------------------- joining: the LAN list

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);

/** enough of a session to list and join it */
function isRoom(x: unknown): x is RoomInfo {
  return isObj(x) && typeof x.id === 'string' && typeof x.name === 'string' && typeof x.host === 'string'
    && Array.isArray(x.players) && typeof x.maxPlayers === 'number' && typeof x.started === 'boolean'
    && typeof x.locked === 'boolean' && Array.isArray(x.computer) && isObj(x.setup);
}

/** a host of a LAN answer from `address` and the id of the backend that sent it, or null when the
 *  datagram is not one */
export function readLanAnswer(msg: Uint8Array, address: string): (LanHost & { id: string }) | null {
  if (msg.length > 2048) return null;
  let a: unknown;
  try { a = JSON.parse(new TextDecoder().decode(msg)); } catch { return null; }
  if (!isObj(a) || a.oan !== 'lan' || typeof a.version !== 'string' || typeof a.proto !== 'number') return null;
  const port = a.port;
  if (typeof port !== 'number' || !Number.isInteger(port) || port < 1 || port > 65535) return null;
  const rooms = Array.isArray(a.rooms) ? a.rooms.filter(isRoom).slice(0, 16) : [];
  const id = typeof a.id === 'string' ? a.id.slice(0, 32) : `${address}:${port}`;
  return { id, address, port, version: a.version.slice(0, 32), proto: a.proto, rooms };
}

/** Asks the network for hosts for `ms` and returns those that answered. `port`: where hosts
 *  listen for queries; `targets`: where to send the query (default: every broadcast address and
 *  this PC) */
export function lanQuery(opt: { port?: number; ms?: number; targets?: string[] } = {}): Promise<LanHost[]> {
  const port = opt.port ?? GAME_PORT;
  const targets = opt.targets ?? ['255.255.255.255', ...broadcastAddresses(), '127.0.0.1'];
  return new Promise(resolve => {
    const found = new Map<string, LanHost>();   // by id: one entry per backend
    const udp = createSocket({ type: 'udp4' });
    const finish = () => {
      try { udp.close(); } catch { /* closed */ }
      resolve([...found.values()].sort((a, b) => (a.address + a.port).localeCompare(b.address + b.port)));
    };
    udp.on('error', () => finish());
    udp.on('message', (msg, from) => {
      const a = readLanAnswer(msg, from.address);
      if (!a) return;
      const { id, ...h } = a;
      // the same host under several addresses: this PC's loopback is always reachable, else the
      // address that answered first
      if (!found.has(id) || h.address === '127.0.0.1') found.set(id, h);
    });
    udp.bind(0, () => {
      try { udp.setBroadcast(true); } catch { /* only the unicast targets work */ }
      const q = new TextEncoder().encode(LAN_QUERY);
      for (const t of targets) { try { udp.send(q, port, t, () => { /* unreachable networks are fine */ }); } catch { /* likewise */ } }
      setTimeout(finish, opt.ms ?? 700);
    });
  });
}
