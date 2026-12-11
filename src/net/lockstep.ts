// Client-side lockstep driver. Spec: docs/architecture/multiplayer.md
//
// Every tick T, each client sends the commands its player issued, to be executed at
// T + INPUT_DELAY_TICKS. A client may only simulate tick T once it holds the batches of all
// players for T. Commands are applied in slot order, so all clients stay identical.
//
// Resync (multiplayer.md "Resync"): after a desync the server names a tick and a source slot.
// Every client stops after that tick; the source packs its world, sends it (state-pack.ts) and
// rebuilds its own world from the same text; the others rebuild theirs from it when it arrives.
// Batches, the own queued commands and the gone slots stay as they are.

import type { World, WorldSnapshot, Command } from '../engine/world.ts';
import { INPUT_DELAY_TICKS, HASH_INTERVAL, type ClientMsg, type ServerMsg } from './protocol.ts';
import { NetLog } from './desync-report.ts';
import { packState, unpackState } from './state-pack.ts';

/** what a resync sends: the world and the game speed (which paces the ticks and is not part of
 *  the snapshot) */
interface StateText { snap: WorldSnapshot; speed: number }

/** a resync under way: stop after `tick`; `parts`, `text`: the source's world as it arrives */
interface Resync { id: number; tick: number; from: number; parts: string[]; got: number; text: string | null }

/** how a client takes part in resyncs: `restore` builds a world from a snapshot without touching
 *  the running one (main.ts: on a copy of the game's untouched terrain); `adopted` hears that it
 *  replaced the running world */
export interface ResyncHooks { restore: (snap: WorldSnapshot) => World; adopted?: (w: World) => void }

export class Lockstep {
  /** replaced by a resync */
  world: World;
  readonly slot: number;
  private players: number;
  private send: (m: ClientMsg) => void;
  private batches = new Map<number, Map<number, Command[]>>(); // tick -> slot -> cmds
  private gone = new Set<number>();
  /** slots that sent at least one batch */
  private heard = new Set<number>();
  private local: Command[] = [];
  private sentUpTo: number;
  /** set when the server reports diverging state hashes (the latest report) */
  desync: { tick: number; hashes: Record<number, number> } | null = null;
  /** what the game received and the checkpoints, for a desync report (desync-report.ts) */
  readonly log = new NetLog();

  /** race controlled by each slot (commands carry the race as player id) */
  private slotRace: number[];
  private hooks: ResyncHooks | null;
  private resync: Resync | null = null;
  /** resyncs this game took part in */
  resyncs = 0;
  /** a resync's world could not be used (damaged, or the rebuild failed): this game goes on
   *  with its own */
  resyncFailed = 0;

  /** without `hooks` this client takes no part in resyncs (the server then calls them off) */
  constructor(world: World, slot: number, players: number, send: (m: ClientMsg) => void, slotRace?: number[], hooks?: ResyncHooks) {
    this.slotRace = slotRace ?? Array.from({ length: players }, (_, i) => i);
    this.hooks = hooks ?? null;
    this.world = world;
    this.slot = slot;
    this.players = players;
    this.send = send;
    this.sentUpTo = world.tick + INPUT_DELAY_TICKS; // ticks up to here have implicit empty batches
  }

  /** queue a command issued by the local player; it is sent with the next batch */
  issue(cmd: Command): void { this.local.push({ ...cmd, player: this.slotRace[this.slot] }); }

  receive(m: ServerMsg): void {
    if (m.t === 'cmds') {
      let at = this.batches.get(m.tick);
      if (!at) { at = new Map(); this.batches.set(m.tick, at); }
      at.set(m.slot, m.cmds);
      this.heard.add(m.slot);
    } else if (m.t === 'gone') {
      this.gone.add(m.slot);
    } else if (m.t === 'desync') {
      this.desync = { tick: m.tick, hashes: m.hashes };
      this.log.desync(m, this.world);
    } else if (m.t === 'resync') {
      if (m.from < 0) { if (this.resync?.id === m.id) this.resync = null; return; }
      // the server's tick is never behind a client (no client gets past the slowest player's
      // batches, multiplayer.md "Resync"); a client without the rebuild cannot take part
      if (!this.hooks || this.world.tick > m.tick) { this.resync = null; return; }
      this.resync = { id: m.id, tick: m.tick, from: m.from, parts: [], got: 0, text: null };
      this.log.resync(m.tick, this.world);
    } else if (m.t === 'state') {
      const r = this.resync;
      if (!r || m.id !== r.id || r.from === this.slot || r.parts[m.part] !== undefined) return;
      r.parts[m.part] = m.data;
      if (++r.got < m.parts) return;
      void unpackState(r.parts).then(text => { if (this.resync === r) r.text = text; }, () => {
        if (this.resync === r) { this.resync = null; this.resyncFailed++; }
      });
    }
  }

  /** stopped for a resync, waiting for the source's world */
  get holding(): boolean {
    const r = this.resync;
    return !!r && this.world.tick >= r.tick && r.from !== this.slot;
  }

  /** true when every player's commands for the next tick are known */
  canStep(): boolean {
    const t = this.world.tick + 1;
    if (t <= INPUT_DELAY_TICKS) return true;
    const at = this.batches.get(t);
    for (let s = 0; s < this.players; s++) if (!this.gone.has(s) && !at?.has(s)) return false;
    return true;
  }

  /** the players whose commands for the next tick are missing (this client's own slot: its
   *  connection to the server stalls, the server echoes every batch) */
  waitingFor(): number[] {
    const t = this.world.tick + 1;
    if (t <= INPUT_DELAY_TICKS) return [];
    const at = this.batches.get(t);
    const out: number[] = [];
    for (let s = 0; s < this.players; s++) if (!this.gone.has(s) && !at?.has(s)) out.push(s);
    return out;
  }

  /** true once a batch of this slot arrived (a player still loading has sent none) */
  heardFrom(slot: number): boolean { return this.heard.has(slot); }

  /** send this client's batch for the tick that is INPUT_DELAY_TICKS ahead (once per tick) */
  flush(): void {
    const target = this.world.tick + 1 + INPUT_DELAY_TICKS;
    while (this.sentUpTo < target) {
      this.sentUpTo++;
      const cmds = this.sentUpTo === target ? this.local.splice(0) : [];
      this.send({ t: 'cmds', tick: this.sentUpTo, cmds });
    }
  }

  /** advance one tick if possible; returns false while waiting for other players (or for a
   *  resync's world) */
  step(): boolean {
    this.flush();
    const r = this.resync;
    if (r && this.world.tick >= r.tick) {
      if (r.from === this.slot) {
        // the source: the text is made now (the world goes on before packing ends)
        const text = JSON.stringify({ snap: this.world.snapshot(), speed: this.world.speed } satisfies StateText);
        packState(text).then(parts => parts.forEach((data, part) => this.send({ t: 'state', id: r.id, part, parts: parts.length, data })),
          err => console.error('resync: packing failed', err));   // the server then calls it off
        this.adopt(text);
      } else if (r.text !== null) {
        this.adopt(r.text);
      } else return false;
    }
    if (!this.canStep()) return false;
    const t = this.world.tick + 1;
    const at = this.batches.get(t);
    if (at) {
      for (let s = 0; s < this.players; s++) {
        const cmds = at.get(s) ?? [];
        this.log.applied(t, s, cmds);
        for (const c of cmds) this.world.schedule({ ...c, player: this.slotRace[s] }, t);
      }
      this.batches.delete(t);
    }
    this.world.step();
    let hash: number | null = null;
    if (this.world.tick % HASH_INTERVAL === 0) { hash = this.world.hash(); this.send({ t: 'hash', tick: this.world.tick, hash }); }
    this.log.stepped(this.world, hash);
    return true;
  }

  /** the resync's world replaces this one: the source's too, built from the same text, so every
   *  player's world comes out of the same rebuild */
  private adopt(text: string): void {
    const r = this.resync!;
    this.resync = null;
    let w: World;
    try {
      const s = JSON.parse(text) as StateText;
      w = this.hooks!.restore(s.snap);
      if (w.tick !== r.tick) throw new Error(`resync world at tick ${w.tick}, expected ${r.tick}`);
      w.speed = s.speed;
    } catch (err) {
      console.error('resync failed', err);
      this.resyncFailed++;
      return;
    }
    this.world = w;
    this.desync = null;
    this.resyncs++;
    this.log.resynced(r.tick, r.from);
    this.hooks!.adopted?.(w);
  }
}
