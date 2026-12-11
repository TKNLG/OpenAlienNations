// Lobby + lockstep relay. The server never simulates: it groups players into rooms, keeps the
// race each member has claimed and the host's computer-player choices, starts the game for
// everyone at once, relays each player's per-tick command batches to all players, and compares
// state hashes to detect desyncs, which it repairs by a resync (the world of the player most
// others agree with goes to everyone). Spec: docs/architecture/multiplayer.md.
//
// Desktop build (docs/architecture/desktop-client.md 5.4a): connections over the loopback listener
// are *local*, those over the game listener *remote*. Remote players can join the sessions local
// players created but never create one, and a session ends when its local host leaves before the
// start. The server modes have only local connections and behave as before.

import type { Edition } from '../engine/world.ts';
import { RACES, HASH_INTERVAL, INPUT_DELAY_TICKS, type ClientMsg, type ServerMsg, type RoomInfo, type GameSetup, type Seat, type ErrorCode, type DataPrints } from '../net/protocol.ts';
import { BUILD_VERSION, PROTOCOL_VERSION, compatible } from '../net/version.ts';
import { STATE_PART, STATE_PARTS_MAX } from '../net/state-pack.ts';
import { tr } from './i18n.ts';

/** a session's or a client's edition (docs/roadmap.md "Enhanced Edition"): absent = classic */
const editionOf = (x: { edition?: unknown } | undefined): Edition => (x?.edition === 'enhanced' ? 'enhanced' : 'classic');

/** what the lobby needs of a connection (ws.ts WsConnection; the desktop's pass-through and later
 *  transports provide the same) */
export interface LobbyConnection {
  send(text: string): void;
  close(code?: number): void;
  ping(): void;
  /** Date.now() of the last data from the peer */
  readonly lastSeen: number;
  onMessage: (text: string) => void;
  onClose: () => void;
}

/** where a connection came from: the loopback listener (or any server mode) or the desktop
 *  build's game listener */
export type Role = 'local' | 'remote';

/** a session's fingerprint: the add-on one for add-on island free play, else the base one */
const printFor = (setup: GameSetup, d: DataPrints | undefined): string | null | undefined => (setup.addon ? d?.addon : d?.base);

/** the data prints of a `hello`, or undefined when it carries none (each 16 hex digits or null) */
function dataOf(x: unknown): DataPrints | undefined {
  if (!x || typeof x !== 'object') return undefined;
  const d = x as Record<string, unknown>;
  const one = (v: unknown) => (typeof v === 'string' && v.length > 0 && v.length <= 32 ? v : null);
  return { base: one(d.base), addon: one(d.addon) };
}

/** Limits that make the lobby safe to open to strangers (docs/architecture/desktop-client.md 5.6).
 *  The largest message is ws.ts MAX_MESSAGE. A game sends at most about 45 messages a second (a
 *  batch per tick at the fastest speed, plus hashes and chat), and lockstep never lets a client
 *  run far ahead, so bursts stay small. */
export interface LobbyLimits {
  /** sustained messages per second and connection, and the burst allowed on top */
  messagesPerSecond: number;
  burst: number;
  /** open connections from one address */
  connectionsPerAddress: number;
  /** time to send a compatible `hello` */
  handshakeMs: number;
  /** every this often each connection is pinged; one silent for `idleMs` (not even a pong) is dead */
  pingMs: number;
  idleMs: number;
  /** state hashes older than this many ticks behind the newest are dropped (a player who stops
   *  reporting must not make the table grow) */
  hashWindow: number;
  /** a player may ask to drop another (`drop`) who sent no batch for this long, the game
   *  waiting for it; `dropFirstMs` before its first batch (a slow PC may still be loading) */
  dropMs: number;
  dropFirstMs: number;
  /** resyncs (multiplayer.md "Resync"): at most `resyncMax` per game, the next no sooner than
   *  `resyncGap` ticks after the last one's stop tick (a cause that stays would otherwise stop
   *  the game every few seconds); the source's world must have arrived within `resyncMs` */
  resyncMax: number;
  resyncGap: number;
  resyncMs: number;
}

export const LOBBY_LIMITS: LobbyLimits = {
  messagesPerSecond: 120, burst: 600, connectionsPerAddress: 16,
  handshakeMs: 10_000, pingMs: 30_000, idleMs: 90_000, hashWindow: 10 * HASH_INTERVAL,
  dropMs: 8_000, dropFirstMs: 40_000,
  resyncMax: 10, resyncGap: 300, resyncMs: 30_000,
};

/** `greeted`: its `hello` came from a compatible build; nothing else is handled before that.
 *  `tokens`, `filled`: the message budget (a token bucket) and when it was last topped up */
interface Client {
  id: string; name: string; ws: LobbyConnection; room: Room | null; slot: number; race: number; greeted: boolean;
  address: string; tokens: number; filled: number;
  role: Role;
  /** the data prints its `hello` carried */
  data?: DataPrints;
  /** in a running game: the last tick up to which its batches arrived without a gap, and when
   *  that last grew (who the game waits for, `drop`) */
  sentTick: number;
  sentAt: number;
}

interface Room {
  id: string;
  name: string;
  host: Client;
  maxPlayers: number;
  setup: GameSetup;
  /** empty = open; never sent to anyone and never logged */
  password: string;
  /** per race: computer player (true) or nobody (false) when no member claims it */
  computer: boolean[];
  members: Client[];
  started: boolean;
  hashes: Map<number, Map<number, number>>; // tick -> slot -> hash
  /** the newest tick a hash was reported for */
  hashTop: number;
  /** hashes up to this tick are not compared (they belong to the worlds a resync replaced) */
  hashFloor: number;
  /** the resync under way: every player stops after `tick`, `from` sends its world (`got` of
   *  `parts` relayed so far) */
  resync: { id: number; tick: number; from: Client; parts: number; got: number; timer: ReturnType<typeof setTimeout> } | null;
  /** resyncs begun in this game, and the stop tick of the last */
  resyncs: number;
  resyncAt: number;
  /** the creator's fingerprint for the session's mode (absent: none sent, nothing is checked) */
  data?: string | null;
}

/** an error the client gets as `{ t: 'error', code, message }` */
class LobbyError extends Error {
  code: ErrorCode;
  constructor(code: ErrorCode, message: string) { super(message); this.code = code; }
}

let nextId = 1;
let nextResync = 1;

export class Lobby {
  private clients = new Set<Client>();
  private rooms = new Map<string, Room>();
  private perAddress = new Map<string, number>();
  private pinger: ReturnType<typeof setInterval> | null = null;
  private limits: LobbyLimits;
  private hosting = 0;
  /** called when the number of sessions changes between none and some
   *  (the desktop build opens its game listener while there are any) */
  onHosting: (hosting: boolean) => void = () => {};

  constructor(limits: Partial<LobbyLimits> = {}) { this.limits = { ...LOBBY_LIMITS, ...limits }; }

  /** a new connection; `address`: the peer's IP address; `role`: local unless it came through
   *  the desktop build's game listener */
  connect(ws: LobbyConnection, address = '', role: Role = 'local'): void {
    const L = this.limits;
    const open = this.perAddress.get(address) ?? 0;
    if (open >= L.connectionsPerAddress) { ws.close(1008); return; }
    this.perAddress.set(address, open + 1);
    const c: Client = {
      id: `p${nextId++}`, name: 'Spieler', ws, room: null, slot: -1, race: -1, greeted: false,
      address, tokens: L.burst, filled: Date.now(), role, sentTick: 0, sentAt: 0,
    };
    this.clients.add(c);
    const handshake = setTimeout(() => { if (!c.greeted) ws.close(1008); }, L.handshakeMs);
    ws.onMessage = text => {
      const now = Date.now();
      c.tokens = Math.min(L.burst, c.tokens + (now - c.filled) * L.messagesPerSecond / 1000);
      c.filled = now;
      if (c.tokens < 1) { ws.close(1008); return; }
      c.tokens -= 1;
      let msg: ClientMsg;
      try { msg = JSON.parse(text) as ClientMsg; } catch { return; }
      try { this.handle(c, msg); } catch (err) {
        if (err instanceof LobbyError) this.send(c, { t: 'error', code: err.code, message: err.message });
        else this.send(c, { t: 'error', message: err instanceof Error ? err.message : String(err) });
      }
    };
    ws.onClose = () => {
      clearTimeout(handshake);
      this.leave(c);
      this.clients.delete(c);
      const n = (this.perAddress.get(address) ?? 1) - 1;
      if (n > 0) this.perAddress.set(address, n); else this.perAddress.delete(address);
      if (this.clients.size === 0 && this.pinger) { clearInterval(this.pinger); this.pinger = null; }
    };
    this.send(c, { t: 'welcome', id: c.id, version: BUILD_VERSION, proto: PROTOCOL_VERSION });
    if (!this.pinger) {
      this.pinger = setInterval(() => this.checkAlive(), L.pingMs);
      (this.pinger as unknown as { unref?: () => void }).unref?.();
    }
  }

  /** pings every connection and closes those silent for too long (a dead line keeps no seat) */
  private checkAlive(): void {
    const now = Date.now();
    for (const c of [...this.clients]) {
      if (now - c.ws.lastSeen > this.limits.idleMs) c.ws.close(1001);
      else c.ws.ping();
    }
  }

  /** the sessions remote players can join (all were created by local players), not started:
   *  the LAN answer */
  openSessions(): RoomInfo[] {
    return [...this.rooms.values()].filter(r => !r.started).map(r => this.info(r));
  }

  /** keeps `onHosting` up to date after a session was created or removed */
  private countHosting(): void {
    const n = this.rooms.size;
    if ((n > 0) !== (this.hosting > 0)) { this.hosting = n; this.onHosting(n > 0); }
    this.hosting = n;
  }

  /** state hashes still waiting for the other players' (for tests) */
  pendingHashes(): number {
    let n = 0;
    for (const r of this.rooms.values()) n += r.hashes.size;
    return n;
  }

  private send(c: Client, m: ServerMsg): void { c.ws.send(JSON.stringify(m)); }
  private broadcast(r: Room, m: ServerMsg): void { const s = JSON.stringify(m); for (const c of r.members) c.ws.send(s); }

  private info(r: Room): RoomInfo {
    return {
      id: r.id, name: r.name, host: r.host.name, maxPlayers: r.maxPlayers, started: r.started, setup: r.setup,
      locked: r.password !== '', computer: [...r.computer],
      players: r.members.map(m => ({ slot: m.slot, name: m.name, race: m.race })),
      ...(r.data !== undefined ? { data: r.data } : {}),
    };
  }

  /** every member gets the new room state */
  private update(r: Room): void { for (const p of r.members) this.send(p, { t: 'room', room: this.info(r), you: p.slot }); }

  private handle(c: Client, m: ClientMsg): void {
    if (m.t !== 'hello' && !c.greeted) return;
    switch (m.t) {
      case 'hello':
        if (!compatible(m)) { this.refuse(c); return; }
        c.greeted = true;
        c.name = String(m.name).slice(0, 24) || 'Spieler';
        c.data = dataOf(m.data);
        if (c.room && !c.room.started) this.update(c.room);
        break;
      case 'list': {
        // only the sessions of the client's edition (a client never sees the other edition's)
        const ed = editionOf(m);
        this.send(c, { t: 'rooms', rooms: [...this.rooms.values()].filter(r => !r.started && editionOf(r.setup) === ed).map(r => this.info(r)) });
        break;
      }
      case 'create': {
        if (c.role === 'remote') throw new LobbyError('room', 'Hier kann nur der Gastgeber Sitzungen eröffnen');
        // tutorial maps differ between editions and are not part of the data fingerprint
        if (m.setup?.mode === 'mission' && m.setup.campaign === 'tutorials') throw new LobbyError('room', 'Tutorials sind keine Mehrspieler-Missionen');
        this.leave(c);
        const r: Room = {
          id: `r${nextId++}`, name: String(m.name).slice(0, 40) || 'Spiel', host: c,
          // the edition is always stated, so every peer builds the host's
          maxPlayers: Math.max(1, Math.min(8, m.maxPlayers | 0)), setup: { ...m.setup, edition: editionOf(m.setup) },
          password: typeof m.password === 'string' ? m.password.slice(0, 64) : '',
          computer: Array.from({ length: RACES }, () => false),
          members: [], started: false, hashes: new Map(), hashTop: 0, hashFloor: 0,
          resync: null, resyncs: 0, resyncAt: -Infinity,
        };
        if (c.data) r.data = printFor(r.setup, c.data) ?? null;
        this.rooms.set(r.id, r);
        this.countHosting();
        this.addTo(r, c);
        break;
      }
      case 'join': {
        const r = this.rooms.get(m.room);
        // a session of the other edition is not available to this client
        if (!r || r.started || editionOf(r.setup) !== editionOf(m)) throw new LobbyError('room', 'Raum nicht verfügbar');
        if (r.members.includes(c)) return;
        // players load their own game files: the host's and the joiner's must give the same world
        if (typeof r.data === 'string') {
          const mine = printFor(r.setup, c.data);
          if (r.setup.addon && !mine) throw new LobbyError('data', 'Für diese Sitzung fehlen dir die Daten des Add-ons');
          if (mine !== r.data) throw new LobbyError('data', 'Deine Spieldaten unterscheiden sich von denen des Gastgebers');
        }
        if (r.password !== '' && (typeof m.password !== 'string' || m.password !== r.password)) throw new LobbyError('password', 'Falsches Passwort');
        if (r.members.length >= r.maxPlayers) throw new LobbyError('full', 'Raum ist voll');
        this.leave(c);
        this.addTo(r, c);
        break;
      }
      case 'leave':
        this.leave(c);
        this.send(c, { t: 'left' });
        break;
      case 'race': {
        const r = c.room;
        if (!r || r.started) return;
        const race = m.race | 0;
        if (race === c.race) { this.update(r); return; }
        if (race < -1 || race >= RACES) throw new LobbyError('race', 'Unbekanntes Volk');
        if (race >= 0 && r.members.some(p => p !== c && p.race === race)) {
          this.send(c, { t: 'room', room: this.info(r), you: c.slot });
          throw new LobbyError('race', 'Volk schon vergeben');
        }
        c.race = race;
        this.update(r);
        break;
      }
      case 'seats': {
        const r = c.room;
        if (!r || r.host !== c || r.started || !Array.isArray(m.computer)) return;
        for (let i = 0; i < RACES; i++) r.computer[i] = m.computer[i] === true;
        this.update(r);
        break;
      }
      case 'start': {
        const r = c.room;
        if (!r || r.host !== c || r.started) return;
        const seats = r.setup.mode === 'random' ? this.seats(r) : [];
        r.started = true;
        // the ticks up to the input delay have implicit empty batches (lockstep.ts)
        r.members.forEach((p, i) => { p.slot = i; p.sentTick = INPUT_DELAY_TICKS; p.sentAt = Date.now(); });
        for (const s of seats) if (s.kind === 'human') s.slot = r.members.findIndex(p => p.race === s.race);
        for (const p of r.members) this.send(p, { t: 'start', setup: r.setup, players: r.members.length, you: p.slot, seats });
        break;
      }
      case 'cmds': {
        const r = c.room;
        if (!r || !r.started) return;
        const tick = m.tick | 0;
        // clients send every tick in order; only that counts, so no made-up tick puts others behind
        if (tick === c.sentTick + 1) { c.sentTick = tick; c.sentAt = Date.now(); }
        this.broadcast(r, { t: 'cmds', slot: c.slot, tick, cmds: Array.isArray(m.cmds) ? m.cmds : [] });
        break;
      }
      case 'drop': {
        // any player of a running game may ask; the server drops only a player the game waits
        // for: the furthest behind, behind the asker, silent for dropMs (dropFirstMs before its
        // first batch). Then it is handled as leaving (`gone`) and its connection closed.
        const r = c.room;
        if (!r || !r.started) return;
        const v = r.members.find(x => x.slot === (m.slot | 0));
        if (!v || v === c) return;
        // a player a resync holds (it sent its batches up to the stop tick) is waiting, not silent;
        // one stalled before it can be dropped (if it is the source, another player takes over)
        if (r.resync && v.sentTick >= r.resync.tick) return;
        const low = Math.min(...r.members.map(x => x.sentTick));
        const quiet = Date.now() - v.sentAt;
        const need = v.sentTick <= INPUT_DELAY_TICKS ? this.limits.dropFirstMs : this.limits.dropMs;
        if (v.sentTick !== low || c.sentTick <= v.sentTick || quiet < need) return;
        this.leave(v);
        v.ws.close(1000);
        break;
      }
      case 'hash': {
        const r = c.room;
        const tick = m.tick;
        // lockstep keeps the players within a few ticks of each other: a tick far ahead is bogus
        if (!r || !r.started || !Number.isInteger(tick) || tick < 0 || tick > r.hashTop + this.limits.hashWindow) return;
        if (tick <= r.hashFloor) return;
        let at = r.hashes.get(tick);
        if (!at) { at = new Map(); r.hashes.set(tick, at); }
        at.set(c.slot, m.hash >>> 0);
        this.settle(r, tick);
        if (tick > r.hashTop) {
          r.hashTop = tick;
          for (const k of r.hashes.keys()) if (k < tick - this.limits.hashWindow) r.hashes.delete(k);
        }
        break;
      }
      case 'state': {
        // a part of the resync source's world, in order, to the other players
        const r = c.room, s = r?.resync;
        if (!r || !s || s.from !== c || m.id !== s.id) return;
        const part = Number(m.part), parts = Number(m.parts);
        if (typeof m.data !== 'string' || m.data.length > STATE_PART || part !== s.got || !Number.isInteger(parts) || parts < 1 || parts > STATE_PARTS_MAX || (s.parts && parts !== s.parts)) {
          this.callOff(r);
          return;
        }
        s.parts = parts;
        s.got++;
        const text = JSON.stringify({ t: 'state', id: s.id, part, parts, data: m.data } satisfies ServerMsg);
        for (const p of r.members) if (p !== c) p.ws.send(text);
        if (s.got === parts) { clearTimeout(s.timer); r.resync = null; this.resumed(r); }
        break;
      }
      case 'chat':
        if (c.room) this.broadcast(c.room, { t: 'chat', slot: c.slot, name: c.name, text: String(m.text).slice(0, 300) });
        break;
    }
  }

  /** compares the hashes of `tick` once every member has reported (a player who left no longer
   *  counts, its hash neither) */
  private settle(r: Room, tick: number): void {
    const at = r.hashes.get(tick);
    if (!at || !r.members.every(p => at.has(p.slot))) return;
    r.hashes.delete(tick);
    const mine = new Map(r.members.map(p => [p.slot, at.get(p.slot)!] as [number, number]));
    if (new Set(mine.values()).size > 1) this.desync(r, tick, mine);
  }

  /**
   * The players' hashes for `tick` differ. Everyone hears it; a resync follows unless the game's
   * resyncs are used up or the last one was too recent (then at a later checkpoint, the hashes
   * keep differing). Source: the lowest slot of the largest group of equal hashes. Stop tick: the
   * newest batch any player has sent. No player can be past the oldest (lockstep needs every
   * player's batch of a tick to simulate it), and none stops before the stop tick, so all reach it.
   */
  private desync(r: Room, tick: number, at: Map<number, number>): void {
    const L = this.limits;
    const resync = r.resyncs >= L.resyncMax ? undefined : r.resync || tick - r.resyncAt < L.resyncGap ? 'later' as const : 'now' as const;
    this.broadcast(r, { t: 'desync', tick, hashes: Object.fromEntries(at), ...(resync ? { resync } : {}) });
    if (resync !== 'now') return;
    const groups = new Map<number, number[]>();
    for (const [slot, h] of [...at].sort((a, b) => a[0] - b[0])) groups.set(h, [...(groups.get(h) ?? []), slot]);
    const best = [...groups.values()].sort((a, b) => b.length - a.length || a[0] - b[0])[0];
    const from = r.members.find(p => p.slot === best[0]);
    if (!from) return;
    const stop = Math.max(...r.members.map(p => p.sentTick));
    r.resyncs++;
    r.resyncAt = stop;
    r.hashFloor = stop;
    for (const k of [...r.hashes.keys()]) if (k <= stop) r.hashes.delete(k);
    this.beginResync(r, stop, from);
  }

  private beginResync(r: Room, tick: number, from: Client): void {
    const id = nextResync++;
    const timer = setTimeout(() => { if (r.resync?.id === id) this.callOff(r); }, this.limits.resyncMs);
    (timer as unknown as { unref?: () => void }).unref?.();
    r.resync = { id, tick, from, parts: 0, got: 0, timer };
    this.broadcast(r, { t: 'resync', id, tick, from: from.slot });
  }

  /** the resync's source sent nothing usable in time: every player goes on with its own world
   *  (the next checkpoint finds the difference again) */
  private callOff(r: Room): void {
    const s = r.resync;
    if (!s) return;
    clearTimeout(s.timer);
    r.resync = null;
    this.broadcast(r, { t: 'resync', id: s.id, tick: s.tick, from: -1 });
    this.resumed(r);
  }

  /** after a resync the hold does not count as silence (`drop`) */
  private resumed(r: Room): void {
    const now = Date.now();
    for (const p of r.members) p.sentAt = now;
  }

  /** A client of another build (or one older than the version check) gets the reason and is
   *  disconnected. Older pages show `message` as it is, so it is in the server's language. */
  private refuse(c: Client): void {
    if (c.greeted) return;
    this.send(c, { t: 'error', code: 'version', version: BUILD_VERSION, message: tr().lobbyVersion(BUILD_VERSION) });
    c.ws.close(1008);
  }

  /** who plays each race; throws unless every member has a race and at least two races play */
  private seats(r: Room): Seat[] {
    if (r.members.some(p => p.race < 0)) throw new LobbyError('start', 'Nicht alle Spieler haben ein Volk gewählt');
    const seats: Seat[] = [];
    for (let race = 0; race < RACES; race++) {
      const p = r.members.find(q => q.race === race);
      seats.push(p ? { race, kind: 'human', slot: p.slot, name: p.name } : { race, kind: r.computer[race] ? 'computer' : 'empty' });
    }
    if (seats.filter(s => s.kind !== 'empty').length < 2) throw new LobbyError('start', 'Mindestens zwei Völker müssen mitspielen');
    return seats;
  }

  private addTo(r: Room, c: Client): void {
    c.room = r;
    c.slot = r.members.length;
    c.race = -1;
    r.members.push(c);
    this.update(r);
  }

  private leave(c: Client): void {
    const r = c.room;
    if (!r) return;
    r.members = r.members.filter(m => m !== c);
    c.room = null;
    c.race = -1;
    // a desktop host leaving a running game ends it for the remote players, as in the original
    // ("if the host quits, the session ends for everyone", rules-from-manual.md 1.4): their
    // connections close and their games show "Der Server hat die Session beendet!"
    if (r.started && r.host === c && c.role === 'local' && r.members.length > 0 && r.members.every(m => m.role === 'remote')) {
      const rest = r.members;
      r.members = [];
      for (const m of rest) { m.room = null; m.race = -1; }
      for (const m of rest) m.ws.close(1000);
    }
    if (r.started) this.broadcast(r, { t: 'gone', slot: c.slot });
    // hash checkpoints that waited only for the leaver are compared now
    if (r.started && r.members.length > 0) for (const tick of [...r.hashes.keys()].sort((a, b) => a - b)) this.settle(r, tick);
    // the resync's source left: another player (all are stopped at the tick, none has replaced
    // its world yet) sends its world instead
    if (r.resync && r.resync.from === c) {
      const s = r.resync;
      clearTimeout(s.timer);
      r.resync = null;
      if (r.members.length > 1) this.beginResync(r, s.tick, r.members[0]);
      else this.broadcast(r, { t: 'resync', id: s.id, tick: s.tick, from: -1 });
    }
    // a desktop host leaving the lobby ends the session: it ran on that player's PC, and remote
    // players never take a session over
    if (!r.started && r.host === c && c.role === 'local' && r.members.length > 0 && r.members.every(m => m.role === 'remote')) {
      for (const m of r.members) {
        m.room = null; m.race = -1;
        this.send(m, { t: 'error', code: 'room', message: 'Der Gastgeber hat die Sitzung beendet' });
        this.send(m, { t: 'left' });
      }
      r.members = [];
    }
    if (r.members.length === 0) {
      if (r.resync) clearTimeout(r.resync.timer);
      this.rooms.delete(r.id); this.countHosting(); return;
    }
    if (r.host === c) r.host = r.members[0];
    if (!r.started) {
      r.members.forEach((p, i) => { p.slot = i; });
      this.update(r);
    }
  }
}
