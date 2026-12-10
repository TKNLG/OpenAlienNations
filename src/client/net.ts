// WebSocket connection to the OpenAlienNations server (lobby + lockstep relay). In the desktop
// build the page can also join another player's host through its own backend: `/ws?to=<target>`
// (docs/architecture/desktop-client.md 5.4a).

import type { ClientMsg, DataPrints, LanHost, RoomInfo, ServerMsg } from '../net/protocol.ts';
import type { Edition } from '../engine/world.ts';
import { BUILD_VERSION, PROTOCOL_VERSION, compatible } from '../net/version.ts';
import { t } from './i18n.ts';
import { editionOf } from './edition.ts';

/** why a game cannot be joined when the server's build differs (`server`: its version; older
 *  servers do not send one) */
export function versionText(server: string | undefined): string {
  return server
    ? t('Der Server hat Version {0}, dieses Spiel Version {1}. Alle Spieler brauchen dieselbe Version.', server, BUILD_VERSION)
    : t('Der Server hat eine ältere Version, dieses Spiel Version {0}. Alle Spieler brauchen dieselbe Version.', BUILD_VERSION);
}

/** the `connect` errors NetClient reports itself when a connection that could be used closes:
 *  to another player's host (desktop build) or to the page's own server (German t() keys) */
export const LOST_HOST = 'Die Verbindung zum Gastgeber wurde getrennt';
export const LOST_SERVER = 'Die Verbindung zum Server wurde getrennt';

/** a host's address and port as a `?to=` target: IPv6 addresses in brackets */
export function hostTarget(address: string, port: number): string {
  return address.includes(':') ? `[${address}]:${port}` : `${address}:${port}`;
}

/**
 * The address the player typed as a `?to=` target (`host`, `host:port`, `[v6]`, `[v6]:port`), or
 * null when it cannot be one; a bare IPv6 address gets its brackets. The same forms the backend
 * accepts (server/direct.ts parseTarget), which checks again.
 */
export function normalizeTarget(text: string): string | null {
  const s = text.trim();
  if (!s || s.length > 255) return null;
  const portOk = (p: string | undefined) => p === undefined || (Number(p) >= 1 && Number(p) <= 65535);
  const v6 = /^\[([0-9A-Fa-f:.]+)\](?::(\d{1,5}))?$/.exec(s);
  if (v6) return v6[1].includes(':') && portOk(v6[2]) ? s : null;
  const named = /^([A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?)(?::(\d{1,5}))?$/.exec(s);
  if (named) return portOk(named[2]) ? s : null;
  return /^[0-9A-Fa-f:.]+$/.test(s) && s.split(':').length > 2 ? `[${s}]` : null;
}

/** why a listed session cannot be joined: a host of another build, game data that differs from
 *  the host's, or no add-on data for an add-on session; null = it can be joined */
export type Blocked = 'version' | 'data' | 'addon' | null;

/**
 * Compares a session's data fingerprint with the page's own for the session's mode (the add-on
 * one for add-on island free play, else the base one), as the host's lobby does on `join`: a
 * session without a fingerprint (absent or null) and a page that knows none of its own match.
 */
export function dataBlock(room: RoomInfo, mine: DataPrints | null | undefined): Blocked {
  if (!mine || typeof room.data !== 'string') return null;
  const own = room.setup.addon ? mine.addon : mine.base;
  if (own === room.data) return null;
  return room.setup.addon && !own ? 'addon' : 'data';
}

/** a session of the LAN list with its host */
export interface LanSession { host: LanHost; room: RoomInfo; blocked: Blocked }

/**
 * The LAN list (front-end.md 3.13.3): open sessions of the edition in use, those the player can
 * join first (in the hosts' order), then the others.
 */
export function lanSessions(hosts: readonly LanHost[], ed: Edition, mine: DataPrints | null | undefined): LanSession[] {
  const all: LanSession[] = [];
  for (const host of hosts) {
    for (const room of host.rooms ?? []) {
      if (room.started || editionOf(room.setup) !== ed) continue;
      const blocked: Blocked = host.version !== BUILD_VERSION || host.proto !== PROTOCOL_VERSION ? 'version' : dataBlock(room, mine);
      all.push({ host, room, blocked });
    }
  }
  return [...all.filter(s => !s.blocked), ...all.filter(s => s.blocked)];
}

export class NetClient {
  private ws: WebSocket | null = null;
  /** the socket's `?to=` target; '' = the page's own server */
  private target = '';
  /** the connect() still waiting for its socket */
  private opening: Promise<boolean> | null = null;
  private listeners = new Set<(m: ServerMsg) => void>();
  /** the page's data fingerprints (`/api/info` field `data`), sent with every `hello` */
  private data: DataPrints | null;
  id = '';

  constructor(data: DataPrints | null = null) { this.data = data; }

  /** the connection goes to another player's host (`?to=`), not to the page's own server */
  get remote(): boolean { return this.target !== ''; }

  /**
   * Opens the connection: to the page's own server, or with `to` to another player's host through
   * the page's own backend (desktop build). A socket to another target is closed first.
   * Resolves true once the lobby can be used: for the own server when the socket opens, for a host
   * when its `welcome` arrives (the backend's dial can take a few seconds). Resolves false when
   * the attempt ended with an `error` message the listeners got (the host is unreachable or of
   * another build) or was replaced by another connect(); rejects when the socket itself fails.
   */
  connect(name: string, to = ''): Promise<boolean> {
    if (this.ws && this.ws.readyState <= 1 && this.target === to) return this.opening ?? Promise.resolve(true);
    this.close();
    this.target = to;
    const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws${to ? `?to=${encodeURIComponent(to)}` : ''}`;
    const opening = new Promise<boolean>((resolve, reject) => {
      const ws = new WebSocket(url);
      this.ws = ws;
      let settled = false;
      const settle = (ok: boolean | Error) => {
        if (settled) return;
        settled = true;
        if (this.opening === opening) this.opening = null;
        if (ok instanceof Error) reject(ok); else resolve(ok);
      };
      ws.onopen = () => {
        if (this.ws !== ws) return;
        if (!to) { this.hello(name); settle(true); }
      };
      ws.onerror = () => { if (this.ws === ws) settle(new Error(t('Keine Verbindung zum Server'))); };
      ws.onclose = () => {
        if (this.ws !== ws) { settle(false); return; }
        this.ws = null;
        // a host or server that went away (its game closed, its PC or the network gone) after
        // the lobby could be used: the listeners learn it like a failed dial
        if (settled) {
          const m: ServerMsg = { t: 'error', code: 'connect', message: to ? LOST_HOST : LOST_SERVER };
          for (const l of this.listeners) l(m);
        }
        settle(new Error(t('Keine Verbindung zum Server')));
      };
      ws.onmessage = ev => {
        if (this.ws !== ws) return;
        let m = JSON.parse(String(ev.data)) as ServerMsg;
        if (m.t === 'welcome') {
          this.id = m.id;
          // a server of another build (older ones send no version): the same answer as when the
          // server refuses this page
          // (detached first: this is no lost connection)
          if (!compatible(m)) { m = { t: 'error', code: 'version', version: m.version, message: '' }; this.ws = null; ws.close(); settle(false); }
          else if (to) { this.hello(name); settle(true); }
        }
        const failed = m.t === 'error' && !settled; // a host: the dial failed ('connect')
        if (failed) settle(false);
        // a server that refuses this build closes the connection next: no lost connection
        const refused = m.t === 'error' && m.code === 'version';
        for (const l of this.listeners) l(m);
        if ((failed || refused) && this.ws === ws) this.close();
      };
    });
    this.opening = opening;
    return opening;
  }

  /** closes the connection (nothing is reported to the listeners) */
  close(): void {
    const ws = this.ws;
    this.ws = null;
    this.opening = null;
    if (ws && ws.readyState <= 1) ws.close();
  }

  /** introduces this player, this build and its game data (the server refuses other builds) */
  hello(name: string): void { this.send({ t: 'hello', name, version: BUILD_VERSION, proto: PROTOCOL_VERSION, ...(this.data ? { data: this.data } : {}) }); }

  send(m: ClientMsg): void { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(m)); }
  on(l: (m: ServerMsg) => void): () => void { this.listeners.add(l); return () => this.listeners.delete(l); }
}
