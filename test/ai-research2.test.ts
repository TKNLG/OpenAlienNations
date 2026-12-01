// Computer players, second look (December 2026, needs AN_DATA). Spec:
// docs/game/ai-diplomacy-trade.md 1.8 (gang demand, free goods), 1.11 (research cursor and
// "started" marks: not saved, research that ends early), 2.1 / 2.4 (profile 2's attack tests).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { loadMission, DATA } from './helpers/mission.ts';
import { Kind, SUB, World, type Entity } from '../src/engine/world.ts';
import { runEconomy } from '../src/engine/ai-town.ts';
import { Grp, U } from '../src/engine/ai-defs.ts';
import { PROFILES, type AiPlayer } from '../src/engine/ai.ts';
import type { Town } from '../src/engine/economy.ts';

const skip = !existsSync(`${DATA}/dv.odb`) && 'AN_DATA not set';
const WOOD = 1, STONE = 2, IRON = 3;

/** a free cell near (x, y) */
function spot(w: World, x: number, y: number, k = 0): [number, number] {
  let n = 0;
  for (let r = 0; r < 40; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    if (Math.max(Math.abs(dx), Math.abs(dy)) !== r || w.occupied(x + dx, y + dy) || !w.motion.free(x + dx, y + dy)) continue;
    if (n++ === k) return [x + dx, y + dy];
  }
  throw new Error('no free cell');
}

function player(race: number, profile: number): AiPlayer {
  return { race, profile, think: 0, army: 0, armyTown: -1, armyMembers: [], lastArmy: 0, lastMission: [0, 0, 0], discovered: [], cursor: 0,
    started: [], founding: 0, noSite: 0 };
}

/** Pimmons.mdb mission 4 with the town of `race` run as a computer town (AI jobs not scheduled) */
function computer(race: number, profile = 4) {
  const { world: w } = loadMission('Pimmons.mdb', 4, DATA, false);
  const t = w.economy.towns.find(x => x.race === race)!;
  w.economy.players[t.race]!.computer = true;
  const ps = player(t.race, profile);
  w.ai.players[t.race] = ps;
  const s = w.ai.startTown(t);
  return { w, t, ps, s };
}

const fresh = (w: World) => ({ ...w.terrain, height: w.terrain.height.slice(), cls: w.terrain.cls.slice(), tile: w.terrain.tile.slice() });

/** an invention table without the stonemason's / woodcutter's overrides, nothing researched */
function blankTable(w: World, t: Town, stonemason = -1, woodcutter = -1) {
  const p = w.economy.players[t.race]!;
  w.rules.get(((t.race << 16) | U.Stonemason) >>> 0)!.invention = stonemason;
  w.rules.get(((t.race << 16) | U.Woodcutter) >>> 0)!.invention = woodcutter;
  w.ai.prerequisites = [[], [], []];
  for (let i = 0; i < p.progress.length; i++) p.progress[i] = 0;
  t.research = -1;
  return p;
}

/** the town's project is finished: what the research step does at a completion (economy.md 4.4.1) */
function complete(w: World, t: Town): void {
  const p = w.economy.players[t.race]!;
  p.progress[t.research] = p.costs[t.research];
  t.research = -1;
  w.ai.researchDone(t);
}

test('1.11: the research cursor is not saved: 0 after a load, marks and project kept, the next completion scans from 0', { skip }, () => {
  const { w, t, ps } = computer(0);   // the Amazon town has an active laboratory
  const sm = 5;
  const p = blankTable(w, t, sm);
  w.ai.labActive(t);
  assert.equal(t.research, 0);
  // completion: the pick is entry 1 (cursor 2), the stonemason's invention overrides it: entry 1 is passed
  complete(w, t);
  assert.equal(t.research, sm, 'the override');
  assert.equal(ps.cursor, 2);
  assert.deepEqual(ps.started, [0, sm]);

  const snap = JSON.parse(JSON.stringify(w.snapshot()));
  assert.equal(snap.ai.players[t.race].cursor, 2, 'a save written with a cursor value');
  const c = World.restore(fresh(w), snap, w.rules, w.weapons);
  const ct = c.economy.towns[t.id], cps = c.ai.players[t.race]!;
  assert.equal(cps.cursor, 0, 'the cursor is 0 after the load');
  assert.deepEqual(cps.started, [0, sm], 'the marks are saved');
  assert.equal(ct.research, sm, 'the project is saved');
  assert.ok(c.sched.get(ct.researchJob) && !c.sched.get(ct.researchJob)!.cancelled, 'and so is its research job');
  assert.equal(c.economy.players[t.race]!.progress[0], p.costs[0]);

  // the game that was not loaded goes on behind the passed entry; the loaded one finds it again
  complete(w, t);
  assert.equal(t.research, 2, 'not loaded: the scan goes on at the cursor');
  complete(c, ct);
  assert.equal(ct.research, 1, 'loaded: the scan starts at 0 and takes the passed entry');
  assert.equal(cps.cursor, 2);
});

test('1.11: with two researching towns the scan can end with inventions open; only a laboratory activation resumes', { skip }, () => {
  const { w, t: a, ps } = computer(0);
  const p = blankTable(w, a);
  const n = p.costs.length;
  // six open entries: 3 needs 1, 5 needs 3; the rest of the table is known
  for (let i = 6; i < n; i++) p.progress[i] = p.costs[i];
  const pre: number[][] = p.costs.map(() => []);
  pre[3] = [1]; pre[5] = [3];
  w.ai.prerequisites[a.race] = pre;
  // a second town of the race (only its research fields matter here)
  const b: Town = { ...a, id: w.economy.towns.length + 7, research: -1, researchJob: 0 };

  w.ai.labActive(a);
  assert.equal(a.research, 0);
  w.ai.labActive(b);   // cursor back to 0: entry 0 is marked, B takes 1
  assert.equal(b.research, 1);
  assert.equal(a.research, 0, 'the other town keeps its project');
  assert.equal(ps.cursor, 2);
  complete(w, a);
  assert.equal(a.research, 2);
  complete(w, a);      // 3 needs 1, which is only in progress (in B): passed
  assert.equal(a.research, 4, 'a started prerequisite does not count');
  assert.equal(ps.cursor, 5);
  complete(w, a);      // 5 needs 3: passed; the cursor reaches the end
  assert.equal(a.research, -1);
  assert.equal(ps.cursor, n);
  complete(w, b);
  assert.equal(b.research, -1);
  assert.deepEqual(ps.started, [0, 1, 2, 4], '3 and 5 were never started');
  assert.ok(!w.economy.researched(p, 3) && !w.economy.researched(p, 5));

  // a load sets the cursor to 0 but picks nothing
  w.ai.resetCursors();
  assert.equal(ps.cursor, 0);
  assert.equal(a.research, -1);
  // a laboratory becoming active again picks the passed entry
  w.ai.labActive(a);
  assert.equal(a.research, 3);
  complete(w, a);
  assert.equal(a.research, 5);
});

test('1.11: a project replaced by a laboratory activation stays marked and is never picked again', { skip }, () => {
  const { w, t, ps } = computer(0);
  const p = blankTable(w, t);
  const n = p.costs.length;
  for (let i = 4; i < n; i++) p.progress[i] = p.costs[i];
  w.ai.labActive(t);
  assert.equal(t.research, 0);
  w.ai.labActive(t);   // the laboratory lost its operator and got him back
  assert.equal(t.research, 1, 'the running project is replaced');
  const seen: number[] = [];
  while (t.research >= 0) { seen.push(t.research); complete(w, t); }
  assert.deepEqual(seen, [1, 2, 3]);
  assert.ok(!w.economy.researched(p, 0), 'entry 0 stays open for good');
  assert.ok(ps.started.includes(0));
  // not even a further activation returns it: the mark stays
  w.ai.labActive(t);
  assert.equal(t.research, -1);
});

test('1.8: the gang demand depends on race and population only, never on the stock', { skip }, () => {
  const sizes = (race: number, P: number, wood: number, stone: number) => {
    const { w, t, s } = computer(race);
    t.population = P;
    t.stock[WOOD] = wood; t.stock[STONE] = stone;
    const job = w.sched.get(s.economy)!;
    job.data[0] = 1; runEconomy(w.ai, job);
    return [s.A[U.Woodcutter], s.A[U.Stonemason], s.A[U.Hunter]];
  };
  // Sajiki 3 / 3: one each up to 15 people, three each from 16 on; hunters P / 10, at most 3
  assert.deepEqual(sizes(2, 79, 0, 0), [3, 3, 3], 'empty store');
  assert.deepEqual(sizes(2, 79, 25, 25), [3, 3, 3], 'full store');
  assert.deepEqual(sizes(2, 16, 0, 25), [3, 3, 1]);
  assert.deepEqual(sizes(2, 15, 0, 0), [1, 1, 1]);
  assert.deepEqual(sizes(2, 8, 0, 0), [1, 1, 0], 'small towns: still one each');
  // Amazons 4 / 2
  assert.deepEqual(sizes(0, 15, 0, 0), [2, 1, 1]);
  assert.deepEqual(sizes(0, 16, 0, 0), [4, 2, 1]);
  assert.deepEqual(sizes(0, 16, 25, 25), [4, 2, 1]);
});

test('1.8: no wood gift while the woodcutters find a tree; no conversion and no rand() with the iron store full', { skip }, () => {
  const { w, t, s } = computer(2);
  const cell = (e: Entity): [number, number] => [Math.floor(e.x / SUB), Math.floor(e.y / SUB)];
  const near = (e: Entity) => { const [x, y] = cell(e); return Math.abs(w.ai.wrap(x - t.x)) <= 20 && Math.abs(w.ai.wrap(y - t.y)) <= 20; };
  assert.ok(w.entities.some(e => e.kind === Kind.Nature && e.alive && w.rules.get(e.oid)?.cls === 8 && near(e)), 'a tree in the square around the town');
  // one woodcutter in the gang, nobody else
  for (const e of w.entities) if (e.kind === Kind.Unit && e.town === t.id && (e.oid & 0xffff) === U.Woodcutter) e.group = Grp.Defence;
  const cutter = w.spawnUnit(t.race, U.Woodcutter, ...spot(w, t.x + 4, t.y + 4), t.id);
  cutter.group = Grp.Economy;
  s.gangs = { [U.Woodcutter]: [cutter.id] };
  const job = w.sched.get(s.economy)!;
  const phase0 = () => { job.data[0] = 0; runEconomy(w.ai, job); };
  let draws = 0;
  const rand = w.ai.rand.bind(w.ai);
  w.ai.rand = () => { draws++; return rand(); };

  const cap = t.capacity;
  assert.ok(cap >= 20);
  t.stock[WOOD] = 0; t.stock[IRON] = cap;
  phase0();
  assert.equal(t.stock[WOOD], 0, 'the search found a tree: no gift, although the store is empty');
  assert.ok(cutter.job !== 0, 'the woodcutter was sent');
  assert.equal(t.stock[IRON], cap);
  assert.equal(draws, 0, 'iron space not above 5: nothing drawn');
  // iron space 5 is still not enough, even with wood
  t.stock[WOOD] = 10; t.stock[IRON] = cap - 5;
  phase0();
  assert.deepEqual([t.stock[WOOD], t.stock[IRON], draws], [10, cap - 5, 0]);
  // space 6: one draw per run
  t.stock[IRON] = cap - 6;
  phase0();
  assert.equal(draws, 1);

  // no gang: the search fails at once; the gift sets 2, and only at a stock of exactly 0
  w.combat.die(cutter);
  s.gangs = { [U.Woodcutter]: [] };
  t.stock[WOOD] = 1;
  phase0();
  assert.equal(t.stock[WOOD], 1, 'stock 1: no gift');
  t.stock[WOOD] = 0;
  phase0();
  assert.equal(t.stock[WOOD], 2, 'stock 0 and nothing found: set to 2');
  assert.equal(draws, 1, 'the gift run converts nothing and draws nothing');
});

// the private routine under test
type AiPrivate = { considerAttack(ps: AiPlayer, cands: Entity[], prof: unknown): void };
const priv = (w: World) => w.ai as unknown as AiPrivate;

test('2.1: strength is 500 plus the weapon maximum of every hunter, soldier and saboteur of the nation', { skip }, () => {
  const { w, t } = computer(2, 2);
  const before = w.ai.strength(t.race);
  const max = (type: number) => w.weapons[w.rules.get(((t.race << 16) | type) >>> 0)!.weapon].max;
  const hunters = [0, 1].map(i => w.spawnUnit(t.race, U.Hunter, ...spot(w, t.x + 5, t.y + 5, i), t.id));
  w.spawnUnit(t.race, U.Archer, ...spot(w, t.x + 5, t.y + 5, 2), t.id);
  assert.equal(w.ai.strength(t.race), before + 2 * max(U.Hunter) + max(U.Archer));
  // what the unit does or which group it is in makes no difference
  hunters[0].group = Grp.Defence; hunters[1].group = Grp.Army;
  assert.equal(w.ai.strength(t.race), before + 2 * max(U.Hunter) + max(U.Archer));
  w.spawnUnit(t.race, U.Porter, ...spot(w, t.x + 5, t.y + 5, 3), t.id);
  assert.equal(w.ai.strength(t.race), before + 2 * max(U.Hunter) + max(U.Archer), 'civilians count nothing');
});

test('2.4: profile 2 needs candidates, the cooldown, hostility, more than 1.5 x the human\'s strength and a known human town, in this order', { skip }, () => {
  const { w, t, ps } = computer(2, 2);
  const human = w.ai.human();
  const ht = w.economy.towns.find(x => x.race === human && x.alive)!;
  assert.ok(human >= 0 && human !== t.race && ht && w.ai.hostile(t.race, human), 'a hostile human with a town');
  const cands = [0, 1, 2].map(i => w.spawnUnit(t.race, U.Hunter, ...spot(w, t.x + 5, t.y + 5, i), t.id));
  let draws = 0;
  w.ai.rand = () => { draws++; return 0; };
  let mine = 1501, theirs = 1000;
  w.ai.strength = (race: number) => (race === t.race ? mine : theirs);
  const attempt = () => { priv(w).considerAttack(ps, cands, PROFILES[2]); return ps.army !== 0; };
  ps.discovered = [t.id, ht.id];
  w.tick = 100;

  // cooldown: tick - last army run must be above 15 (Sajiki factor 1)
  ps.lastArmy = 85;
  assert.equal(attempt(), false, 'cooldown not over');
  ps.lastArmy = 84;
  // candidate count must be above min(20, tick / 30000)
  w.tick = 90000; ps.lastArmy = 0;   // threshold 3
  assert.equal(attempt(), false, '3 candidates are not more than 3');
  w.tick = 89999;                    // threshold 2
  // ceasefire: not hostile
  const rel = w.diplomacy.relation(t.race, human);
  w.diplomacy.setRelation(t.race, human, 2);
  assert.equal(attempt(), false, 'ceasefire');
  w.diplomacy.setRelation(t.race, human, rel);
  // strength: strictly more than 1.5 times
  mine = 1500;
  assert.equal(attempt(), false, 'exactly 1.5 times is not enough');
  mine = 1501;
  // a known town of the human
  ps.discovered = [];
  assert.equal(attempt(), false, 'no known town');
  ps.discovered = [t.id];
  assert.equal(attempt(), false, 'only its own town known');
  assert.equal(draws, 0, 'no failed test draws rand()');
  assert.ok(cands.every(u => u.group === Grp.None), 'the candidates stay free');

  ps.discovered = [t.id, ht.id];
  assert.equal(attempt(), true, 'all tests pass');
  assert.equal(ps.armyTown, ht.id);
  assert.deepEqual(ps.armyMembers, cands.map(u => u.id), 'every candidate goes, no cut');
  assert.equal(draws, 2, 'the tactic and the first-run delay');
});
