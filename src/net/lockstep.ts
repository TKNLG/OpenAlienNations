// Client-side lockstep driver. Spec: docs/architecture/multiplayer.md
//
// Every tick T, each client sends the commands its player issued, to be executed at
// T + INPUT_DELAY_TICKS. A client may only simulate tick T once it holds the batches of all
// players for T. Commands are applied in slot order, so all clients stay identical.

import type { World, Command } from '../engine/world.ts';
import { INPUT_DELAY_TICKS, HASH_INTERVAL, type ClientMsg, type ServerMsg } from './protocol.ts';
import { NetLog } from './desync-report.ts';

export class Lockstep {
  readonly world: World;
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

  constructor(world: World, slot: number, players: number, send: (m: ClientMsg) => void, slotRace?: number[]) {
    this.slotRace = slotRace ?? Array.from({ length: players }, (_, i) => i);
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
    }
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

  /** advance one tick if possible; returns false while waiting for other players */
  step(): boolean {
    this.flush();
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
}
