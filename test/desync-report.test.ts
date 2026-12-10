// Desync reports (src/net/desync-report.ts): what lockstep records, and the comparison of two
// players' reports.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../src/engine/world.ts';
import { Lockstep } from '../src/net/lockstep.ts';
import { HASH_INTERVAL, type ClientMsg, type ServerMsg } from '../src/net/protocol.ts';
import type { Terrain } from '../src/world/terrain.ts';
import { compareReports, SNAPSHOT_AFTER, type DesyncReport } from '../src/net/desync-report.ts';

function flatTerrain(bits: number): Terrain {
  const n = 1 << bits;
  return { sizeBits: bits, size: n, height: new Uint16Array(n * n).fill(128), cls: new Uint8Array(n * n), tile: new Uint8Array(n * n) };
}
const units = [
  { cls: 0, group: 0, type: 9, owner: 1, x: 5, y: 5, z: 0 },
  { cls: 0, group: 0, type: 9, owner: 1, x: 6, y: 5, z: 0 },
  { cls: 0, group: 1, type: 9, owner: 2, x: 40, y: 40, z: 0 },
];

/** two players joined by a relay that plays the server: echoes batches, compares hashes */
function pair(): Lockstep[] {
  const ls: Lockstep[] = [];
  const hashes = new Map<number, Map<number, number>>();
  const send = (slot: number) => (m: ClientMsg) => {
    if (m.t === 'cmds') for (const l of ls) l.receive({ t: 'cmds', slot, tick: m.tick, cmds: m.cmds } as ServerMsg);
    if (m.t === 'hash') {
      const at = hashes.get(m.tick) ?? new Map<number, number>();
      at.set(slot, m.hash); hashes.set(m.tick, at);
      if (at.size === 2 && new Set(at.values()).size > 1) for (const l of ls) l.receive({ t: 'desync', tick: m.tick, hashes: Object.fromEntries(at) });
    }
  };
  for (let s = 0; s < 2; s++) ls.push(new Lockstep(new World(flatTerrain(6), units), s, 2, send(s), [1, 2]));
  return ls;
}
const run = (ls: Lockstep[], until: number, each: (l: Lockstep) => void = () => {}) => {
  for (let guard = 0; guard < 100_000 && ls.some(l => l.world.tick < until); guard++) for (const l of ls) if (l.world.tick < until) { each(l); l.step(); }
};
const meta = (l: Lockstep) => ({ build: 'test', edition: 'classic', data: null, engine: 'node', created: '2026-12-11', slot: l.slot, slotRaces: [1, 2], start: { seed: 1 } });

test('desync report: two healthy players compare as identical', {}, () => {
  const ls = pair();
  run(ls, 300, l => { if (l.world.tick === 20 + 7 * l.slot) l.issue({ type: 'move', player: 0, ids: [1], x: 9 + l.slot, y: 9 }); });
  assert.equal(ls[0].log.first, null);
  const [a, b] = ls.map(l => l.log.report(meta(l), l.world));
  assert.equal(a.batches.length, 2, 'both orders are in both logs');
  assert.deepEqual(a.batches, b.batches);
  const text = compareReports(a, b).join('\n');
  assert.match(text, /commands: identical up to tick 300/);
  assert.match(text, /checkpoints: no differing hash/);
  assert.match(text, /snapshots \(tick 300\): identical/);
});

test('desync report: one player draws an extra random number; the reports name the first bad checkpoint, its parts and the snapshot fields, at an agreed tick', {}, () => {
  const ls = pair();
  run(ls, 50);
  ls[1].world.rand.next();   // the divergence
  run(ls, 400);
  const first = ls[0].log.first!;
  assert.ok(first, 'the relay reported the desync');
  assert.equal(first.tick, Math.ceil(51 / HASH_INTERVAL) * HASH_INTERVAL, 'the first checkpoint after the divergence');
  for (const l of ls) assert.deepEqual(l.log.snapshot && [l.log.snapshot.tick, l.log.snapshot.at], [first.tick + SNAPSHOT_AFTER, 'agreed']);
  // later desync messages repeat for later checkpoints; the anchor stays the first
  assert.ok((ls[0].desync?.tick ?? 0) > first.tick);
  const [a, b] = ls.map(l => l.log.report(meta(l), l.world)) as [DesyncReport, DesyncReport];
  const text = compareReports(a, b).join('\n');
  assert.match(text, /commands: identical/);
  assert.match(text, new RegExp(`FIRST DIFFERENT HASH at tick ${first.tick} \\(last equal: ${first.tick - HASH_INTERVAL}\\); differing parts: rand`));
  assert.match(text, new RegExp(`snapshots \\(tick ${first.tick + SNAPSHOT_AFTER}, agreed\\): \\d+ differing fields; by part: [^\\n]*rand 1`));
  assert.ok(!JSON.stringify(a).includes('"name"'), 'no player names in a report');
});

test('desync report: a game that stops before the agreed tick still gives a report, its snapshot marked as taken now; snapshots of different ticks are not compared', {}, () => {
  const ls = pair();
  run(ls, 50);
  ls[1].world.rand.next();
  run(ls, 130);   // the desync at 80, the agreed tick 180 never comes
  const [a, b] = ls.map(l => l.log.report(meta(l), l.world));
  assert.equal(a.snapshot?.at, 'now');
  assert.equal(a.snapshot?.tick, 130);
  const text = compareReports(a, { ...b, snapshot: { ...b.snapshot!, tick: 131 } }).join('\n');
  assert.match(text, /taken at different ticks .*not compared field by field/);
});
