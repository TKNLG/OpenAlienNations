// The lobby's limits for strangers (docs/architecture/desktop-client.md 5.6): message size in the
// WebSocket layer, messages per second, connections per address, the handshake and idle times,
// and the bounded table of state hashes.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WsConnection, MAX_MESSAGE } from '../src/server/ws.ts';
import { Lobby, LOBBY_LIMITS, type LobbyLimits } from '../src/server/lobby.ts';
import { HASH_INTERVAL, type ClientMsg } from '../src/net/protocol.ts';
import { BUILD_VERSION, PROTOCOL_VERSION } from '../src/net/version.ts';

// ------------------------------------------------------------------ WebSocket frames

/** a socket that records what the connection writes */
class FakeSocket {
  written: Uint8Array[] = [];
  ended = false;
  private handlers = new Map<string, (x: Uint8Array) => void>();
  setNoDelay(): void {}
  on(ev: string, cb: (x: Uint8Array) => void): void { this.handlers.set(ev, cb); }
  write(d: Uint8Array): void { this.written.push(d); }
  end(): void { this.ended = true; }
  destroyed = false;
  destroy(): void { this.destroyed = true; }
  feed(d: Uint8Array): void { this.handlers.get('data')?.(d); }
  /** the code of the close frame the connection sent, 0 if none */
  closeCode(): number {
    const f = this.written.find(w => (w[0] & 0x0f) === 0x8);
    return f ? (f[2] << 8) | f[3] : 0;
  }
}

/** a masked client frame; `len` overrides the stated length (a 64-bit length when >= 2^32) */
function frame(op: number, payload: Uint8Array, fin = true, len = payload.length): Uint8Array {
  const head = len < 126 ? 2 : len < 65536 ? 4 : 10;
  const f = new Uint8Array(head + 4 + payload.length);
  f[0] = (fin ? 0x80 : 0) | op;
  if (len < 126) f[1] = 0x80 | len;
  else if (len < 65536) { f[1] = 0x80 | 126; f[2] = len >> 8; f[3] = len & 0xff; }
  else { f[1] = 0x80 | 127; const v = new DataView(f.buffer); v.setUint32(2, Math.floor(len / 2 ** 32)); v.setUint32(6, len >>> 0); }
  // mask key 0: the payload stays readable
  f.set(payload, head + 4);
  return f;
}

function connection(): { sock: FakeSocket; ws: WsConnection; got: string[] } {
  const sock = new FakeSocket();
  const ws = new WsConnection(sock as never);
  const got: string[] = [];
  ws.onMessage = t => got.push(t);
  return { sock, ws, got };
}

test('WebSocket: messages up to 64 KB, whole or in pieces; bigger ones, a bogus 64-bit length or a message started inside another end the connection', {}, () => {
  const text = (n: number) => new TextEncoder().encode('x'.repeat(n));
  let c = connection();
  c.sock.feed(frame(0x1, text(MAX_MESSAGE)));
  assert.equal(c.got.length, 1, 'a 64 KB message arrives');
  c.sock.feed(frame(0x1, text(10), false));
  c.sock.feed(frame(0x0, text(10)));
  assert.equal(c.got[1], 'x'.repeat(20), 'in pieces too');
  assert.equal(c.sock.closeCode(), 0);

  c = connection();
  c.sock.feed(frame(0x1, text(MAX_MESSAGE + 1)));
  assert.equal(c.sock.closeCode(), 1009, 'too big');
  assert.equal(c.got.length, 0);

  c = connection();
  c.sock.feed(frame(0x1, text(MAX_MESSAGE - 5), false));
  c.sock.feed(frame(0x0, text(10), false));
  assert.equal(c.sock.closeCode(), 1009, 'too big in pieces');

  c = connection();
  c.sock.feed(frame(0x1, text(4), true, 2 ** 32 + 4));
  assert.equal(c.sock.closeCode(), 1009, 'a length beyond 32 bits');

  c = connection();
  c.sock.feed(frame(0x1, text(4), false));
  c.sock.feed(frame(0x1, text(4)));
  assert.equal(c.sock.closeCode(), 1002, 'a new message inside an unfinished one');

  c = connection();
  const before = c.ws.lastSeen;
  c.ws.lastSeen = before - 60_000;
  c.sock.feed(frame(0xa, new Uint8Array(0)));
  assert.ok(c.ws.lastSeen >= before, 'a pong counts as a sign of life');
  c.ws.ping();
  assert.equal(c.sock.written.at(-1)![0], 0x89, 'a ping frame');
});

// ------------------------------------------------------------------ lobby

/** what the lobby sees of a connection */
class FakeWs {
  sent: string[] = [];
  closedWith = 0;
  lastSeen = Date.now();
  pings = 0;
  alive = true;
  onMessage: (text: string) => void = () => {};
  onClose: () => void = () => {};
  send(t: string): void { this.sent.push(t); }
  close(code = 1000): void { if (this.closedWith) return; this.closedWith = code; this.onClose(); }
  /** a live browser answers every ping */
  ping(): void { this.pings++; if (this.alive) this.lastSeen = Date.now(); }
  say(m: ClientMsg): void { this.onMessage(JSON.stringify(m)); }
  hello(name = 'A'): void { this.say({ t: 'hello', name, version: BUILD_VERSION, proto: PROTOCOL_VERSION }); }
}

function lobbyWith(limits: Partial<LobbyLimits>): { lobby: Lobby; open: (address?: string) => FakeWs; all: FakeWs[] } {
  const lobby = new Lobby(limits);
  const all: FakeWs[] = [];
  const open = (address = '10.0.0.1') => { const f = new FakeWs(); all.push(f); lobby.connect(f as never, address); return f; };
  return { lobby, open, all };
}
const closeAll = (all: FakeWs[]) => { for (const f of all) f.close(); };
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

test('lobby limits: the defaults leave a game at the fastest speed far below the message limit', {}, () => {
  // a batch per tick at 25 ms ticks, a hash every HASH_INTERVAL ticks and some chat
  const perSecond = 1000 / 25 + 1000 / 25 / HASH_INTERVAL + 2;
  assert.ok(perSecond * 2 < LOBBY_LIMITS.messagesPerSecond, `${perSecond} messages a second`);
  assert.ok(LOBBY_LIMITS.burst >= 10 * 4, 'a frame runs at most 250 ms of ticks (10 at the fastest speed)');
});

test('lobby limits: a connection must greet within the handshake time', {}, async () => {
  const { open, all } = lobbyWith({ handshakeMs: 40 });
  const silent = open(), greeted = open('10.0.0.2');
  greeted.hello();
  await sleep(90);
  assert.equal(silent.closedWith, 1008, 'no hello: closed');
  assert.equal(greeted.closedWith, 0, 'greeted in time: open');
  closeAll(all);
});

test('lobby limits: too many messages too fast end the connection', {}, () => {
  const { open, all } = lobbyWith({ messagesPerSecond: 10, burst: 20 });
  const c = open();
  c.hello();
  for (let i = 0; i < 19; i++) c.say({ t: 'list' });
  assert.equal(c.closedWith, 0, 'the burst is allowed');
  for (let i = 0; i < 5; i++) c.say({ t: 'list' });
  assert.equal(c.closedWith, 1008, 'beyond it: closed');
  closeAll(all);
});

test('lobby limits: connections per address', {}, () => {
  const { open, all } = lobbyWith({ connectionsPerAddress: 2 });
  const [a, b, c] = [open(), open(), open()];
  assert.equal(a.closedWith + b.closedWith, 0);
  assert.equal(c.closedWith, 1008, 'the third from one address is refused');
  assert.equal(open('10.0.0.9').closedWith, 0, 'another address is not affected');
  a.close();
  assert.equal(open().closedWith, 0, 'a freed place can be taken again');
  closeAll(all);
});

test('lobby limits: a connection silent for the idle time (no pong either) is closed; live ones are pinged', {}, async () => {
  const { open, all } = lobbyWith({ pingMs: 15, idleMs: 60 });
  const live = open(), dead = open('10.0.0.3');
  live.hello(); dead.hello();
  dead.alive = false;
  await sleep(150);
  assert.equal(dead.closedWith, 1001, 'the dead line is closed');
  assert.equal(live.closedWith, 0, 'the live one stays');
  assert.ok(live.pings >= 2, 'and was pinged');
  closeAll(all);
});

test('lobby limits: state hashes of a player who stops reporting are dropped after the hash window; ticks far ahead are ignored', {}, () => {
  const { lobby, open, all } = lobbyWith({});
  const a = open(), b = open('10.0.0.4');
  a.hello('A'); b.hello('B');
  a.say({ t: 'create', name: 'S', maxPlayers: 2, setup: { mode: 'mission', campaign: 'pimmons', mission: 1 } });
  const room = JSON.parse(a.sent.find(s => s.includes('"t":"room"'))!).room.id as string;
  b.say({ t: 'join', room });
  a.say({ t: 'start' });
  for (let tick = HASH_INTERVAL; tick <= 100 * HASH_INTERVAL; tick += HASH_INTERVAL) a.say({ t: 'hash', tick, hash: 1 });
  const window = LOBBY_LIMITS.hashWindow / HASH_INTERVAL;
  assert.ok(lobby.pendingHashes() <= window + 1, `${lobby.pendingHashes()} waiting, at most ${window + 1}`);
  const before = lobby.pendingHashes();
  a.say({ t: 'hash', tick: 10_000_000, hash: 1 });
  a.say({ t: 'hash', tick: -40, hash: 1 });
  a.say({ t: 'hash', tick: 'x' as unknown as number, hash: 1 });
  assert.equal(lobby.pendingHashes(), before, 'bogus ticks change nothing');
  // both report: matched and gone
  a.say({ t: 'hash', tick: 101 * HASH_INTERVAL, hash: 7 });
  b.say({ t: 'hash', tick: 101 * HASH_INTERVAL, hash: 7 });
  assert.equal(lobby.pendingHashes(), before - 1, 'a complete tick leaves the table (and the window moved on by one)');
  closeAll(all);
});

test('lobby limits: a player the game waits for can be dropped by another, after the drop time; nobody else, and made-up ticks do not count', {}, async () => {
  const { open, all } = lobbyWith({ dropMs: 60, dropFirstMs: 200 });
  const [a, b, c] = [open(), open('10.0.0.2'), open('10.0.0.3')];
  a.hello('A'); b.hello('B'); c.hello('C');
  a.say({ t: 'create', name: 'S', maxPlayers: 3, setup: { mode: 'mission', campaign: 'pimmons', mission: 1 } });
  const room = JSON.parse(a.sent.find(s => s.includes('"t":"room"'))!).room.id as string;
  b.say({ t: 'join', room }); c.say({ t: 'join', room });
  a.say({ t: 'start' });
  const gone = (f: FakeWs) => f.sent.filter(s => s.includes('"t":"gone"')).map(s => JSON.parse(s).slot as number);
  const batch = (f: FakeWs, from: number, to: number) => { for (let t = from; t <= to; t++) f.say({ t: 'cmds', tick: t, cmds: [] }); };

  // nobody has sent a batch yet: C may still be loading, so the shorter time does not apply
  batch(a, 4, 10); batch(b, 4, 10);
  await sleep(100);
  a.say({ t: 'drop', slot: 2 });
  assert.equal(c.closedWith, 0, 'before its first batch a player gets dropFirstMs');

  // C sends up to tick 6, then stops; A and B are at 10
  batch(c, 4, 6);
  a.say({ t: 'drop', slot: 2 });
  assert.equal(c.closedWith, 0, 'not silent long enough');
  await sleep(80);
  c.say({ t: 'cmds', tick: 1_000_000, cmds: [] });   // a made-up tick neither moves C ahead nor counts as a sign of life
  b.say({ t: 'drop', slot: 0 });
  assert.equal(a.closedWith, 0, 'A is not the one the game waits for');
  c.say({ t: 'drop', slot: 1 });
  assert.equal(b.closedWith, 0, 'C cannot drop someone ahead of it');
  b.say({ t: 'drop', slot: 2 });
  assert.equal(c.closedWith, 1000, 'any waiting player may ask, not only the host');
  assert.deepEqual(gone(a), [2]);
  assert.deepEqual(gone(b), [2]);

  // with C gone, B stops: A drops B after the drop time
  batch(a, 11, 14);
  await sleep(80);
  a.say({ t: 'drop', slot: 1 });
  assert.equal(b.closedWith, 1000);
  assert.deepEqual(gone(a), [2, 1]);
  closeAll(all);
});
