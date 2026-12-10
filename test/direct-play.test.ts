// Direct and LAN play of the desktop build (docs/architecture/desktop-client.md 5.4a): the lobby's
// local and remote players, the data check on joining, the game listener, the pass-through from
// a page to another host, and LAN discovery, over real sockets on this machine.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { connect } from 'node:net';
import { Lobby, type Role } from '../src/server/lobby.ts';
import { GameListener, passThrough, parseTarget, targetUrl, lanQuery, lanAnswer, readLanAnswer, isLocalIPv4, plainAddress } from '../src/server/direct.ts';
import type { ClientMsg, ServerMsg, DataPrints, GameSetup, RoomInfo } from '../src/net/protocol.ts';
import { BUILD_VERSION, PROTOCOL_VERSION } from '../src/net/version.ts';

/** a lobby connection (or a page's socket) that records what it is sent */
class FakeWs {
  sent: ServerMsg[] = [];
  closedWith = 0;
  lastSeen = Date.now();
  onMessage: (text: string) => void = () => {};
  onClose: () => void = () => {};
  send(t: string): void { this.sent.push(JSON.parse(t) as ServerMsg); }
  close(code = 1000): void { if (this.closedWith) return; this.closedWith = code; this.onClose(); }
  ping(): void { this.lastSeen = Date.now(); }
  say(m: ClientMsg): void { this.onMessage(JSON.stringify(m)); }
  hello(name: string, data?: DataPrints): void { this.say({ t: 'hello', name, version: BUILD_VERSION, proto: PROTOCOL_VERSION, ...(data ? { data } : {}) }); }
  last<K extends ServerMsg['t']>(t: K): Extract<ServerMsg, { t: K }> | undefined {
    return [...this.sent].reverse().find(m => m.t === t) as Extract<ServerMsg, { t: K }> | undefined;
  }
}

const GOG: DataPrints = { base: 'b1213be4dba1e728', addon: null };
const GOLD: DataPrints = { base: 'b1213be4dba1e728', addon: 'b1efa44a382d21ca' };
const PATCHED: DataPrints = { base: '0123456789abcdef', addon: null };
const RANDOM: GameSetup = { mode: 'random', seed: 7, sizeBits: 7 };
const ISLANDS: GameSetup = { mode: 'random', seed: 7, sizeBits: 7, addon: true };

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
async function until(cond: () => boolean, ms = 3000): Promise<void> {
  const end = Date.now() + ms;
  while (!cond()) { if (Date.now() > end) throw new Error('timed out'); await sleep(10); }
}
/** a TCP port nobody listens on right now */
async function freePort(): Promise<number> {
  const s = createServer(() => {});
  await new Promise<void>(r => s.listen(0, '127.0.0.1', () => r()));
  const p = s.address()!.port;
  await new Promise<void>(r => s.close(() => r()));
  return p;
}

function player(lobby: Lobby, role: Role, name: string, data?: DataPrints): FakeWs {
  const f = new FakeWs();
  lobby.connect(f as never, role === 'local' ? '127.0.0.1' : '192.168.1.20', role);
  f.hello(name, data);
  return f;
}

test('direct play: parseTarget takes host, host:port and IPv6 forms and nothing else', {}, () => {
  assert.deepEqual(parseTarget('192.168.1.5'), { host: '192.168.1.5', port: 41999 });
  assert.deepEqual(parseTarget(' 192.168.1.5:5000 '), { host: '192.168.1.5', port: 5000 });
  assert.deepEqual(parseTarget('my-pc.local:42000'), { host: 'my-pc.local', port: 42000 });
  assert.deepEqual(parseTarget('[2001:db8::1]:41000'), { host: '2001:db8::1', port: 41000 });
  assert.deepEqual(parseTarget('[2001:db8::1]', 40000), { host: '2001:db8::1', port: 40000 });
  assert.deepEqual(parseTarget('2001:db8::1'), { host: '2001:db8::1', port: 41999 });
  assert.equal(targetUrl({ host: '2001:db8::1', port: 41000 }), 'ws://[2001:db8::1]:41000/ws');
  for (const bad of ['', 'ws://1.2.3.4', '1.2.3.4/ws', '1.2.3.4:0', '1.2.3.4:70000', 'a b', 'user@host', '[zz::1]', '-pc', '1.2.3.4.5', '[fe80::1%eth0]'])
    assert.equal(parseTarget(bad), null, bad);
  assert.equal(plainAddress('::ffff:192.168.1.5'), '192.168.1.5');
  assert.equal(plainAddress('2001:db8::1'), '2001:db8::1');
  for (const a of ['10.1.2.3', '127.0.0.1', '172.20.0.1', '192.168.178.20', '169.254.1.1', '100.100.1.1']) assert.ok(isLocalIPv4(a), a);
  for (const a of ['8.8.8.8', '172.32.0.1', '100.128.0.1', '192.169.0.1', '1.2.3']) assert.ok(!isLocalIPv4(a), a);
});

test('direct play: remote players join but never create; the data prints must match for the session\'s mode', {}, () => {
  const lobby = new Lobby();
  const host = player(lobby, 'local', 'Host', GOLD);
  host.say({ t: 'create', name: 'Inseln', maxPlayers: 3, setup: ISLANDS });
  const room = host.last('room')!.room;
  assert.equal(room.data, GOLD.addon, 'an add-on session carries the add-on print');

  const guest = player(lobby, 'remote', 'Gast', GOG);
  guest.say({ t: 'create', name: 'Meins', maxPlayers: 3, setup: RANDOM });
  assert.equal(guest.last('error')?.code, 'room', 'a remote player cannot create a session');
  guest.say({ t: 'list' });
  assert.deepEqual(guest.last('rooms')!.rooms.map(r => r.name), ['Inseln']);
  guest.say({ t: 'join', room: room.id });
  assert.equal(guest.last('error')?.code, 'data');
  assert.equal(guest.last('error')?.message, 'Für diese Sitzung fehlen dir die Daten des Add-ons');

  const patched = player(lobby, 'remote', 'Anders', { base: PATCHED.base, addon: 'ffffffffffffffff' });
  patched.say({ t: 'join', room: room.id });
  assert.equal(patched.last('error')?.message, 'Deine Spieldaten unterscheiden sich von denen des Gastgebers');
  const silent = player(lobby, 'remote', 'Ohne');
  silent.say({ t: 'join', room: room.id });
  assert.equal(silent.last('error')?.code, 'data', 'a joiner without prints is refused when the host sent some');

  const gold = player(lobby, 'remote', 'Gold', GOLD);
  gold.say({ t: 'join', room: room.id });
  assert.equal(gold.last('room')?.room.players.length, 2, 'the same prints join');
  assert.equal(host.last('room')?.room.players.length, 2);

  // a base session checks the base print only: GOG data joins a Gold host
  const host2 = player(lobby, 'local', 'Host2', GOLD);
  host2.say({ t: 'create', name: 'Frei', maxPlayers: 3, setup: RANDOM });
  const free = host2.last('room')!.room;
  assert.equal(free.data, GOLD.base);
  guest.say({ t: 'join', room: free.id });
  assert.equal(guest.last('room')?.room.id, free.id);

  // a host without prints (older tests, the server modes' pages) checks nothing
  const plain = player(lobby, 'local', 'Plain');
  plain.say({ t: 'create', name: 'Alt', maxPlayers: 3, setup: RANDOM });
  assert.equal('data' in plain.last('room')!.room, false);
  patched.say({ t: 'join', room: plain.last('room')!.room.id });
  assert.equal(patched.last('room')?.room.name, 'Alt');
});

test('direct play: a local host leaving the lobby ends the session for remote players; local players still take it over', {}, () => {
  const lobby = new Lobby();
  const hosting: boolean[] = [];
  lobby.onHosting = on => hosting.push(on);
  const host = player(lobby, 'local', 'Host', GOG);
  host.say({ t: 'create', name: 'S', maxPlayers: 3, setup: RANDOM });
  const id = host.last('room')!.room.id;
  const a = player(lobby, 'remote', 'A', GOG), b = player(lobby, 'remote', 'B', GOG);
  a.say({ t: 'join', room: id }); b.say({ t: 'join', room: id });
  assert.equal(lobby.openSessions().length, 1);
  host.say({ t: 'leave' });
  for (const p of [a, b]) {
    assert.equal(p.last('error')?.message, 'Der Gastgeber hat die Sitzung beendet');
    assert.equal(p.sent[p.sent.length - 1].t, 'left');
  }
  assert.equal(lobby.openSessions().length, 0);
  assert.deepEqual(hosting, [true, false], 'the game listener opens with the first session and closes with the last');
  a.say({ t: 'race', race: 1 });   // no longer in a room: nothing happens
  assert.equal(a.sent[a.sent.length - 1].t, 'left');

  // the server modes: every player is local, the session passes to the next member as before
  const h = player(lobby, 'local', 'H'), c = player(lobby, 'local', 'C');
  h.say({ t: 'create', name: 'T', maxPlayers: 3, setup: RANDOM });
  c.say({ t: 'join', room: h.last('room')!.room.id });
  h.say({ t: 'leave' });
  assert.equal(c.last('room')?.room.host, 'C');
  assert.equal(c.last('error'), undefined);
});

test('direct play: a desktop host leaving a running game ends it for the remote players; in the server modes the others play on', {}, () => {
  const start = (lobby: Lobby, host: FakeWs, guests: FakeWs[]) => {
    host.say({ t: 'create', name: 'S', maxPlayers: 3, setup: RANDOM });
    const id = host.last('room')!.room.id;
    for (const g of guests) g.say({ t: 'join', room: id });
    [host, ...guests].forEach((p, i) => p.say({ t: 'race', race: i }));
    host.say({ t: 'start' });
    for (const p of [host, ...guests]) assert.equal(p.last('start')?.t, 'start');
    return lobby;
  };
  const desk = new Lobby();
  const host = player(desk, 'local', 'Host', GOG), a = player(desk, 'remote', 'A', GOG), b = player(desk, 'remote', 'B', GOG);
  start(desk, host, [a, b]);
  a.say({ t: 'leave' });
  assert.equal(host.last('gone')?.slot, 1, 'a remote player leaving is announced; the game goes on');
  assert.equal(b.last('gone')?.slot, 1);
  host.say({ t: 'leave' });
  assert.equal(b.closedWith, 1000, 'the host leaving closes the others\' connections');
  assert.equal(b.sent.filter(m => m.t === 'gone').length, 1, 'no gone for the host: the session is over');
  assert.equal(desk.openSessions().length, 0);

  const srv = new Lobby();
  const h = player(srv, 'local', 'H'), c = player(srv, 'local', 'C');
  start(srv, h, [c]);
  h.say({ t: 'leave' });
  assert.equal(c.last('gone')?.slot, 0, 'the server modes: the host is one player among others');
  assert.equal(c.closedWith, 0);
});

test('direct play: joining through the pass-through, over the game listener', {}, async () => {
  const lobby = new Lobby();
  const port = await freePort();
  const listener = new GameListener(lobby, port);
  lobby.onHosting = on => { if (on) void listener.open(); else listener.close(); };
  try {
    const host = player(lobby, 'local', 'Host', GOG);
    host.say({ t: 'create', name: 'Netz', maxPlayers: 3, setup: RANDOM });
    await until(() => listener.port !== null);
    assert.equal(listener.port, port);

    // the page's own socket: messages sent before the host answers wait
    const page = new FakeWs();
    passThrough(page as never, `127.0.0.1:${port}`);
    page.hello('Gast', GOG);
    page.say({ t: 'list' });
    await until(() => page.sent.some(m => m.t === 'rooms'));
    assert.equal(page.sent[0].t, 'welcome', 'the host\'s lobby greets the page');
    const room = page.last('rooms')!.rooms[0];
    assert.equal(room.name, 'Netz');
    page.say({ t: 'join', room: room.id });
    await until(() => host.last('room')?.room.players.length === 2);
    await until(() => page.last('room') !== undefined);
    assert.equal(page.last('room')!.you, 1);
    page.say({ t: 'create', name: 'Nein', maxPlayers: 2, setup: RANDOM });
    await until(() => page.last('error') !== undefined);
    assert.equal(page.last('error')!.message, 'Hier kann nur der Gastgeber Sitzungen eröffnen');

    // another page with other data is refused by the host
    const other = new FakeWs();
    passThrough(other as never, `127.0.0.1:${port}`);
    other.hello('Anders', PATCHED);
    other.say({ t: 'join', room: room.id });
    await until(() => other.last('error') !== undefined);
    assert.equal(other.last('error')!.code, 'data');

    // another build: the host refuses and closes, the page learns why and is closed too
    const old = new FakeWs();
    passThrough(old as never, `127.0.0.1:${port}`);
    old.say({ t: 'hello', name: 'Alt', version: '0.0.1', proto: PROTOCOL_VERSION });
    await until(() => old.closedWith !== 0);
    assert.equal(old.last('error')?.code, 'version');

    // the page leaving closes its connection to the host: its seat is free again
    other.close();
    page.close();
    await until(() => host.last('room')?.room.players.length === 1);

    // a web page cannot join (browsers send an Origin), plain HTTP gets nothing
    const reply = await new Promise<string>(resolve => {
      const sock = connect(port, '127.0.0.1');
      let got = '';
      sock.on('data', d => { got += new TextDecoder().decode(d); });
      sock.on('close', () => resolve(got));
      sock.write(`GET /ws HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\nOrigin: http://evil.example\r\n\r\n`);
    });
    assert.ok(reply.startsWith('HTTP/1.1 403'), reply);
    assert.equal((await fetch(`http://127.0.0.1:${port}/`)).status, 404);
    assert.equal((await fetch(`http://127.0.0.1:${port}/api/info`)).status, 404);

    // a second page joins, then the host leaves: the session ends and the listener closes
    const late = new FakeWs();
    passThrough(late as never, `127.0.0.1:${port}`);
    late.hello('Spät', GOG);
    late.say({ t: 'join', room: room.id });
    await until(() => late.last('room') !== undefined);
    host.say({ t: 'leave' });
    await until(() => late.sent.some(m => m.t === 'left'));
    assert.equal(late.last('error')?.message, 'Der Gastgeber hat die Sitzung beendet');
    assert.equal(listener.port, null);
    late.close();
  } finally {
    listener.close();
  }
});

test('direct play: a host that cannot be reached, or a bad address, gives the page a connect error', {}, async () => {
  const closed = new FakeWs();
  passThrough(closed as never, `127.0.0.1:${await freePort()}`);
  await until(() => closed.closedWith !== 0);
  assert.equal(closed.last('error')?.code, 'connect');
  assert.equal(closed.last('error')?.message, 'Der Gastgeber ist nicht erreichbar');

  // an address that never answers (or whose network is unreachable here): the dial timeout
  const t0 = Date.now();
  const silent = new FakeWs();
  passThrough(silent as never, '10.255.255.1:41999', { timeoutMs: 300 });
  await until(() => silent.closedWith !== 0, 3000);
  assert.equal(silent.last('error')?.code, 'connect');
  assert.ok(Date.now() - t0 < 2000);

  const bad = new FakeWs();
  passThrough(bad as never, 'http://example.org/x');
  assert.equal(bad.last('error')?.message, 'Ungültige Adresse');
  assert.ok(bad.closedWith !== 0);
});

test('direct play: LAN discovery finds a host on this PC with its sessions; answers stay small and junk is ignored', {}, async () => {
  const lobby = new Lobby();
  const port = await freePort();
  const listener = new GameListener(lobby, port);
  lobby.onHosting = on => { if (on) void listener.open(); else listener.close(); };
  try {
    assert.deepEqual(await lanQuery({ port, targets: ['127.0.0.1'], ms: 200 }), [], 'nobody hosts yet');
    const host = player(lobby, 'local', 'Host', GOG);
    host.say({ t: 'create', name: 'LAN-Spiel', maxPlayers: 3, setup: RANDOM, password: 'pw' });
    await until(() => listener.port !== null);
    await sleep(50);
    const hosts = await lanQuery({ port, targets: ['127.0.0.1'], ms: 300 });
    assert.equal(hosts.length, 1);
    assert.equal(hosts[0].address, '127.0.0.1');
    assert.equal(hosts[0].port, port);
    assert.equal(hosts[0].version, BUILD_VERSION);
    assert.equal(hosts[0].proto, PROTOCOL_VERSION);
    assert.deepEqual(hosts[0].rooms.map(r => [r.name, r.locked, r.data]), [['LAN-Spiel', true, GOG.base]]);
    assert.ok(!JSON.stringify(hosts).includes('pw'), 'the password never leaves the host');
  } finally {
    listener.close();
  }

  const room = (i: number): RoomInfo => ({
    id: `r${i}`, name: `Sitzung mit einem langen Namen ${i}`, host: 'Gastgeber', maxPlayers: 3, started: false, locked: false,
    computer: [true, false, true], setup: RANDOM, data: GOG.base, players: [{ slot: 0, name: 'Gastgeber', race: 1 }],
  });
  const answer = lanAnswer(41999, Array.from({ length: 12 }, (_, i) => room(i)));
  assert.ok(new TextEncoder().encode(answer).length <= 1200);
  const read = readLanAnswer(new TextEncoder().encode(answer), '192.168.1.9')!;
  assert.ok(read.rooms.length >= 3 && read.rooms.length < 12, `${read.rooms.length} rooms fit`);
  assert.equal(read.address, '192.168.1.9');
  for (const junk of ['nope', '{"oan":"lan"}', '{"oan":"lan","proto":1,"version":"x","port":0}', '[1,2]'])
    assert.equal(readLanAnswer(new TextEncoder().encode(junk), '1.2.3.4'), null, junk);
  // one host answering under two addresses is listed once (here: two answers of the same id)
  assert.equal(read.id, readLanAnswer(new TextEncoder().encode(lanAnswer(5, [])), '10.0.0.2')!.id);
  const forged = readLanAnswer(new TextEncoder().encode(JSON.stringify({ oan: 'lan', proto: 1, version: 'x', port: 5, address: '8.8.8.8', rooms: [{ id: 1 }, room(1)] })), '192.168.1.9')!;
  assert.equal(forged.address, '192.168.1.9', 'the address comes from the datagram, never from a field');
  assert.equal(forged.rooms.length, 1, 'entries that are no sessions are dropped');
});
