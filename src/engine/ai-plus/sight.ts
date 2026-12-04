// The computer nations' knowledge of the map under the vision switch (`HumanRule.Vision`, docs/game/
// enhanced-edition.md 2.13 "Step 2, round 4"). The original keeps fog only as a display of the local
// player's race (fog-of-war.md 0, 9); under the switch the simulation keeps, per computer nation, what
// a player of that race would know, and the Enhanced computer player acts only on it.
//
// Per nation, updated at the end of every tick that is a multiple of SIGHT_EVERY and once when the
// computer players start (World): the cells in sight at that update (the discs of fog-of-war.md 2, 3,
// 3.1: own units on the map, own active buildings, foreign embassies with contact, foreign market-like
// buildings at peace), the cells ever explored (also the radius of completed own buildings), the known
// foreign towns (position, last tick in sight, the defence seen there), the foreign buildings seen, the
// first contact with each nation, the last sighting of each nation's units and the scouts' given-up
// goals. Everything is integer state; it is saved (World snapshot `sight`, version 32) and hashed
// only while the switch is set, so other worlds save and hash as before. The update reads the world
// and writes only this object (the benchmark uses one as a pure observer).

import type { World, Entity } from '../world.ts';
import { discOffsets } from '../territory.ts';

/** the knowledge is updated every this many ticks (an absolute cadence, so a restored world updates on the same ticks) */
export const SIGHT_EVERY = 50;
const SUB = 256;
const KIND_UNIT = 0, KIND_BUILDING = 1;
const EMBASSY = 42, MARKET = 48, SMALL_OUTPOST = 52, LARGE_OUTPOST = 53;
/** record flag 0x20: market-like (market, add-on harbour, fog-of-war.md 3.1) */
const FLAG_MARKET_LIKE = 0x20;
/** the defence seen at a town: armed units and outposts within this distance of its town hall (2.9) */
export const DEF_RADIUS = 40;
/** the defence seen counts for a main attack while the town hall was in sight within this many ticks */
export const DEF_FRESH = 6000;
/** scouting: given-up goals kept */
const BAD_MAX = 32;

/** a known foreign town: id, race, the town hall's cell, last tick in sight, the last tick its town hall's cell was in sight (-1 never) and the defence seen then (-1 unknown) */
export interface TownRecord { id: number; race: number; x: number; y: number; seen: number; look: number; def: number }

/** what one computer nation knows */
export class NationSight {
  readonly race: number;
  /** cells in sight at the last update (1) */
  readonly visible: Uint8Array;
  /** cells ever explored (1) */
  readonly explored: Uint8Array;
  /** known foreign towns by id (read them sorted: `Sight.records`) */
  readonly towns = new Map<number, TownRecord>();
  /** foreign buildings seen at some update and still standing */
  readonly seen = new Set<number>();
  /** per race: the first update with contact (-1 none) */
  readonly met = [-1, -1, -1];
  /** per race: the last sighting of one of its units: x, y, tick (-1 none) */
  readonly hint = [-1, -1, -1, -1, -1, -1, -1, -1, -1];
  /** scouting: given-up goals (cell indices), the oldest first */
  bad: number[] = [];
  constructor(race: number, cells: number) {
    this.race = race;
    this.visible = new Uint8Array(cells);
    this.explored = new Uint8Array(cells);
  }
}

interface NationSnap { race: number; e: string; s: string; t: number[][]; b: number[]; m: number[]; h: number[]; g: number[] }
export interface SightSnapshot { v: 1; n: (NationSnap | null)[] }

/** a 0/1 layer as text: run lengths, starting with a run of 0 (fog-of-war.md 13's "bitset or run-length") */
function encodeRuns(a: Uint8Array): string {
  const out: number[] = [];
  let cur = 0, run = 0;
  for (let i = 0; i < a.length; i++) {
    const v = a[i] ? 1 : 0;
    if (v === cur) { run++; continue; }
    out.push(run); cur = v; run = 1;
  }
  out.push(run);
  return out.join(',');
}
function decodeRuns(s: string | undefined, a: Uint8Array): void {
  a.fill(0);
  if (!s) return;
  let i = 0, cur = 0;
  for (const part of s.split(',')) {
    const n = Number(part) || 0;
    if (cur) a.fill(1, i, Math.min(a.length, i + n));
    i += n; cur ^= 1;
  }
}

export class Sight {
  readonly w: World;
  /** per race: its knowledge, null when the race is not tracked */
  readonly nations: (NationSight | null)[] = [null, null, null];
  private discs = new Map<number, Int32Array>();

  /** `races`: the nations to keep a knowledge for (the world: its computer nations) */
  constructor(w: World, races: number[]) {
    this.w = w;
    for (const r of races) if (r >= 0 && r < 3) this.nations[r] = new NationSight(r, w.size * w.size);
  }

  nation(race: number): NationSight | null { return this.nations[race] ?? null; }

  private cellIndex(x: number, y: number): number { const m = this.w.size - 1; return ((y & m) << this.w.bits) | (x & m); }
  /** the cell is in the nation's sight (at the last update) */
  inSight(race: number, x: number, y: number): boolean { const n = this.nations[race]; return !!n && n.visible[this.cellIndex(x, y)] === 1; }
  /** the cell was ever explored by the nation */
  explored(race: number, x: number, y: number): boolean { const n = this.nations[race]; return !!n && n.explored[this.cellIndex(x, y)] === 1; }
  /** the entity stands on a cell in the nation's sight (units: their cell; buildings: a footprint cell) */
  sees(race: number, e: Entity): boolean {
    const n = this.nations[race];
    if (!n) return false;
    const x = Math.floor(e.x / SUB), y = Math.floor(e.y / SUB);
    if (e.kind !== KIND_BUILDING) return n.visible[this.cellIndex(x, y)] === 1;
    const r = this.w.rules.get(e.oid);
    return this.footprintIn(n.visible, x, y, Math.max(1, r?.sizeX ?? 1), Math.max(1, r?.sizeY ?? 1));
  }
  /** the nation knows the town (a record: its position and the defence seen) */
  knows(race: number, town: number): boolean { return !!this.nations[race]?.towns.has(town); }
  record(race: number, town: number): TownRecord | undefined { return this.nations[race]?.towns.get(town); }
  /** the nation's known towns, by id */
  records(race: number): TownRecord[] {
    const n = this.nations[race];
    return n ? [...n.towns.values()].sort((a, b) => a.id - b.id) : [];
  }
  /** the foreign building was seen at some update (or the nation's own) */
  seenBuilding(race: number, e: Entity): boolean {
    if ((e.oid >>> 16) === race) return true;
    return !!this.nations[race]?.seen.has(e.id);
  }
  /** the nation has met race r (first contact, enhanced-edition.md 2.13 round 4) */
  met(race: number, r: number): boolean { return (this.nations[race]?.met[r] ?? -1) >= 0; }

  /** offsets of the vision disc of radius r (dx^2 + dy^2 < r^2, fog-of-war.md 2), flat pairs */
  private disc(r: number): Int32Array {
    let d = this.discs.get(r);
    if (!d) { d = Int32Array.from(discOffsets(r).flat()); this.discs.set(r, d); }
    return d;
  }

  /** a disc on the nation's layers: in sight and explored (`see`), or explored only */
  private stamp(n: NationSight, cx: number, cy: number, r: number, see: boolean): void {
    const d = this.disc(r), m = this.w.size - 1, bits = this.w.bits, vis = n.visible, ex = n.explored;
    for (let k = 0; k < d.length; k += 2) {
      const i = (((cy + d[k + 1]) & m) << bits) | ((cx + d[k]) & m);
      if (see) vis[i] = 1;
      ex[i] = 1;
    }
  }

  /** any footprint cell (x - fx + 1 .. x, y - fy + 1 .. y: the anchor is the maximum corner) is set */
  private footprintIn(layer: Uint8Array, x: number, y: number, fx: number, fy: number): boolean {
    for (let dy = 0; dy < fy; dy++) for (let dx = 0; dx < fx; dx++) if (layer[this.cellIndex(x - dx, y - dy)]) return true;
    return false;
  }

  /** the update (enhanced-edition.md 2.13 round 4, "The knowledge") */
  update(): void {
    const w = this.w, tick = w.tick;
    const nats = this.nations;
    if (!nats.some(Boolean)) return;
    for (const n of nats) n?.visible.fill(0);
    const rel = (a: number, b: number) => w.diplomacy.relation(a, b);
    // pass 1: the discs; the garrisons' power on the way (units inside buildings)
    const gar = new Map<number, number>();
    for (const e of w.entities) {
      if (!e.alive) continue;
      const race = e.oid >>> 16;
      if (race > 2) continue;
      if (e.kind === KIND_UNIT && e.inside >= 0) {
        const p = w.ai.power(e);
        if (p > 0) gar.set(e.inside, (gar.get(e.inside) ?? 0) + p);
        continue;
      }
      const r = w.rules.get(e.oid);
      if (!r || r.radius <= 0) continue;
      const cx = Math.floor(e.x / SUB), cy = Math.floor(e.y / SUB);
      if (e.kind === KIND_UNIT) {
        const n = nats[race];
        if (n) this.stamp(n, cx, cy, r.radius, true);
      } else if (e.kind === KIND_BUILDING) {
        const n = nats[race];
        // own: active buildings see, completed ones explore their radius (the completion's explore)
        if (n && (e.active || e.complete)) this.stamp(n, cx, cy, r.radius, e.active);
        if (!e.active) continue;
        const type = e.oid & 0xffff;
        const marketLike = type === MARKET || (r.flags & FLAG_MARKET_LIKE) !== 0;
        if (type !== EMBASSY && !marketLike) continue;
        // foreign embassies with contact, foreign market-like buildings at peace (fog-of-war.md 3.1)
        for (let q = 0; q < 3; q++) {
          const nq = nats[q];
          if (!nq || q === race) continue;
          const s = rel(q, race);
          if ((type === EMBASSY && s !== 0) || (marketLike && s === 3)) this.stamp(nq, cx, cy, r.radius, true);
        }
      }
    }
    // pass 2: the other nations' units and buildings in sight
    const armed: [number, number, number][][][] = [[[], [], []], [[], [], []], [[], [], []]];
    const posts: [number, number, number][][][] = [[[], [], []], [[], [], []], [[], [], []]];
    for (const e of w.entities) {
      if (!e.alive) continue;
      const race = e.oid >>> 16;
      if (race > 2) continue;
      const x = Math.floor(e.x / SUB), y = Math.floor(e.y / SUB);
      if (e.kind === KIND_UNIT) {
        if (e.inside >= 0) continue;
        const i = this.cellIndex(x, y);
        let p = -1;
        for (let q = 0; q < 3; q++) {
          const nq = nats[q];
          if (!nq || q === race || !nq.visible[i]) continue;
          if (nq.met[race] < 0) nq.met[race] = tick;
          nq.hint[3 * race] = x; nq.hint[3 * race + 1] = y; nq.hint[3 * race + 2] = tick;
          if (p < 0) p = w.ai.power(e);
          if (p > 0) armed[q][race].push([x, y, p]);
        }
      } else if (e.kind === KIND_BUILDING) {
        const r = w.rules.get(e.oid);
        const fx = Math.max(1, r?.sizeX ?? 1), fy = Math.max(1, r?.sizeY ?? 1);
        const type = e.oid & 0xffff, post = e.complete && (type === SMALL_OUTPOST || type === LARGE_OUTPOST);
        for (let q = 0; q < 3; q++) {
          const nq = nats[q];
          if (!nq || q === race) continue;
          if (this.footprintIn(nq.visible, x, y, fx, fy)) {
            if (nq.met[race] < 0) nq.met[race] = tick;
            nq.seen.add(e.id);
            const t = e.town >= 0 ? w.economy.towns[e.town] : undefined;
            if (t && t.race === race) {
              const rec = nq.towns.get(t.id);
              if (rec) rec.seen = tick;
              else nq.towns.set(t.id, { id: t.id, race, x: t.x, y: t.y, seen: tick, look: -1, def: -1 });
            }
          }
          if (post && nq.seen.has(e.id)) posts[q][race].push([x, y, gar.get(e.id) ?? 0]);
        }
      }
    }
    for (const n of nats) {
      if (!n) continue;
      const q = n.race;
      // contact by diplomacy (a relation other than 0, ADT 3.3)
      for (let r = 0; r < 3; r++) if (r !== q && n.met[r] < 0 && rel(q, r) !== 0) n.met[r] = tick;
      // seen buildings that are gone leave
      for (const id of [...n.seen]) if (!w.get(id)?.alive) n.seen.delete(id);
      // known towns whose town hall's cell is in sight: the ruins (dropped) or the defence seen now
      for (const rec of [...n.towns.values()]) {
        if (!n.visible[this.cellIndex(rec.x, rec.y)]) continue;
        const t = w.economy.towns[rec.id];
        if (!t || !t.alive) { n.towns.delete(rec.id); continue; }
        let def = 0;
        for (const [x, y, p] of armed[q][rec.race]) if (w.logistics.dist(x, y, rec.x, rec.y) < DEF_RADIUS) def += p;
        for (const [x, y, p] of posts[q][rec.race]) if (w.logistics.dist(x, y, rec.x, rec.y) < DEF_RADIUS) def += 2 * p;
        rec.def = def; rec.look = tick;
      }
    }
  }

  /** remember a scouting goal that was not reached (the last BAD_MAX) */
  giveUp(race: number, x: number, y: number): void {
    const n = this.nations[race];
    if (!n) return;
    const i = this.cellIndex(x, y);
    if (n.bad.includes(i)) return;
    n.bad.push(i);
    while (n.bad.length > BAD_MAX) n.bad.shift();
  }
  givenUp(race: number, x: number, y: number): boolean { return !!this.nations[race]?.bad.includes(this.cellIndex(x, y)); }

  snapshot(): SightSnapshot {
    return {
      v: 1,
      n: this.nations.map(n => n ? {
        race: n.race, e: encodeRuns(n.explored), s: encodeRuns(n.visible),
        t: this.records(n.race).map(r => [r.id, r.race, r.x, r.y, r.seen, r.look, r.def]),
        b: [...n.seen].sort((a, b) => a - b), m: [...n.met], h: [...n.hint], g: [...n.bad],
      } : null),
    };
  }

  static restore(w: World, s: SightSnapshot): Sight {
    const sight = new Sight(w, []);
    for (const ns of s.n ?? []) {
      if (!ns || !(ns.race >= 0 && ns.race < 3)) continue;
      const n = new NationSight(ns.race, w.size * w.size);
      decodeRuns(ns.e, n.explored);
      decodeRuns(ns.s, n.visible);
      for (const [id, race, x, y, seen, look, def] of ns.t ?? []) n.towns.set(id, { id, race, x, y, seen, look, def });
      for (const id of ns.b ?? []) n.seen.add(id);
      (ns.m ?? []).forEach((v, k) => { if (k < 3) n.met[k] = v; });
      (ns.h ?? []).forEach((v, k) => { if (k < 9) n.hint[k] = v; });
      n.bad = [...(ns.g ?? [])];
      sight.nations[ns.race] = n;
    }
    return sight;
  }

  /** hash: every layer as 32-cell words, the records by id, the seen buildings by id, the rest in order */
  digest(mix: (v: number) => void): void {
    const word = (a: Uint8Array) => {
      for (let i = 0; i < a.length; i += 32) {
        let v = 0;
        for (let k = 0; k < 32 && i + k < a.length; k++) if (a[i + k]) v |= 1 << k;
        mix(v);
      }
    };
    for (const n of this.nations) {
      if (!n) { mix(-1); continue; }
      mix(n.race); word(n.explored); word(n.visible);
      const recs = this.records(n.race);
      mix(recs.length); for (const r of recs) { mix(r.id); mix(r.race); mix(r.x); mix(r.y); mix(r.seen); mix(r.look); mix(r.def); }
      const b = [...n.seen].sort((x, y) => x - y);
      mix(b.length); for (const id of b) mix(id);
      for (const v of n.met) mix(v);
      for (const v of n.hint) mix(v);
      mix(n.bad.length); for (const v of n.bad) mix(v);
    }
  }
}
