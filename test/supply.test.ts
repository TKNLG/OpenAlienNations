// Goods supply inside a town, re-checked against the executable in December 2026
// (docs/game/units-and-jobs.md 5.1, 5.3, 5.5, 7.1, 7.1.2, 8.2): a producer's input requests have
// no bound, production never pauses for a full store, a need whose transport ended early comes
// back in list 1, several porters are sent for one unit, and the gatherer's trip tick by tick.
// Needs AN_DATA.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { loadMission, DATA } from './helpers/mission.ts';
import { Kind, SUB, type World, type Entity } from '../src/engine/world.ts';
import { LJ, List, HV, HVP } from '../src/engine/logistics.ts';
import type { Town } from '../src/engine/economy.ts';

const skip = !existsSync(`${DATA}/dv.odb`) && 'AN_DATA not set';
const PORTER = 9, WOODCUTTER = 19, ARMOURY = 61, TREE = 9;
const WOOD = 1, IRON = 3, WEAPONS = 5;
/** transport job data slots (logistics.ts TR) */
const TR = { Requester: 3, Fetch: 4 } as const;
const cell = (e: Entity): [number, number] => [Math.floor(e.x / SUB), Math.floor(e.y / SUB)];

/** Pimmons mission 0 without computer players: an active armoury (2 wood + 1 iron -> 1 weapons) near the town hall */
function armoury(): { w: World; me: number; t: Town; b: Entity } {
  const { world: w, mission: m } = loadMission('Pimmons.mdb', 0, DATA, false);
  const me = m.humanRace, t = w.economy.towns.find(x => x.race === me)!;
  const r = w.rules.get(((me << 16) | ARMOURY) >>> 0)!;
  const p = w.economy.players[me]!;
  if (r.invention >= 0) p.progress[r.invention] = p.costs[r.invention];
  let spot: [number, number] | null = null;
  for (let rad = 5; rad < 20 && !spot; rad++)
    for (let dy = -rad; dy <= rad && !spot; dy++)
      for (let dx = -rad; dx <= rad && !spot; dx++)
        if (Math.max(Math.abs(dx), Math.abs(dy)) === rad && w.logistics.canPlaceSite(t, r, t.x + dx, t.y + dy)) spot = [t.x + dx, t.y + dy];
  assert.ok(spot, 'a place for the armoury');
  t.stock[WOOD] = 0; t.stock[IRON] = 0;
  const b = w.logistics.placeBuilding(t, ARMOURY, ...spot!)!;
  w.logistics.complete(b);
  // completed without being built: the requests for its construction goods are withdrawn
  for (let l = 0; l < t.lists.length; l++) t.lists[l] = t.lists[l].filter(id => id !== b.id);
  const op = w.spawnUnit(me, r.operator, ...cell(b), t.id);
  w.economy.joinTown(op, t);
  w.motion.vacate(op); w.putInside(op, b); w.logistics.unitEntered(op, b);
  assert.equal(b.active, true, 'the weaponsmith is inside');
  assert.equal(r.product, WEAPONS);
  return { w, me, t, b };
}

/** transports under way for a building with `good` as their good to fetch */
function underWay(w: World, b: Entity, good: number): number {
  let k = 0;
  for (const u of w.entities) {
    if (u.kind !== Kind.Unit) continue;
    for (const id of [u.job, ...u.suspended]) {
      const j = id ? w.sched.get(id) : undefined;
      if (j && !j.cancelled && j.kind === LJ.Transport && j.data[TR.Requester] === b.id && j.data[TR.Fetch] === good) k++;
    }
  }
  return k;
}
const needs = (b: Entity, good: number) => b.needed.filter(g => g === good).length;
const entries = (t: Town, list: number, b: Entity) => t.lists[list].filter(id => id === b.id).length;

test('production inputs that arrive late: the open requests grow by one run\'s need per run, without bound (8.2)', { skip }, () => {
  const { w, t, b } = armoury();
  // the first order asked for one run: 2 wood + 1 iron, in list 2
  assert.deepEqual([needs(b, WOOD), needs(b, IRON)], [2, 1]);
  assert.equal(entries(t, List.Production, b), 3);
  t.stock[IRON] = 20;                       // iron always arrives in time
  let made = 0, prev = b.local[WEAPONS] + t.stock[WEAPONS];
  const open: number[] = [];
  for (let i = 1; i <= 8000 && open.length < 5; i++) {
    // wood trickles in: 2 units every 1500 ticks, far apart enough for a whole run in between
    if (i % 1500 === 1) t.stock[WOOD] = 2;
    w.step();
    const now = b.local[WEAPONS] + t.stock[WEAPONS] + w.entities.filter(u => u.kind === Kind.Unit && u.carryGood === WEAPONS && u.carryAmount > 0).length;
    if (now > prev) {
      made += now - prev; prev = now;
      // at the delivery the run's 2 pre-ordered wood have not come: the new order asks for 2 more
      open.push(needs(b, WOOD) + underWay(w, b, WOOD));
    }
  }
  assert.equal(made, 5);
  assert.deepEqual(open, [4, 6, 8, 10, 12], 'need + (need - arrivals) filed per run, need used');
  // iron came in time every run: exactly one run's need was ever open for it
  assert.ok(needs(b, IRON) + underWay(w, b, IRON) <= 1);
  // when wood is plentiful the whole backlog is delivered: the local stock goes above one run's
  // need and above the local capacity of 10 (deliveries are not clamped)
  t.capacity = 100; t.stock[WOOD] = 60; t.stock[IRON] = 0;
  for (let i = 0; i < 3000 && needs(b, WOOD) + underWay(w, b, WOOD) > 0; i++) w.step();
  assert.equal(needs(b, WOOD) + underWay(w, b, WOOD), 0, 'every open request served');
  assert.ok(b.local[WOOD] > 10, `the backlog lies in the building (${b.local[WOOD]} wood)`);
});

test('production never pauses for a full store or for uncollected output; the collected unit is lost at the clamp (8.2)', { skip }, () => {
  const { w, t, b } = armoury();
  // inputs for many runs lie in the building, so nothing has to be brought
  b.local[WOOD] = 40; b.local[IRON] = 20;
  t.stock[WEAPONS] = t.capacity;
  const lost = () => (40 - b.local[WOOD]) / 2;   // runs started
  let collected = 0, waited = false;
  for (let i = 0; i < 2100; i++) {
    const before = b.local[WEAPONS];
    w.step();
    if (b.local[WEAPONS] < before) collected += before - b.local[WEAPONS];
    // a run starts although a finished unit still lies in the building
    if (b.local[WEAPONS] > 0 && b.order && b.order.counter === 10) waited = true;
    assert.equal(t.stock[WEAPONS], t.capacity, 'the store stays full');
  }
  // one unit per 330 ticks: the first run starts at the job's next 30-tick run
  assert.ok(lost() >= 6, `6 runs in 2,100 ticks (${lost()})`);
  assert.equal(b.local[IRON], 20 - lost(), 'inputs used for every run');
  assert.ok(collected >= 4, `porters still collect the units (${collected})`);
  assert.ok(waited, 'a run started while an output waited for collection');
  assert.equal(t.stock[WEAPONS], t.capacity, 'collected units are clamped away');
});

test('one unit in the store, several open requests: a porter per entry is sent, the empty-handed ones come back in list 1 (5.3, 5.5)', { skip }, () => {
  const { w, me, t, b } = armoury();
  for (let k = 0; k < 4; k++) { const p = w.spawnUnit(me, PORTER, t.x + 2 + k, t.y + 3, t.id); w.economy.joinTown(p, t); }
  // two more request rounds: 6 wood and 3 iron open, all in list 2 (nothing in stock, nobody sent)
  const order = (w.logistics as unknown as { orderInputs(b: Entity, t: Town, product: number): void }).orderInputs.bind(w.logistics);
  order(b, t, WEAPONS); order(b, t, WEAPONS);
  for (let i = 0; i < 60; i++) w.step();
  assert.deepEqual([needs(b, WOOD), needs(b, IRON)], [6, 3]);
  assert.equal(entries(t, List.Production, b), 9, 'entries for goods that are not in stock stay in their list');
  assert.equal(entries(t, List.Construction, b), 0);
  assert.equal(underWay(w, b, WOOD), 0, 'no porter is sent for a good that is not in stock');
  // one unit of wood: the stock is lowered only at pickup, so every entry reached gets a porter
  t.stock[WOOD] = 1;
  let sent = 0;
  for (let i = 0; i < 25 && sent < 2; i++) { w.step(); sent = Math.max(sent, underWay(w, b, WOOD)); }
  assert.ok(sent >= 2, `several porters walk for the one unit (${sent})`);
  assert.equal(t.stock[WOOD], 1, 'still in the store: nothing was reserved or taken at dispatch');
  for (let i = 0; i < 1500 && (underWay(w, b, WOOD) > 0 || b.local[WOOD] === 0); i++) w.step();
  assert.equal(b.local[WOOD], 1, 'one unit delivered');
  assert.equal(t.stock[WOOD], 0);
  assert.equal(needs(b, WOOD), 5, 'the others got their need back');
  assert.ok(entries(t, List.Construction, b) >= 1, 'their requests are in list 1 now');
  assert.equal(entries(t, List.Production, b) + entries(t, List.Construction, b), 5 + 3, 'one entry per open unit, none lost, none added');
});

// ---------------------------------------------------------------- the gatherer's trip (7.1.2)

/** a woodcutter (or several) ordered onto a fresh tree `dx, dy` cells from the town hall's entrance */
function felling(n: number, dx = 6, dy = 3) {
  const { world: w, mission: m } = loadMission('Pimmons.mdb', 0, DATA, false);
  const me = m.humanRace, t = w.economy.towns.find(x => x.race === me)!;
  const hall = w.get(t.hall)!;
  const [ex, ey] = w.logistics.entrance(hall);
  const tree = w.spawn({ cls: 2, group: 6, type: TREE, owner: 0, x: ex + dx, y: ey + dy, z: 0 });
  t.stock[WOOD] = 0;
  const us: Entity[] = [];
  for (let k = 0; k < n; k++) { const u = w.spawnUnit(me, WOODCUTTER, ex + 1 + k, ey + 2, t.id); w.economy.joinTown(u, t); us.push(u); }
  w.schedule({ type: 'order', player: me, ids: us.map(u => u.id), target: tree.id });
  return { w, t, hall, tree, us };
}
const phaseOf = (w: World, u: Entity): number => {
  const j = w.logistics.mainJob(u);
  return j && j.kind === LJ.Harvest ? j.data[HV.Phase] : -1;
};

test('woodcutter trip, tick by tick: 2 ticks before the delivery starts, the way back prepared at the door, phase 6 its own run (7.1.2)', { skip }, () => {
  const { w, t, tree, us: [u] } = felling(1);
  // per tick: what changed
  type Row = { tick: number; carry: number; walking: boolean; inside: boolean; dir: number; x: number; y: number; reserved: number; phase: number };
  const rows: Row[] = [];
  for (let i = 0; i < 1200 && t.stock[WOOD] < 3; i++) {
    w.step();
    const [x, y] = cell(u);
    rows.push({ tick: w.tick, carry: u.carryAmount, walking: !!u.path, inside: u.inside >= 0, dir: u.dir, x, y, reserved: tree.reserved, phase: phaseOf(w, u) });
  }
  assert.equal(t.stock[WOOD], 3, 'three trips made');
  const first = (from: number, f: (r: Row, p: Row) => boolean): number => { for (let i = Math.max(1, from); i < rows.length; i++) if (f(rows[i], rows[i - 1])) return i; return -1; };
  /** ticks of a turn made between two rows: the last tick at which the facing changed, or -1 */
  const lastTurn = (a: number, b: number): number => { let k = -1; for (let i = a + 1; i <= b; i++) if (rows[i].dir !== rows[i - 1].dir) k = i; return k; };

  // the second trip (the first begins with the felling)
  const T0 = first(0, (r, p) => r.carry === 1 && p.carry === 0);
  const X0 = first(T0, (r, p) => r.inside && !p.inside);
  const T = first(X0, (r, p) => r.carry === 1 && p.carry === 0);          // the work ends
  assert.ok(T0 > 0 && X0 > T0 && T > X0);
  assert.equal(rows[T].phase, HVP.DeliverGo, 'the delivery exists, its go-to has not run');
  assert.ok(!rows[T].walking && !rows[T + 1].walking, 'no walk in the run where the work ends, nor 1 tick later');
  assert.ok(rows[T + 2].walking, 'the go-to\'s first run comes 2 ticks after the work');
  const moved = first(T, (r, p) => r.x !== p.x || r.y !== p.y || r.dir !== p.dir);
  assert.equal(moved, T + 6, 'plan at T + 3, first turn or step at T + 6');
  // the door: E the walk's end, X entered
  const X = first(T, (r, p) => r.inside && !p.inside);
  const E = first(T, (r, p) => !r.walking && p.walking && r.phase === 3);
  const k = lastTurn(E, X);
  assert.equal(X, k < 0 ? E + 7 : k + 6, 'turn toward the anchor, 1 tick, the request, 5 ticks with the door opening');
  assert.equal(rows[X].carry, 0, 'dropped on entering');
  assert.equal(rows[X].phase, HVP.GoTo, 'the approach is made in the run in which the unit entered');
  // outside 20 ticks later (the door cell is free), and the go-to's first run in that same tick
  const P = first(X, (r, p) => !r.inside && p.inside);
  assert.equal(P, X + 20);
  assert.ok(rows[P].walking, 'the way back starts at the tick the unit is put outside');
  const moved2 = first(P + 1, (r, p) => r.x !== p.x || r.y !== p.y || r.dir !== p.dir);
  assert.equal(moved2, P + 4, 'plan at R + 1, first turn or step at R + 4');
  // arrival: go-to turn, phase 1 -> 6 (1 tick), phase 6 -> 5 (1 tick), then the work
  const E2 = first(P + 1, (r, p) => !r.walking && p.walking);
  const W = first(E2, (r, p) => r.reserved === 1 && p.reserved === 0);
  const k2 = lastTurn(E2, W);
  assert.equal(W, k2 < 0 ? E2 + 3 : k2 + 2, 'the work starts 3 ticks after the walk ended, plus turn ticks');
  const T2 = first(W, (r, p) => r.carry === 1 && p.carry === 0);
  assert.equal(T2, W + 100, '100 ticks of work per unit');
});

test('a tree felled by another woodcutter during one\'s own felling: no 25 fall ticks for the later one (7.1 phase 5)', { skip }, () => {
  const { w, tree, us } = felling(3);
  // per woodcutter: the tick his felling began (work animation on a standing tree) and the tick his unit was reserved
  const began = new Map<number, number>(), reserved = new Map<number, number>();
  let fell = -1;
  for (let i = 0; i < 400 && reserved.size < us.length; i++) {
    const before = tree.standing, res = new Map(us.map(u => [u.id, w.logistics.mainJob(u)?.data[HV.Reserved] ?? 0]));
    w.step();
    if (before && !tree.standing) fell = w.tick;
    for (const u of us) {
      const d = w.logistics.mainJob(u)?.data;
      if (!d) continue;
      if (!began.has(u.id) && d[HV.Phase] === 6) began.set(u.id, w.tick);
      if (!reserved.has(u.id) && d[HV.Reserved] > 0 && !res.get(u.id)) reserved.set(u.id, w.tick);
    }
  }
  assert.equal(began.size, 3, 'all three began felling the standing tree');
  assert.ok(fell > 0);
  const order = [...began].sort((a, b) => a[1] - b[1]).map(([id]) => id);
  // the one whose 100 ticks end first fells the tree and waits for the fall
  assert.equal(fell, began.get(order[0])! + 100);
  assert.equal(reserved.get(order[0]), fell + 25);
  // the others find it felled when their own 100 ticks end and work at once
  for (const id of order.slice(1)) {
    const end = began.get(id)! + 100;
    assert.ok(end >= fell);
    assert.equal(reserved.get(id), end === fell ? fell + 25 : end, 'no fall ticks for a tree already felled');
  }
});

test('harvest states of saves made before December 2026 go on: a delivery waiting for its retry, a delivered unit back outside', { skip }, () => {
  const { w, t, tree, us: [u] } = felling(1);
  // (a) phase 4, empty hands, outside: the old "delivered" state goes back to the tree
  for (let i = 0; i < 20; i++) w.step();
  const d = w.logistics.mainJob(u)!.data;
  w.stopWalk(u);
  d[HV.Phase] = 4; d[HV.Store] = -1;
  for (let i = 0; i < 400 && tree.standing; i++) w.step();
  assert.equal(tree.standing, false, 'he walked to the tree and felled it');
  // (b) phase 3 with no store chosen and a load: the old retry state delivers
  for (let i = 0; i < 400 && u.carryAmount === 0; i++) w.step();
  assert.equal(u.carryAmount, 1);
  const d2 = w.logistics.mainJob(u)!.data;
  w.stopWalk(u);
  d2[HV.Phase] = 3; d2[HV.Store] = -1; d2[HV.Trips] = 1;
  for (let i = 0; i < 400 && t.stock[WOOD] === 0; i++) w.step();
  assert.equal(t.stock[WOOD], 1, 'delivered');
  for (let i = 0; i < 600 && t.stock[WOOD] < 2; i++) w.step();
  assert.equal(t.stock[WOOD], 2, 'and the harvest goes on');
});
