// Desync reports (docs/architecture/multiplayer.md "Leaving, lost connections, desyncs";
// desktop-client.md 5.6). Lockstep records what each tick received and the state at each
// hash checkpoint; after the server's first desync message every player takes a world snapshot
// at the same agreed tick: the tick the first resync stops at (before the world is replaced),
// or without a resync SNAPSHOT_AFTER ticks after the desync. Two players' reports, compared with `compareReports`
// (tools/desync-diff.ts), show where the games parted: a command that differs, the first
// checkpoint whose hash differs and the parts of the world behind it, and the fields that
// differ in the snapshots.
//
// Reports carry no player names: slots and races only (they may be posted publicly).

import type { Command, World, WorldSnapshot } from '../engine/world.ts';

export const REPORT_FORMAT = 'oan-desync';
/** without a resync the agreed snapshot is taken this many ticks after the first diverging
 *  checkpoint: the same tick for every player, and still ahead of all of them when the server's
 *  message arrives (lockstep keeps them within a few ticks of each other) */
export const SNAPSHOT_AFTER = 100;
const MAX_BATCHES = 200_000;
const MAX_CHECKPOINTS = 20_000;

/** a hash checkpoint: the hash the server compared, and its parts (`World.digests`) */
export interface Checkpoint { tick: number; hash: number; parts: Record<string, number> }

export interface DesyncReport {
  format: typeof REPORT_FORMAT;
  v: 1;
  /** what tells the machines apart */
  build: string;
  edition: string;
  data: unknown;
  engine: string;
  created: string;
  /** this player's slot, and the race of every slot */
  slot: number;
  slotRaces: number[];
  /** the start (setup and seats without names) */
  start: unknown;
  /** the server's first desync message */
  desync: { tick: number; hashes: Record<number, number> } | null;
  checkpoints: Checkpoint[];
  /** [tick, slot, commands]: every batch with commands, as lockstep applied it */
  batches: [number, number, Command[]][];
  /** the log hit its size limit; later batches are missing */
  truncated: boolean;
  /** 'agreed': at the first resync's tick, before the world was replaced, or without one at the
   *  desync tick + SNAPSHOT_AFTER (comparable between players); 'now': the game never got there
   *  (it stopped) or was past it, taken when the report was made */
  snapshot: { tick: number; at: 'agreed' | 'now'; world: WorldSnapshot } | null;
  /** the resyncs: the tick each stopped at and the slot whose world everyone took (absent in
   *  reports of builds without resyncs) */
  resyncs?: { tick: number; from: number }[];
}

/** what the page adds to the log (the machine and the start) */
export type ReportMeta = Pick<DesyncReport, 'build' | 'edition' | 'data' | 'engine' | 'created' | 'slot' | 'slotRaces' | 'start'>;

/** what lockstep records during a network game */
export class NetLog {
  readonly batches: [number, number, Command[]][] = [];
  readonly checkpoints: Checkpoint[] = [];
  truncated = false;
  first: { tick: number; hashes: Record<number, number> } | null = null;
  snapshot: DesyncReport['snapshot'] = null;
  readonly resyncs: { tick: number; from: number }[] = [];
  /** the tick of the agreed snapshot (set by the first desync, moved to the first resync's) */
  private agreed = Infinity;

  /** a slot's batch as lockstep applies it at `tick` */
  applied(tick: number, slot: number, cmds: Command[]): void {
    if (!cmds.length) return;
    if (this.batches.length >= MAX_BATCHES) { this.truncated = true; return; }
    this.batches.push([tick, slot, JSON.parse(JSON.stringify(cmds)) as Command[]]);
  }

  /** after each step; `hash` at a checkpoint (the one sent to the server), else null */
  stepped(w: World, hash: number | null): void {
    if (hash !== null && this.checkpoints.length < MAX_CHECKPOINTS) this.checkpoints.push({ tick: w.tick, hash, parts: w.digests() });
    if (this.first && !this.snapshot && w.tick >= this.agreed) {
      this.snapshot = { tick: w.tick, at: w.tick === this.agreed ? 'agreed' : 'now', world: w.snapshot() };
    }
  }

  /** the server's desync message: only the first counts (it repeats for later checkpoints) */
  desync(m: { tick: number; hashes: Record<number, number> }, w: World): void {
    if (this.first) return;
    this.first = { tick: m.tick, hashes: { ...m.hashes } };
    this.agreed = m.tick + SNAPSHOT_AFTER;
    // already past the agreed tick (should not happen): the snapshot now, marked as such
    if (w.tick > this.agreed) this.snapshot = { tick: w.tick, at: 'now', world: w.snapshot() };
  }

  /** a resync stops every player after `tick`: the first one after the first desync moves the
   *  agreed snapshot there (the worlds are replaced right after it); a player already there
   *  takes it now */
  resync(tick: number, w: World): void {
    if (!this.first || this.snapshot || this.resyncs.length || tick > this.agreed) return;
    this.agreed = tick;
    if (w.tick === tick) this.snapshot = { tick, at: 'agreed', world: w.snapshot() };
  }

  /** a resync replaced the world after `tick` with slot `from`'s */
  resynced(tick: number, from: number): void { this.resyncs.push({ tick, from }); }

  /** the agreed snapshot (or the one taken instead) exists */
  get ready(): boolean { return this.snapshot !== null; }

  /** the report; without a snapshot yet, `w` gives one of its current tick */
  report(meta: ReportMeta, w: World | null): DesyncReport {
    const snapshot = this.snapshot ?? (w ? { tick: w.tick, at: 'now' as const, world: w.snapshot() } : null);
    return {
      format: REPORT_FORMAT, v: 1, ...meta,
      desync: this.first, checkpoints: this.checkpoints, batches: this.batches, truncated: this.truncated, snapshot,
      resyncs: this.resyncs,
    };
  }
}

// ---------------------------------------------------------------- comparing two reports

/** a readable comparison of two players' reports (tools/desync-diff.ts) */
export function compareReports(a: DesyncReport, b: DesyncReport, maxFields = 40): string[] {
  const out: string[] = [];
  const side = (label: string, f: (r: DesyncReport) => unknown) => {
    const x = JSON.stringify(f(a)), y = JSON.stringify(f(b));
    out.push(x === y ? `${label}: same (${x})` : `${label}: DIFFERENT\n  A: ${x}\n  B: ${y}`);
  };
  out.push(`A: slot ${a.slot}, created ${a.created}; B: slot ${b.slot}, created ${b.created}`);
  side('build', r => r.build);
  side('edition', r => r.edition);
  side('data fingerprints', r => r.data);
  side('browser engine', r => r.engine);
  side('start', r => [r.start, r.slotRaces]);
  if (a.desync) out.push(`desync reported at tick ${a.desync.tick}: ${JSON.stringify(a.desync.hashes)}`);
  for (const [n, r] of [['A', a], ['B', b]] as const) {
    if (r.resyncs?.length) out.push(`resyncs (${n}): ${r.resyncs.map(x => `after tick ${x.tick} from slot ${x.from}`).join(', ')}`);
  }

  // commands: both logs hold every batch applied up to their own last tick
  const lastTick = (r: DesyncReport) => Math.max(r.checkpoints.at(-1)?.tick ?? 0, r.snapshot?.tick ?? 0);
  const upTo = Math.min(lastTick(a), lastTick(b));
  const key = (e: [number, number, Command[]]) => `${e[0]}/${e[1]}`;
  const ba = new Map(a.batches.filter(e => e[0] <= upTo).map(e => [key(e), e])), bb = new Map(b.batches.filter(e => e[0] <= upTo).map(e => [key(e), e]));
  const keys = [...new Set([...ba.keys(), ...bb.keys()])].sort((x, y) => Number(x.split('/')[0]) - Number(y.split('/')[0]) || Number(x.split('/')[1]) - Number(y.split('/')[1]));
  const firstCmd = keys.find(k => JSON.stringify(ba.get(k)?.[2] ?? null) !== JSON.stringify(bb.get(k)?.[2] ?? null));
  if (a.truncated || b.truncated) out.push('commands: a log hit its size limit, compared as far as both go');
  out.push(firstCmd === undefined ? `commands: identical up to tick ${upTo} (${ba.size} batches with commands)`
    : `commands: FIRST DIFFERENCE at tick/slot ${firstCmd}\n  A: ${JSON.stringify(ba.get(firstCmd)?.[2] ?? null)}\n  B: ${JSON.stringify(bb.get(firstCmd)?.[2] ?? null)}`);

  // checkpoints: the first one whose hash differs, and which parts differ there
  const cb = new Map(b.checkpoints.map(c => [c.tick, c]));
  const bad = a.checkpoints.find(c => cb.has(c.tick) && cb.get(c.tick)!.hash !== c.hash);
  if (!bad) out.push(`checkpoints: no differing hash among ${a.checkpoints.filter(c => cb.has(c.tick)).length} common ones`);
  else {
    const o = cb.get(bad.tick)!;
    const parts = [...new Set([...Object.keys(bad.parts), ...Object.keys(o.parts)])].filter(p => bad.parts[p] !== o.parts[p]);
    const before = a.checkpoints.filter(c => c.tick < bad.tick && cb.get(c.tick)?.hash === c.hash).at(-1);
    out.push(`checkpoints: FIRST DIFFERENT HASH at tick ${bad.tick} (last equal: ${before ? before.tick : 'none'}); differing parts: ${parts.join(', ') || '(none: the hash covers something the parts do not)'}`);
    for (const p of parts) out.push(`  ${p}: A ${bad.parts[p]} / B ${o.parts[p]}`);
  }

  // snapshots: field by field, only when taken at the same tick
  if (!a.snapshot || !b.snapshot) out.push('snapshots: missing on one side');
  else if (a.snapshot.tick !== b.snapshot.tick) out.push(`snapshots: taken at different ticks (A ${a.snapshot.tick} ${a.snapshot.at}, B ${b.snapshot.tick} ${b.snapshot.at}): not compared field by field`);
  else {
    const diffs: string[] = [];
    let total = 0;
    const byTop = new Map<string, number>();
    diffValue(a.snapshot.world, b.snapshot.world, '', (path, x, y) => {
      total++;
      const top = path.replace(/^\./, '').split(/[.[]/)[0];
      byTop.set(top, (byTop.get(top) ?? 0) + 1);
      if (diffs.length < maxFields) diffs.push(`  ${path}: A ${short(x)} / B ${short(y)}`);
    });
    out.push(total === 0 ? `snapshots (tick ${a.snapshot.tick}): identical`
      : `snapshots (tick ${a.snapshot.tick}, ${a.snapshot.at}): ${total} differing fields; by part: ${[...byTop].sort((x, y) => y[1] - x[1]).map(([k, n]) => `${k} ${n}`).join(', ')}`);
    out.push(...diffs);
    if (total > diffs.length) out.push(`  ... ${total - diffs.length} more`);
  }
  return out;
}

const short = (v: unknown) => { const s = JSON.stringify(v); return s === undefined ? 'missing' : s.length > 80 ? `${s.slice(0, 77)}...` : s; };

/** calls `found` for every leaf where the two values differ; the objects (`entities`) are matched by id */
function diffValue(x: unknown, y: unknown, path: string, found: (path: string, x: unknown, y: unknown) => void): void {
  if (x === y) return;
  if (Array.isArray(x) && Array.isArray(y)) {
    const byId = path === '.entities' && x.every(e => e && typeof (e as { id?: unknown }).id === 'number');
    if (byId) {
      const mx = new Map(x.map(e => [(e as { id: number }).id, e])), my = new Map(y.map(e => [(e as { id: number }).id, e]));
      for (const id of new Set([...mx.keys(), ...my.keys()])) diffValue(mx.get(id), my.get(id), `${path}[id ${id}]`, found);
      return;
    }
    for (let i = 0; i < Math.max(x.length, y.length); i++) diffValue(x[i], y[i], `${path}[${i}]`, found);
    return;
  }
  if (x && y && typeof x === 'object' && typeof y === 'object' && !Array.isArray(x) && !Array.isArray(y)) {
    const ox = x as Record<string, unknown>, oy = y as Record<string, unknown>;
    for (const k of new Set([...Object.keys(ox), ...Object.keys(oy)])) diffValue(ox[k], oy[k], `${path}.${k}`, found);
    return;
  }
  found(path, x, y);
}
