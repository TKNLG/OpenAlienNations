// Enhanced rule R6 (docs/game/enhanced-edition.md): the dispatcher counts goods already promised
// to porters on their way to a store (A), and a producer's input orders count what is already open
// or under way (B). Classic keeps the original's herd of porters for one unit and the unbounded
// backlog (units-and-jobs.md 5.3, 5.9, 8.2; test/supply.test.ts). Needs AN_DATA.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { setupOf, DATA } from './helpers/mission.ts';
import { parseMdb, parseDvm } from '../src/formats/mission.ts';
import { parseOs } from '../src/formats/os.ts';
import { parseOdb } from '../src/formats/odb.ts';
import { generateTerrain, CLASS_TILESET } from '../src/world/terrain.ts';
import { World, Kind, SUB, type Entity, type Edition } from '../src/engine/world.ts';
import { T, type Town } from '../src/engine/economy.ts';
import { LJ, List, Logistics } from '../src/engine/logistics.ts';

const skip = !existsSync(`${DATA}/dv.odb`) && 'AN_DATA not set';
const ARMOURY = 61, HOUSE = 37, NATURE_GROUP = 6;
const WOOD = 1, IRON = 3, WEAPONS = 5;
/** transport job data slots (logistics.ts TR) */
const TR = { Phase: 0, Dest: 1, Source: 2, Requester: 3, Fetch: 4 } as const;
const cell = (e: Entity): [number, number] => [Math.floor(e.x / SUB), Math.floor(e.y / SUB)];
const type = (e: Entity) => e.oid & 0xffff;

/** Pimmons mission 0 without computer players, in the given edition */
function pimmons(edition: Edition): { w: World; me: number; t: Town } {
  const m = parseMdb(readFileSync(`${DATA}/Pimmons.mdb`)).find(x => x.order === 0)!;
  const pick = CLASS_TILESET.map(name => parseOs(readFileSync(`${DATA}/${name}.os`)).pick);
  const terrain = generateTerrain(m.seed, m.sizeBits, pick);
  const objects = parseDvm(readFileSync(`${DATA}/${m.mapFile.replace(/\\/g, '/')}`));
  const rules = parseOdb(readFileSync(`${DATA}/dv.odb`));
  const w = new World(terrain, objects, rules, { ...setupOf(m, DATA), ai: false, edition });
  const me = m.humanRace;
  return { w, me, t: w.economy.towns.find(x => x.race === me)! };
}

function spot(w: World, t: Town, type: number, from: number): [number, number] {
  const r = w.rules.get(((t.race << 16) | type) >>> 0)!;
  const p = w.economy.players[t.race]!;
  if (r.invention >= 0) p.progress[r.invention] = p.costs[r.invention];
  for (let rad = from; rad < 30; rad++)
    for (let dy = -rad; dy <= rad; dy++)
      for (let dx = -rad; dx <= rad; dx++)
        if (Math.max(Math.abs(dx), Math.abs(dy)) === rad && w.logistics.canPlaceSite(t, r, t.x + dx, t.y + dy)) return [t.x + dx, t.y + dy];
  throw new Error(`no place for ${type}`);
}

/** an active armoury (2 wood + 1 iron -> 1 weapons) with its weaponsmith inside, no goods in the town */
function armoury(edition: Edition): { w: World; me: number; t: Town; b: Entity } {
  const { w, me, t } = pimmons(edition);
  t.stock[WOOD] = 0; t.stock[IRON] = 0;
  const b = w.logistics.placeBuilding(t, ARMOURY, ...spot(w, t, ARMOURY, 5))!;
  w.logistics.complete(b);
  // completed without being built: the requests for its construction goods are withdrawn
  for (let l = 0; l < t.lists.length; l++) t.lists[l] = t.lists[l].filter(id => id !== b.id);
  const r = w.rules.get(b.oid)!;
  const op = w.spawnUnit(me, r.operator, ...cell(b), t.id);
  w.economy.joinTown(op, t);
  w.motion.vacate(op); w.putInside(op, b); w.logistics.unitEntered(op, b);
  assert.equal(b.active, true, 'the weaponsmith is inside');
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
/** transports on their way to a store for `good` (not picked up yet), with their porters */
function fetching(w: World, good: number): { u: Entity; d: number[] }[] {
  const out: { u: Entity; d: number[] }[] = [];
  for (const u of w.entities) {
    if (u.kind !== Kind.Unit) continue;
    for (const id of [u.job, ...u.suspended]) {
      const j = id ? w.sched.get(id) : undefined;
      if (!j || j.cancelled || j.kind !== LJ.Transport) continue;
      const src = j.data[TR.Source] >= 0 ? w.get(j.data[TR.Source]) : undefined;
      if (src && type(src) === T.TownHall && j.data[TR.Fetch] === good && j.data[TR.Phase] <= 1) out.push({ u, d: j.data });
    }
  }
  return out;
}
const needs = (b: Entity, good: number) => b.needed.filter(g => g === good).length;

/** the open wood of a starved armoury at each delivery: wood trickles in, 2 units every 1,500 ticks */
function starved(edition: Edition): { open: number[]; ironMax: number; w: World; t: Town; b: Entity } {
  const { w, t, b } = armoury(edition);
  t.stock[IRON] = 20;
  let prev = 0, ironMax = 0;
  const open: number[] = [];
  const made = () => b.local[WEAPONS] + t.stock[WEAPONS] + w.entities.filter(u => u.kind === Kind.Unit && u.carryGood === WEAPONS && u.carryAmount > 0).length;
  for (let i = 1; i <= 8000 && open.length < 5; i++) {
    if (i % 1500 === 1) t.stock[WOOD] = 2;
    w.step();
    ironMax = Math.max(ironMax, needs(b, IRON) + underWay(w, b, IRON));
    const now = made();
    if (now > prev) { prev = now; open.push(needs(b, WOOD) + underWay(w, b, WOOD)); }
  }
  return { open, ironMax, w, t, b };
}

test('R6 B: a starved producer keeps one run\'s need open; Classic files need + (need - arrivals) per run without bound (8.2)', { skip }, () => {
  const enh = starved('enhanced');
  assert.equal(enh.open.length, 5, 'five units made');
  assert.deepEqual(enh.open, [2, 2, 2, 2, 2], 'open wood (entries + under way) never above one run\'s need');
  assert.ok(enh.ironMax <= 1, 'iron came in time: one run\'s need at most');
  assert.ok(enh.t.lists[List.Production].filter(id => id === enh.b.id).length + enh.t.lists[List.Construction].filter(id => id === enh.b.id).length <= 3);
  const cls = starved('classic');
  assert.deepEqual(cls.open, [4, 6, 8, 10, 12], 'Classic: the backlog grows by one run\'s need per run');
});

test('R6 B: inputs that arrive on time are ordered exactly as in Classic', { skip }, () => {
  const filed: Record<string, number[]> = {};
  for (const edition of ['classic', 'enhanced'] as const) {
    const { w, me, t, b } = armoury(edition);
    t.capacity = 200; t.stock[WOOD] = 150; t.stock[IRON] = 80;
    // porters enough for every input to arrive within its run
    for (let k = 0; k < 6; k++) { const p = w.spawnUnit(me, T.Porter, t.x + 2 + k, t.y + 4, t.id); w.economy.joinTown(p, t); }
    const lg = w.logistics as unknown as { requestTransport(t: Town, list: number, id: number): void };
    const orig = lg.requestTransport.bind(lg);
    const log: number[] = [];
    lg.requestTransport = (tt: Town, list: number, id: number) => { if (id === b.id && list === List.Production) log.push(w.tick); orig(tt, list, id); };
    for (let i = 0; i < 3000; i++) w.step();
    filed[edition] = log;
    assert.ok(b.local[WEAPONS] + t.stock[WEAPONS] >= 7, `${edition}: production ran (${b.local[WEAPONS] + t.stock[WEAPONS]})`);
  }
  assert.deepEqual(filed.enhanced, filed.classic, 'the same requests at the same ticks');
});

/** three house sites waiting for wood, 4 extra free porters, nothing in the store */
function sites(edition: Edition) {
  const { w, me, t } = pimmons(edition);
  // the start set comes out of the town hall first (4.10)
  const porters = () => w.entities.filter(u => u.kind === Kind.Unit && u.town === t.id && type(u) === T.Porter);
  for (let i = 0; i < 400 && !porters().every(u => Logistics.free(u, 0)); i++) w.step();
  for (let k = 0; k < 4; k++) { const p = w.spawnUnit(me, T.Porter, t.x + 2 + k, t.y + 4, t.id); w.economy.joinTown(p, t); }
  t.stock.fill(0);
  const s: Entity[] = [];
  for (let k = 0; k < 3; k++) s.push(w.logistics.placeBuilding(t, HOUSE, ...spot(w, t, HOUSE, 6 + 3 * k))!);
  for (const b of s) assert.ok(needs(b, WOOD) >= 1, 'a house site needs wood');
  // the dispatcher passes: nothing in stock, nobody sent
  for (let i = 0; i < 45; i++) w.step();
  assert.equal(fetching(w, WOOD).length, 0);
  return { w, me, t, s, hall: w.get(t.hall)! };
}
const lackLine = (w: World) => (w.rules.get(((NATURE_GROUP << 16) | WOOD) >>> 0)?.message ?? -1);
const saidLack = (w: World, me: number, since: number) => w.events.some(e => e.race === me && e.mentor === lackLine(w) && e.tick >= since);
/** forget the advisor's per-line cooldowns (side-panel.md 1.1), so that a line can be said at once */
const freshAdvisor = (w: World) => (w as unknown as { advisorLast: Map<number, number> }).advisorLast.clear();

test('R6 A: one unit in the store sends one porter, not a herd; nothing comes back empty; Classic sends one per entry (5.3)', { skip }, () => {
  // Classic: every entry reached while the unit lies in the store gets a porter
  {
    const { w, t } = sites('classic');
    t.stock[WOOD] = 1;
    let most = 0;
    for (let i = 0; i < 25; i++) { w.step(); most = Math.max(most, fetching(w, WOOD).length); }
    assert.ok(most >= 2, `Classic: several porters walk for the one unit (${most})`);
  }
  const { w, me, t, s } = sites('enhanced');
  const open = () => s.reduce((a, b) => a + needs(b, WOOD), 0) + s.reduce((a, b) => a + underWay(w, b, WOOD), 0);
  const entries = () => t.lists[List.Construction].filter(id => s.some(b => b.id === id)).length;
  const total = open(), filed = entries();
  t.stock[WOOD] = 1;
  freshAdvisor(w);
  const t0 = w.tick;
  let most = 0;
  for (let i = 0; i < 25; i++) { w.step(); most = Math.max(most, fetching(w, WOOD).length); }
  assert.equal(most, 1, 'one porter for one unit');
  assert.equal(t.stock[WOOD], 1, 'still in the store: the promise takes nothing');
  // the next passes find the unit promised: no second porter, and no "you lack wood" either
  for (let i = 0; i < 400 && t.stock[WOOD] > 0; i++) { w.step(); assert.ok(fetching(w, WOOD).length <= 1); }
  assert.equal(t.stock[WOOD], 0, 'picked up');
  assert.ok(!saidLack(w, me, t0), 'no "you lack wood" while the unit lay in the store');
  for (let i = 0; i < 400 && open() === total; i++) w.step();
  assert.equal(open(), total - 1, 'one need served, none lost or added');
  assert.equal(entries(), filed - 1, 'no request re-filed by an empty return');
  // the real stock is 0 now: the advisor says "you lack wood" again
  freshAdvisor(w);
  const t1 = w.tick;
  for (let i = 0; i < 45; i++) w.step();
  assert.ok(saidLack(w, me, t1), '"you lack wood" with the store empty');

  // two units: two porters in one pass
  t.stock[WOOD] = 2;
  most = 0;
  for (let i = 0; i < 25; i++) { w.step(); most = Math.max(most, fetching(w, WOOD).length); }
  assert.equal(most, 2, 'two porters for two units');
  for (let i = 0; i < 400 && t.stock[WOOD] > 0; i++) w.step();
  assert.equal(t.stock[WOOD], 0);

  // a promise ends with its transport: a porter called away before the pickup frees the unit
  for (let i = 0; i < 400 && fetching(w, WOOD).length; i++) w.step();
  t.stock[WOOD] = 1;
  for (let i = 0; i < 25 && !fetching(w, WOOD).length; i++) w.step();
  const [first] = fetching(w, WOOD);
  assert.ok(first, 'a porter is on his way');
  w.logistics.cancelJob(first.u);
  let again: Entity | undefined;
  for (let i = 0; i < 25 && !again; i++) { w.step(); again = fetching(w, WOOD)[0]?.u; }
  assert.ok(again, 'the unit is promised to the next porter at the next pass');
});

test('R6 A: a porter already carrying the good still delivers directly, and the unit in the store goes to another entry in the same pass', { skip }, () => {
  const { w, me, t, s, hall } = sites('enhanced');
  // only two porters stay free: one carrying wood beside the town hall, one empty farther away
  for (const u of w.entities) if (u.kind === Kind.Unit && u.town === t.id && type(u) === T.Porter) u.group = 7;
  const [ex, ey] = w.logistics.entrance(hall);
  const carrier = w.spawnUnit(me, T.Porter, ex, ey + 1, t.id); w.economy.joinTown(carrier, t);
  carrier.carryGood = WOOD; carrier.carryAmount = 1;
  const other = w.spawnUnit(me, T.Porter, ex + 6, ey + 6, t.id); w.economy.joinTown(other, t);
  t.stock[WOOD] = 1;
  const open = () => s.reduce((a, b) => a + needs(b, WOOD) + underWay(w, b, WOOD), 0);
  const total = open();
  let cj: number[] | undefined, oj: number[] | undefined;
  for (let i = 0; i < 25 && !(cj && oj); i++) {
    w.step();
    const j = (u: Entity) => { const x = u.job ? w.sched.get(u.job) : undefined; return x && !x.cancelled && x.kind === LJ.Transport ? x.data : undefined; };
    cj ??= j(carrier); oj ??= j(other);
  }
  assert.ok(cj && oj, 'both porters got a transport in the same pass');
  assert.equal(cj![TR.Source], -1, 'the carrier goes straight to the site, without a source');
  assert.equal(cj![TR.Fetch], WOOD);
  assert.ok(s.some(b => b.id === cj![TR.Dest]));
  assert.equal(oj![TR.Source], hall.id, 'the other one fetches the unit from the store');
  assert.equal(oj![TR.Fetch], WOOD);
  for (let i = 0; i < 600 && open() > total - 2; i++) w.step();
  assert.equal(open(), total - 2, 'both units delivered (needs served, nothing re-filed)');
  assert.equal(t.stock[WOOD], 0);
  assert.equal(carrier.carryAmount + other.carryAmount, 0, 'both loads dropped at the sites');
});
