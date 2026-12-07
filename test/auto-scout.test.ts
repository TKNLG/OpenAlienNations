// The player's auto-scout (docs/game/enhanced-edition.md R8): the human nations' knowledge (Enhanced
// only, separate from the vision switch's), the command and its checks, the walk to unexplored land,
// what ends it, the snapshot round trip (also from a save of version 32) and two worlds given the
// same commands staying equal. Needs AN_DATA.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { DATA, rulesOf } from './helpers/mission.ts';
import { World, SUB, type Entity, type WorldSnapshot } from '../src/engine/world.ts';
import { parseMdb } from '../src/formats/mission.ts';
import { parseOs } from '../src/formats/os.ts';
import { parseIdb } from '../src/formats/idb.ts';
import { CLASS_TILESET } from '../src/world/terrain.ts';
import { buildGeneratedWorld } from '../src/world/free-play.ts';
import { applyFreePlay, spDefaults } from '../src/client/frontend/freeplay.ts';
import { autoScouting, autoScoutJob, scoutGoal, SCOUT } from '../src/engine/auto-scout.ts';
import { SIGHT_EVERY } from '../src/engine/ai-plus/sight.ts';

const skip = !existsSync(`${DATA}/dv.odb`) && 'AN_DATA not set';
const RACE_DIRS = ['AMAZONS', 'PIMONS', 'SAJIKI'];
const HUMAN = 0;

/** a free-play world: race 0 a human player, the others computer players (or, `humansOnly`, absent) */
function generated(seed: number, humansOnly: boolean) {
  const rules = rulesOf(DATA, false);
  const pick = CLASS_TILESET.map(name => parseOs(readFileSync(`${DATA}/${name}.os`)).pick);
  const idb = RACE_DIRS.map(d => parseIdb(readFileSync(`${DATA}/${d}/DV.idb`)));
  const hallOf = (race: number) => { const r = rules.rules.get(((race << 16) | 40) >>> 0); return r ? { sizeX: r.sizeX, sizeY: r.sizeY, radius: r.radius || 25 } : undefined; };
  const base = parseMdb(readFileSync(`${DATA}/Infinite.mdb`))[0];
  const m0 = applyFreePlay(base, spDefaults(), seed);
  // the map is generated with a computer player's start (a town) for every nation; the world then
  // takes race 0 as the human player (a human's free-play start is only a founder)
  const races = m0.races.map((r, i) => (i === HUMAN || !humansOnly ? { ...r, present: true, computer: true } : { ...r, present: false }));
  const g = buildGeneratedWorld({ ...m0, races }, { player: HUMAN, hallOf, pick });
  const m = { ...m0, races: races.map((r, i) => (i === HUMAN ? { ...r, computer: false } : r)) };
  return { rules, idb, m, g };
}
function world(edition: 'enhanced' | 'classic', opts: { seed?: number; humansOnly?: boolean } = {}): World {
  const { rules, idb, m, g } = generated(opts.seed ?? 1, !!opts.humansOnly);
  return new World(g.terrain, g.result.objects, rules.rules, {
    races: m.races, costs: idb.map(l => l.map(i => i.cost)), prerequisites: idb.map(l => l.map(i => i.prerequisites)),
    goals: m.goals, weapons: rules.weapons, orders: [], lists: g.result.lists, edition,
  });
}
function restore(snap: WorldSnapshot, opts: { seed?: number; humansOnly?: boolean } = {}): World {
  const { rules, g } = generated(opts.seed ?? 1, !!opts.humansOnly);
  return World.restore(g.terrain, JSON.parse(JSON.stringify(snap)) as WorldSnapshot, rules.rules, rules.weapons);
}
const steps = (w: World, n: number) => { for (let i = 0; i < n; i++) w.step(); };
const cell = (e: Entity): [number, number] => [Math.floor(e.x / SUB), Math.floor(e.y / SUB)];
const hall = (w: World, race: number) => w.economy.towns.find(t => t && t.alive && t.race === race)!;
/** a scout of `race` on a free cell near its town hall */
function scout(w: World, race = HUMAN): Entity {
  const t = hall(w, race);
  for (let d = 3; d < 20; d++) for (let dy = -d; dy <= d; dy++) for (let dx = -d; dx <= d; dx++) {
    const x = (t.x + dx) & (w.size - 1), y = (t.y + dy) & (w.size - 1);
    if (Math.max(Math.abs(dx), Math.abs(dy)) !== d || !w.motion.free(x, y)) continue;
    const u = w.spawn({ cls: 0, group: race, type: SCOUT, owner: -1, x, y, z: 0 });
    u.town = t.id; u.home = t.id;
    return u;
  }
  throw new Error('no free cell');
}
/** a command as a player sends it: applied at the start of the next tick */
const run = (w: World, c: Parameters<World['schedule']>[0]) => { w.schedule(c); w.step(); };
const explore = (w: World, ids: number[], player = HUMAN) => run(w, { type: 'unit', player, ids, action: 'explore' });
const explored = (w: World) => { const n = w.scouting!.nation(HUMAN)!; let c = 0; for (const v of n.explored) c += v; return c; };

test('auto-scout: the human nations\' knowledge exists only in Enhanced worlds, apart from the vision switch', { skip }, () => {
  const w = world('enhanced');
  assert.ok(w.scouting, 'an Enhanced world with a human nation keeps one');
  assert.deepEqual([0, 1, 2].map(r => !!w.scouting!.nation(r)), [true, false, false], 'for the human nation only');
  assert.ok(explored(w) > 0, 'updated at the start: the town is explored');
  assert.ok(!w.ai.plus.sight, 'the vision switch stays off (no computer-nation knowledge)');
  assert.equal(world('classic').scouting, undefined, 'none in Classic');
});

test('auto-scout: Classic ignores the command; Enhanced takes only own scouts on the map', { skip }, () => {
  const c = world('classic'), cs = scout(c);
  explore(c, [cs.id]);
  assert.equal(cs.job, 0, 'Classic: no job');
  const w = world('enhanced'), s = scout(w);
  const foreign = scout(w, 1), porter = w.entities.find(e => e.kind === 0 && e.owner === HUMAN && (e.oid & 0xffff) !== SCOUT)!;
  explore(w, [s.id, foreign.id, porter.id]);
  assert.ok(autoScouting(w, s), 'own scout explores');
  assert.ok(!autoScouting(w, foreign), 'a foreign scout is not commanded');
  assert.ok(!autoScouting(w, porter), 'only scouts');
  explore(w, [foreign.id], 1);
  assert.ok(autoScouting(w, foreign), 'its own player may (multiplayer)');
});

test('auto-scout: the scout walks to unexplored land, and the nation explores far more than with an idle scout', { skip }, () => {
  const a = world('enhanced'), b = world('enhanced');
  const sa = scout(a); scout(b);
  explore(a, [sa.id]);
  steps(a, 6); steps(b, 6);
  const j = autoScoutJob(a, sa)!;
  assert.ok(j.data[2] === 1, 'a walk was made');
  assert.ok(!a.scouting!.explored(HUMAN, j.data[0], j.data[1]), 'toward a cell the nation has not explored');
  const before = explored(a);
  steps(a, 4000); steps(b, 4000);
  assert.ok(autoScouting(a, sa), 'still exploring');
  assert.ok(explored(a) > before * 2, `explored ${before} -> ${explored(a)}`);
  assert.ok(explored(a) > explored(b) * 1.5, `auto-scout ${explored(a)} against idle ${explored(b)}`);
});

test('auto-scout: a move, go home or the stop button ends it', { skip }, () => {
  const w = world('enhanced'), s = scout(w);
  explore(w, [s.id]); steps(w, 20);
  const [x, y] = cell(s);
  run(w, { type: 'move', player: HUMAN, ids: [s.id], x: x + 3, y });
  assert.ok(!autoScouting(w, s), 'a move order ends it');
  explore(w, [s.id]); steps(w, 20);
  run(w, { type: 'unit', player: HUMAN, ids: [s.id], action: 'home', town: hall(w, HUMAN).id });
  assert.ok(!autoScouting(w, s), 'go home ends it');
  explore(w, [s.id]); steps(w, 20);
  run(w, { type: 'unit', player: HUMAN, ids: [s.id], action: 'stopExplore' });
  assert.ok(!autoScouting(w, s), 'the stop button ends it');
  assert.equal(s.job, 0);
});

test('auto-scout: a goal is never a cell the nation explored, within the scout\'s own sight, or given up', { skip }, () => {
  const w = world('enhanced'), s = scout(w);
  const g = scoutGoal(w, w.scouting!, HUMAN, s)!;
  assert.ok(g && !w.scouting!.explored(HUMAN, g[0], g[1]));
  const radius = w.rules.get(s.oid)!.radius;
  assert.ok(w.logistics.dist(...cell(s), g[0], g[1]) > radius);
  w.scouting!.giveUp(HUMAN, g[0], g[1]);
  const g2 = scoutGoal(w, w.scouting!, HUMAN, s)!;
  assert.ok(g2[0] !== g[0] || g2[1] !== g[1], 'a given-up goal is not chosen again');
});

test('auto-scout: snapshot round trip mid-exploration, and a save of version 32 loads with the knowledge started', { skip }, () => {
  const w = world('enhanced'), s = scout(w);
  explore(w, [s.id]);
  steps(w, 777);   // not a multiple of the update cadence
  assert.notEqual(w.tick % SIGHT_EVERY, 0);
  const snap = w.snapshot();
  assert.ok(snap.scouting, 'saved');
  const r = restore(snap);
  assert.equal(r.hash(), w.hash(), 'restored as it was');
  steps(w, 1500); steps(r, 1500);
  assert.equal(r.hash(), w.hash(), 'and goes on the same');
  // a version 32 save (before the knowledge existed): it starts from what the nation sees now
  const old = JSON.parse(JSON.stringify(snap)) as WorldSnapshot;
  old.v = 32; delete old.scouting;
  const o = restore(old);
  assert.ok(o.scouting?.nation(HUMAN), 'started at the load');
  assert.ok(autoScouting(o, o.get(s.id)!), 'the scout keeps exploring');
  steps(o, 200);
  // Classic saves stay without it
  const c = world('classic');
  assert.equal(c.snapshot().scouting, undefined);
  assert.equal(restore(c.snapshot()).scouting, undefined);
});

test('auto-scout: two worlds given the same commands stay equal (lockstep), also with no computer player', { skip }, () => {
  for (const humansOnly of [false, true]) {
    const a = world('enhanced', { humansOnly }), b = world('enhanced', { humansOnly });
    const sa = scout(a), sb = scout(b);
    assert.equal(sa.id, sb.id);
    steps(a, 30); steps(b, 30);
    explore(a, [sa.id]); explore(b, [sb.id]);
    for (let k = 0; k < 10; k++) { steps(a, 200); steps(b, 200); assert.equal(a.hash(), b.hash(), `tick ${a.tick}`); }
    assert.ok(autoScouting(a, sa), humansOnly ? 'the scout job runs without computer players' : 'still exploring');
    assert.ok(a.logistics.dist(...cell(sa), hall(a, HUMAN).x, hall(a, HUMAN).y) > 15, 'and the scout got away from home');
  }
});

test('auto-scout: started while walking, the scout leaves its walk and explores', { skip }, () => {
  const w = world('enhanced'), s = scout(w);
  const [x, y] = cell(s);
  run(w, { type: 'move', player: HUMAN, ids: [s.id], x: x + 30, y: y + 30 });
  steps(w, 5);
  assert.ok(s.path, 'walking to the move goal');
  explore(w, [s.id]);
  steps(w, 30);
  const j = autoScoutJob(w, s)!;
  assert.ok(j && j.data[2] === 1 && j.data[3] >= 1, 'a leg was made');
  assert.ok(!w.scouting!.explored(HUMAN, j.data[0], j.data[1]), 'toward unexplored land');
  assert.ok(s.goalX !== ((x + 30) & (w.size - 1)) || s.goalY !== ((y + 30) & (w.size - 1)), 'not to the move goal');
});

test('auto-scout: an attacked scout flees, still counts as exploring, and explores on afterwards', { skip }, () => {
  const w = world('enhanced'), s = scout(w);
  explore(w, [s.id]); steps(w, 20);
  const j = autoScoutJob(w, s)!, legs = j.data[3];
  // an enemy next to it strikes at it (combat.md 7.3: an unarmed unit flees)
  const [x, y] = cell(s);
  const a = w.spawn({ cls: 0, group: 1, type: SCOUT, owner: -1, x: x + 2, y, z: 0 });
  w.combat.attacked(s, a);
  assert.notEqual(s.job, j.id, 'the flight is the current job');
  assert.ok(s.suspended.includes(j.id), 'the scout job waits behind it');
  assert.ok(autoScouting(w, s), 'and still counts (button frame, status)');
  let k = 0;
  while (s.job !== j.id && k++ < 2000) w.step();
  assert.equal(s.job, j.id, `resumed after ${k} ticks`);
  steps(w, 400);
  assert.ok(autoScouting(w, s));
  assert.ok(autoScoutJob(w, s)!.data[3] > legs, 'and made further legs');
});
