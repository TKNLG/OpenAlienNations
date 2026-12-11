// Resync (docs/architecture/multiplayer.md "Resync"): after a desync the server stops every player
// at one tick, the source (most others agree with it) sends its world, and everyone rebuilds the
// world from it. Real lockstep clients through the real lobby; messages arrive in order, later.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../src/engine/world.ts';
import { Lockstep } from '../src/net/lockstep.ts';
import { Lobby, type LobbyLimits } from '../src/server/lobby.ts';
import { HASH_INTERVAL, type ClientMsg, type ServerMsg } from '../src/net/protocol.ts';
import { BUILD_VERSION, PROTOCOL_VERSION } from '../src/net/version.ts';
import { compareReports } from '../src/net/desync-report.ts';
import { packState, unpackState, STATE_PART } from '../src/net/state-pack.ts';
import { CLASS_PATH, type Terrain } from '../src/world/terrain.ts';

function flatTerrain(bits: number): Terrain {
  const n = 1 << bits;
  return { sizeBits: bits, size: n, height: new Uint16Array(n * n).fill(128), cls: new Uint8Array(n * n), tile: new Uint8Array(n * n) };
}
const units = [
  { cls: 0, group: 0, type: 9, owner: 1, x: 5, y: 5, z: 0 },
  { cls: 0, group: 0, type: 9, owner: 1, x: 6, y: 5, z: 0 },
  { cls: 0, group: 1, type: 9, owner: 2, x: 40, y: 40, z: 0 },
];
const FAST: Partial<LobbyLimits> = { messagesPerSecond: 1e9, burst: 1e9 };

/** a player: its lobby connection (what the server sends waits in `inbox`) and its lockstep;
 *  `block` drops some of its messages on the way to the server */
class Peer {
  inbox: ServerMsg[] = [];
  heard: ServerMsg[] = [];
  ls!: Lockstep;
  live = true;
  block: (m: ClientMsg) => boolean = () => false;
  readonly ws = {
    lastSeen: Date.now(),
    onMessage: (_: string) => {},
    onClose: () => {},
    send: (t: string) => { this.inbox.push(JSON.parse(t) as ServerMsg); },
    close: () => { if (!this.live) return; this.live = false; this.ws.onClose(); },
    ping: () => {},
  };
  say(m: ClientMsg): void { if (this.live && !this.block(m)) this.ws.onMessage(JSON.stringify(m)); }
  drain(): void { for (const m of this.inbox.splice(0)) { this.heard.push(m); this.ls?.receive(m); } }
}

/** `n` players in a started game, each world built as main.ts does: the untouched terrain kept */
function game(n: number, limits: Partial<LobbyLimits> = {}): { peers: Peer[]; lobby: Lobby } {
  const lobby = new Lobby({ ...FAST, ...limits });
  const peers = Array.from({ length: n }, () => new Peer());
  peers.forEach((p, i) => { lobby.connect(p.ws as never, `10.0.0.${i + 1}`); p.say({ t: 'hello', name: `P${i}`, version: BUILD_VERSION, proto: PROTOCOL_VERSION }); });
  peers[0].say({ t: 'create', name: 'g', maxPlayers: n, setup: { mode: 'mission', campaign: 'c', mission: 0 } });
  const room = (peers[0].inbox.find(m => m.t === 'room') as Extract<ServerMsg, { t: 'room' }>).room.id;
  for (const p of peers.slice(1)) p.say({ t: 'join', room });
  peers[0].say({ t: 'start' });
  const races = [1, 2, 0].slice(0, n);
  for (const p of peers) {
    const start = p.inbox.find(m => m.t === 'start') as Extract<ServerMsg, { t: 'start' }>;
    p.inbox.length = 0;
    const t = flatTerrain(6);
    const pristine = { height: t.height.slice(), cls: t.cls.slice(), tile: t.tile.slice() };
    p.ls = new Lockstep(new World(t, units), start.you, n, m => p.say(m), races, {
      restore: snap => World.restore({ ...t, height: pristine.height.slice(), cls: pristine.cls.slice(), tile: pristine.tile.slice() }, snap),
    });
  }
  return { peers, lobby };
}

/** run every live player up to `until` or until `stop` holds (packing and unpacking are async:
 *  wait when nobody moves) */
async function run(peers: Peer[], until: number, each: (p: Peer) => void = () => {}, stop: () => boolean = () => false): Promise<void> {
  for (let guard = 0; guard < 400_000; guard++) {
    const live = peers.filter(p => p.live);
    if (live.every(p => p.ls.world.tick >= until) || stop()) return;
    let moved = false;
    for (const p of live) {
      p.drain();
      if (p.ls.world.tick >= until) continue;
      each(p);
      if (p.ls.step()) moved = true;
    }
    if (!moved) await new Promise(r => setTimeout(r, 1));
  }
  throw new Error(`stuck: ${peers.map(p => `${p.ls.world.tick}${p.ls.holding ? ' holding' : ''}`).join(', ')}`);
}
const closeAll = (peers: Peer[]) => { for (const p of peers) p.ws.close(); };
const msgs = <T extends ServerMsg['t']>(p: Peer, t: T) => p.heard.filter(m => m.t === t) as Extract<ServerMsg, { t: T }>[];
const meta = (l: Lockstep) => ({ build: 'test', edition: 'classic', data: null, engine: 'node', created: '2026-12-11', slot: l.slot, slotRaces: [1, 2], start: {} });

test('state pack: a world text survives packing into parts of at most STATE_PART characters', {}, async () => {
  const text = JSON.stringify({ snap: new World(flatTerrain(6), units).snapshot(), pad: Array.from({ length: 40_000 }, (_, i) => (i * 2654435761) >>> 0) });
  const parts = await packState(text);
  assert.ok(parts.length > 1 && parts.every(p => p.length <= STATE_PART), `${parts.length} parts`);
  assert.equal(await unpackState(parts), text);
  await assert.rejects(unpackState(['bm90IGd6aXA=']), 'not gzip');
});

test('resync: two players drift apart; both stop at one tick, take slot 0\'s world, and agree from then on', {}, async () => {
  const { peers } = game(2);
  await run(peers, 50);
  peers[1].ls.world.rand.next();   // the divergence
  await run(peers, 600, p => { if (p.ls.world.tick === 300 + 9 * p.ls.slot) p.ls.issue({ type: 'move', player: 0, ids: [1], x: 9 + p.ls.slot, y: 9 }); });
  const [a, b] = peers;
  const d = msgs(a, 'desync');
  assert.equal(d.length, 1, 'one desync, no more after the resync');
  assert.equal(d[0].tick, Math.ceil(51 / HASH_INTERVAL) * HASH_INTERVAL);
  assert.equal(d[0].resync, 'now');
  const r = msgs(a, 'resync');
  assert.equal(r.length, 1);
  assert.equal(r[0].from, 0, 'a tie goes to the lowest slot');
  assert.ok(r[0].tick >= d[0].tick && r[0].tick < d[0].tick + 20, `stop tick ${r[0].tick}`);
  assert.ok(msgs(b, 'state').length >= 1 && msgs(a, 'state').length === 0, 'the source\'s world goes to the others only');
  for (const p of peers) assert.equal(p.ls.resyncs, 1);
  assert.equal(a.ls.world.hash(), b.ls.world.hash());
  assert.deepEqual(a.ls.world.snapshot(), b.ls.world.snapshot());
  assert.equal(a.ls.desync, null, 'the warning is cleared');
  // the reports: both took their own world at the stop tick, before it was replaced
  const [ra, rb] = peers.map(p => p.ls.log.report(meta(p.ls), p.ls.world));
  for (const rep of [ra, rb]) assert.deepEqual(rep.snapshot && [rep.snapshot.tick, rep.snapshot.at], [r[0].tick, 'agreed']);
  assert.deepEqual(ra.resyncs, [{ tick: r[0].tick, from: 0 }]);
  const text = compareReports(ra, rb).join('\n');
  assert.match(text, new RegExp(`snapshots \\(tick ${r[0].tick}, agreed\\): \\d+ differing fields; by part: [^\\n]*rand 1`));
  assert.match(text, /resyncs \(A\): after tick \d+ from slot 0/);
  closeAll(peers);
});

test('resync: ground the diverged world changed is undone (the new world stands on the untouched terrain)', {}, async () => {
  const { peers } = game(2);
  await run(peers, 30);
  // player 1's world paves a cell nobody else's does (a worn path, units-and-jobs.md 4.5)
  const w1 = peers[1].ls.world, u = w1.entities.find(e => e.owner === 1)!;
  let paved = -1;
  const cell = 20 * w1.terrain.size + 20;
  for (let k = 0; k < 500 && paved < 0; k++) { w1.wearPath(u, 20, 20); if (w1.terrain.cls[cell] === CLASS_PATH) paved = cell; }
  assert.ok(paved >= 0, 'the cell was paved');
  await run(peers, 400);
  for (const p of peers) assert.equal(p.ls.resyncs, 1);
  const [a, b] = peers.map(p => p.ls.world);
  assert.notEqual(b.terrain.cls[paved], CLASS_PATH, 'the paved cell is gone with the world that paved it');
  assert.deepEqual([...a.terrain.cls], [...b.terrain.cls]);
  assert.deepEqual([...a.terrain.tile], [...b.terrain.tile]);
  assert.deepEqual([...a.terrain.height], [...b.terrain.height]);
  assert.equal(a.hash(), b.hash());
  assert.equal(msgs(peers[0], 'desync').length, 1);
  closeAll(peers);
});

test('resync: of three players the two that agree win; the third takes their world', {}, async () => {
  const { peers } = game(3);
  await run(peers, 50);
  peers[0].ls.world.rand.next();   // slot 0 parts from slots 1 and 2
  await run(peers, 500);
  const r = msgs(peers[2], 'resync');
  assert.equal(r.length, 1);
  assert.equal(r[0].from, 1, 'the lowest slot of the larger group');
  const hashes = peers.map(p => p.ls.world.hash());
  assert.equal(new Set(hashes).size, 1, `hashes ${hashes}`);
  for (const p of peers) assert.equal(p.ls.resyncs, 1);
  closeAll(peers);
});

test('resync: when the source leaves before sending, another player sends its world', {}, async () => {
  const { peers } = game(3);
  await run(peers, 50);
  peers[0].ls.world.rand.next();
  // slot 1 (the source) never gets its world out and drops off when told to send
  peers[1].block = m => m.t === 'state';
  await run(peers, 400, p => { if (p === peers[1] && msgs(p, 'resync').length) p.ws.close(); });
  const r = msgs(peers[2], 'resync');
  assert.deepEqual(r.map(x => x.from), [1, 0], 'slot 0 took over');
  assert.equal(r[0].tick, r[1].tick, 'at the same stop tick');
  assert.equal(peers[0].ls.world.hash(), peers[2].ls.world.hash());
  closeAll(peers);
});

test('resync: a source that sends nothing in time is called off; everyone goes on with its own world, nobody can be dropped meanwhile', {}, async () => {
  const { peers } = game(2, { resyncMs: 150, dropMs: 0, dropFirstMs: 0, resyncMax: 1 });
  await run(peers, 50);
  peers[1].ls.world.rand.next();
  peers[0].block = m => m.t === 'state';
  let asked = 0;
  await run(peers, 160, p => {
    // the held player is not dropped by the one waiting for its commands (asked only while the
    // resync is under way: the call-off has not reached player 0 yet)
    if (p === peers[0] && peers[1].ls.holding && !msgs(p, 'resync').some(m => m.from < 0)) { p.say({ t: 'drop', slot: 1 }); asked++; }
  });
  assert.ok(asked > 0 && peers[1].live, `not dropped during the resync (asked ${asked} times)`);
  await run(peers, 400);
  const r = msgs(peers[1], 'resync');
  assert.deepEqual(r.map(x => x.from), [0, -1], 'called off');
  assert.equal(peers[1].ls.resyncs, 0);
  assert.notEqual(peers[0].ls.world.hash(), peers[1].ls.world.hash(), 'still apart');
  // the next checkpoints find it again; the game's one resync is used: a plain warning
  const later = msgs(peers[1], 'desync').slice(1);
  assert.ok(later.length > 0 && later.every(m => m.resync === undefined));
  closeAll(peers);
});

test('resync: a second drift soon after the first waits for the gap; past the game\'s limit only the warning remains', {}, async () => {
  const { peers } = game(2, { resyncGap: 200, resyncMax: 2 });
  await run(peers, 50);
  peers[1].ls.world.rand.next();
  await run(peers, 150);
  assert.equal(peers[0].ls.resyncs, 1);
  peers[1].ls.world.rand.next();   // again, too soon for another resync
  await run(peers, 700);
  const d = msgs(peers[0], 'desync').map(m => m.resync);
  assert.equal(d[0], 'now');
  assert.ok(d.includes('later'), `checkpoints inside the gap: ${d}`);
  assert.equal(peers[0].ls.resyncs, 2, 'the second came after the gap');
  assert.equal(peers[0].ls.world.hash(), peers[1].ls.world.hash());
  peers[0].ls.world.rand.next();   // a third time: the limit is reached
  await run(peers, 1000);
  assert.equal(peers[0].ls.resyncs, 2);
  assert.equal(msgs(peers[0], 'desync').at(-1)!.resync, undefined);
  assert.notEqual(peers[0].ls.world.hash(), peers[1].ls.world.hash());
  closeAll(peers);
});

test('resync: the server takes the parts only from the source and in order; anything else calls it off', {}, async () => {
  const { peers } = game(2);
  await run(peers, 50);
  peers[1].ls.world.rand.next();
  peers[0].block = m => m.t === 'state';   // the source's own parts are held back
  await run(peers, 1000, () => {}, () => peers[1].ls.holding);
  const r = msgs(peers[1], 'resync')[0];
  assert.ok(r && peers[1].ls.holding, 'player 1 waits for the world');
  peers[1].say({ t: 'state', id: r.id, part: 0, parts: 1, data: 'x' });   // not the source
  peers[0].drain();
  assert.equal(msgs(peers[0], 'state').length, 0, 'not relayed');
  peers[0].block = () => false;
  peers[0].say({ t: 'state', id: r.id, part: 1, parts: 2, data: 'x' });   // out of order
  peers[1].drain();
  assert.equal(msgs(peers[1], 'resync').at(-1)!.from, -1, 'called off');
  assert.ok(!peers[1].ls.holding);
  closeAll(peers);
});

test('resync: a world in several parts arrives whole', {}, async () => {
  const { peers } = game(2);
  // the source's one part is cut into three on its way (a large world takes several)
  const src = peers[0], say = src.say.bind(src);
  src.say = m => {
    if (m.t !== 'state' || m.parts !== 1) { say(m); return; }
    const size = Math.ceil(m.data.length / 3);
    for (let i = 0; i < 3; i++) say({ ...m, part: i, parts: 3, data: m.data.slice(i * size, (i + 1) * size) });
  };
  await run(peers, 50);
  peers[1].ls.world.rand.next();
  await run(peers, 400);
  assert.deepEqual(msgs(peers[1], 'state').map(m => `${m.part}/${m.parts}`), ['0/3', '1/3', '2/3']);
  for (const p of peers) assert.equal(p.ls.resyncs, 1);
  assert.equal(peers[0].ls.world.hash(), peers[1].ls.world.hash());
  closeAll(peers);
});

/** three connections in a started game, without lockstep: the test sends their messages */
function bare(limits: Partial<LobbyLimits>): Peer[] {
  const lobby = new Lobby({ ...FAST, ...limits });
  const peers = [new Peer(), new Peer(), new Peer()];
  peers.forEach((p, i) => { lobby.connect(p.ws as never, `10.0.1.${i + 1}`); p.say({ t: 'hello', name: `P${i}`, version: BUILD_VERSION, proto: PROTOCOL_VERSION }); });
  peers[0].say({ t: 'create', name: 'g', maxPlayers: 3, setup: { mode: 'mission', campaign: 'c', mission: 0 } });
  const room = (peers[0].inbox.find(m => m.t === 'room') as Extract<ServerMsg, { t: 'room' }>).room.id;
  for (const p of peers.slice(1)) p.say({ t: 'join', room });
  peers[0].say({ t: 'start' });
  for (const p of peers) p.drain();
  return peers;
}
const batches = (p: Peer, from: number, to: number) => { for (let t = from; t <= to; t++) p.say({ t: 'cmds', tick: t, cmds: [] }); };

test('resync: a player held at the stop tick cannot be dropped; one stalled before it can', {}, () => {
  const [a, b, c] = bare({ dropMs: 0, dropFirstMs: 0 });
  batches(a, 4, 10); batches(b, 4, 7); batches(c, 4, 10);
  a.say({ t: 'hash', tick: 4, hash: 1 }); b.say({ t: 'hash', tick: 4, hash: 1 }); c.say({ t: 'hash', tick: 4, hash: 2 });
  a.drain();
  assert.deepEqual(msgs(a, 'resync').map(m => [m.tick, m.from]), [[10, 0]], 'stop at the newest batch, slot 0 sends');
  a.say({ t: 'drop', slot: 1 });   // b stalled before the stop tick: it holds everyone up
  assert.equal(b.live, false, 'dropped');
  batches(a, 11, 12);   // the source went on after sending
  a.say({ t: 'drop', slot: 2 });   // c sent up to the stop tick and waits for the world
  assert.equal(c.live, true, 'not dropped while held');
  closeAll([a, b, c]);
});

test('resync: a checkpoint that waited only for a player who left is compared without it', {}, () => {
  const [a, b, c] = bare({});
  batches(a, 4, 10); batches(b, 4, 10); batches(c, 4, 6);
  a.say({ t: 'hash', tick: 4, hash: 7 }); b.say({ t: 'hash', tick: 4, hash: 8 });
  c.ws.close();
  a.drain();
  const d = msgs(a, 'desync');
  assert.deepEqual(d.map(m => m.hashes), [{ 0: 7, 1: 8 }], 'compared when c left; its slot not in it');
  assert.equal(msgs(a, 'resync')[0]?.from, 0);
  closeAll([a, b, c]);
});
