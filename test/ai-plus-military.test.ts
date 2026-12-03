// The Enhanced Edition's military and diplomacy (docs/game/enhanced-edition.md 2.9, 2.10, 2.11):
// the defence floor, an army that gathers and waits for superiority, marches as a group and
// retreats when losing, raids within the loss budget, nothing against nations that are not
// hostile, opinion-driven offers with hysteresis and minimum durations, the transport-request cap
// (gone in Enhanced, kept in Classic), and an Enhanced snapshot round trip with the state.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { setupOf, DATA, GOLD, HAS_GOLD, dataReader, rulesOf } from './helpers/mission.ts';
import { World, type Entity } from '../src/engine/world.ts';
import { parseMdb, parseDvm } from '../src/formats/mission.ts';
import { parseOs } from '../src/formats/os.ts';
import { parseOdb } from '../src/formats/odb.ts';
import { generateTerrain, CLASS_TILESET } from '../src/world/terrain.ts';
import { aoPickTables } from '../src/world/addon-terrain.ts';
import { buildGeneratedWorld } from '../src/world/free-play.ts';
import { animalTypeCount } from '../src/formats/addon.ts';
import { applyFreePlay, spDefaults } from '../src/client/frontend/freeplay.ts';
import { Grp, AiJob } from '../src/engine/ai-defs.ts';
import type { AiPlayer } from '../src/engine/ai.ts';
import {
  militaryThink, militaryRun, armyRun, milNation, milTown, defenceFloor, defenceHeads, attackReady, raidBudget, minArmy,
  type MilNation,
} from '../src/engine/ai-plus/military.ts';
import { desiredState, mayOffer, opinionTarget, newDipNation, diplomacyThink, MIN_CHANGE, MIN_PEACE, type Factors } from '../src/engine/ai-plus/diplomacy.ts';
import { findSite, siteOk, ruleOf, MINE_RINGS } from '../src/engine/ai-plus/sites.ts';
import { ring } from '../src/engine/ai-defs.ts';

const skip = !existsSync(`${DATA}/dv.odb`) && 'AN_DATA not set';
const skipGold = !HAS_GOLD && 'AN_GOLD data not found';
const A = 0, P = 1;
const HUNTER = 17, ARCHER = 29, SWORD = 31, WOODCUTTER = 19;

/** Pimmons mission 7 (128 x 128): the Amazons a computer town at (8, 1), the Pimmons the human town at (74, 100); no AI started */
function mission(edition: 'classic' | 'enhanced' = 'enhanced'): World {
  const m = parseMdb(readFileSync(`${DATA}/Pimmons.mdb`)).find(x => x.order === 7)!;
  const pick = CLASS_TILESET.map(name => parseOs(readFileSync(`${DATA}/${name}.os`)).pick);
  const terrain = generateTerrain(m.seed, m.sizeBits, pick);
  const objects = parseDvm(readFileSync(`${DATA}/${m.mapFile.replace(/\\/g, '/')}`));
  const rules = parseOdb(readFileSync(`${DATA}/dv.odb`));
  return new World(terrain, objects, rules, { ...setupOf(m), ai: false, edition });
}

function player(race: number, profile: number): AiPlayer {
  return { race, profile, think: 0, army: 0, armyTown: -1, armyMembers: [], lastArmy: 0, lastMission: [0, 0, 0], discovered: [], cursor: 0, started: [], founding: 0, noSite: 0 };
}

const jobKind = (w: World, e: Entity) => (e.job ? w.sched.get(e.job)?.kind ?? 0 : 0);

/** free cells around (x, y) at a distance in [lo, hi) (square rings) */
function cells(w: World, x: number, y: number, lo: number, hi: number, n: number): [number, number][] {
  const out: [number, number][] = [];
  for (let r = lo; r < hi && out.length < n; r++) for (let dy = -r; dy <= r && out.length < n; dy++) for (let dx = -r; dx <= r && out.length < n; dx++) {
    if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
    const cx = (x + dx + w.size) % w.size, cy = (y + dy + w.size) % w.size;
    if (w.occupied(cx, cy) || !w.motion.free(cx, cy)) continue;
    out.push([cx, cy]);
  }
  assert.equal(out.length, n, 'enough free cells');
  return out;
}

/** the Amazons as an Enhanced computer player (profile 0 unless given), every armed unit of both nations removed, the pair hostile */
function setup(profile = 0, edition: 'classic' | 'enhanced' = 'enhanced') {
  const w = mission(edition);
  for (const e of [...w.entities]) if (e.kind === 0 && e.alive && e.owner >= 0 && w.ai.power(e) > 0) w.combat.die(e);
  const home = w.economy.towns[0], foe = w.economy.towns[1];
  assert.equal(home.race, A); assert.equal(foe.race, P);
  const ps = player(A, profile);
  w.ai.players[A] = ps;
  w.ai.startTown(home);
  w.diplomacy.setRelation(A, P, 0);
  return { w, ps, home, foe, plus: w.ai.plus, m: milNation(w.ai.plus, A) };
}

const spawn = (w: World, race: number, type: number, at: [number, number][], town: number) => at.map(([x, y]) => w.spawnUnit(race, type, x, y, town));
const powerOf = (w: World, l: Entity[]) => l.reduce((a, e) => a + w.ai.power(e), 0);

test('defence floor: the power of P / 10 heads (with the personality factor) or 1.2 x the threat; the strongest units of the town are kept, the rest join the field army', { skip }, () => {
  assert.equal(defenceHeads(50, 100), 5, 'the original budget P / 10');
  assert.equal(defenceHeads(50, 160), 8, 'the builder keeps more');
  assert.equal(defenceFloor(20000, 0), 20000);
  assert.equal(defenceFloor(20000, 100000), 120000, 'the threat wins when larger');
  const { w, plus, home } = setup(0);
  const hunters = spawn(w, A, HUNTER, cells(w, home.x, home.y, 4, 12, 8), home.id);
  const archers = spawn(w, A, SWORD, cells(w, home.x, home.y, 4, 12, 3), home.id);
  // the town's two small outposts lost their garrisons: archers stay free for the garrison requests
  const free = spawn(w, A, ARCHER, cells(w, home.x, home.y, 4, 12, 2), home.id);
  const s = w.ai.town(home.id)!;
  const job = w.sched.get(s.military)!;
  // a recent threat of 10,000 (the town is too small for defence heads of its own)
  Object.assign(milTown(plus, home.id), { thr: 10000, thrT: w.tick });
  militaryRun(plus, job);
  const floor = milTown(plus, home.id).floor;
  assert.equal(floor, 12000, '1.2 x the threat');
  const def = [...hunters, ...archers].filter(u => u.group === Grp.Defence);
  assert.ok(powerOf(w, def) >= floor, 'the defence group reaches the floor');
  const weakest = Math.min(...def.map(u => w.ai.power(u)));
  assert.ok(powerOf(w, def) - weakest < floor, 'and is not larger than needed');
  assert.ok(def.every(u => archers.includes(u)), 'the strongest units first');
  assert.ok(free.every(u => u.group === Grp.None), 'archers for open garrison places stay free');
  assert.ok([...hunters, ...archers].filter(u => u.group !== Grp.Defence).every(u => u.group === Grp.Army), 'the others join the field army');
  // a hostile group near the town raises the floor: everybody stays at home
  spawn(w, P, SWORD, cells(w, home.x, home.y, 18, 24, 6), w.economy.towns[1].id);
  militaryRun(plus, job);   // phase 1: the threat is measured
  militaryRun(plus, job);   // phase 0: the group
  assert.ok(milTown(plus, home.id).floor >= 6 * 15500, 'floor follows 1.2 x the threat');
  assert.ok([...hunters, ...archers].every(u => u.group === Grp.Defence), 'all in the defence group');
});

test('the army waits for superiority, gathers at the rally, marches as a group and attacks only after most arrived at the staging point', { skip }, () => {
  assert.equal(attackReady(100, 8, 100, 120, 8), false, 'below 1.2 x');
  assert.equal(attackReady(120, 8, 100, 120, 8), true);
  assert.equal(attackReady(500, 7, 100, 120, 8), false, 'too few units');
  assert.equal(minArmy(5, 0), 8); assert.ok(minArmy(5, 200000) > 8, 'the escalating army grows with time');
  const { w, plus, ps, home, foe, m } = setup(0);
  const guards = spawn(w, P, SWORD, cells(w, foe.x, foe.y, 3, 8, 4), foe.id);
  militaryThink(plus, ps);
  assert.ok(m.rx || m.ry, 'a rally point');
  assert.equal(w.territory.ownerAt(m.rx, m.ry), home.id, 'inside the home territory');
  const army = spawn(w, A, HUNTER, cells(w, m.rx, m.ry, 0, 4, 10), home.id);
  for (const u of army) u.group = Grp.Army;
  militaryThink(plus, ps);
  assert.equal(m.ph, 0, '10 hunters (52,500) against 4 swordsmen (62,000): no attack');
  for (const g of guards.slice(1)) w.combat.die(g);
  militaryThink(plus, ps);
  assert.equal(m.ph, 1, 'superior now: the army marches');
  assert.equal(m.tgt, foe.id);
  assert.deepEqual([...m.mem].sort((a, b) => a - b), army.map(u => u.id).sort((a, b) => a - b), 'the gathered units');
  assert.equal(m.st[0], 1);
  assert.ok(army.every(u => u.path && jobKind(w, u) !== 0x08), 'every member walks; nobody attacks yet');
  const goals = new Set(army.map(u => `${u.goalX},${u.goalY}`));
  assert.equal(goals.size, army.length, 'each member to its own cell of the spiral');
  assert.ok(w.ai.distTo(army[0], m.sx, m.sy) > 20, 'the staging point is farther than one leg');
  const owner = w.economy.town(w.territory.ownerAt(m.sx, m.sy));
  assert.ok(!owner || owner.race !== P, 'staging outside the target territory');
  // run until the attack starts: at that moment most members stand at the staging point (or the wait ran out)
  let started = -1;
  for (let i = 0; i < 12000 && started < 0; i++) {
    w.step();
    if (m.ph === 1) assert.ok(!army.some(u => jobKind(w, u) === 0x08 && w.get(w.sched.get(u.job)!.data[0])?.owner === P), 'no attack before the staging point');
    if (m.ph === 2) started = w.tick;
  }
  assert.ok(started > 0, 'the attack started');
  const near = army.filter(u => u.alive && w.ai.distTo(u, m.sx, m.sy) <= 10).length;
  assert.ok(near * 10 >= army.length * 7, `most members at the staging point (${near} of ${army.length})`);
});

test('an army retreats when its power falls below 0.7 x the enemy near the target; the town is avoided for a while', { skip }, () => {
  const { w, plus, ps, foe, m } = setup(0);
  militaryThink(plus, ps);
  const mem = spawn(w, A, HUNTER, cells(w, foe.x, foe.y, 10, 14, 4), 0);
  spawn(w, P, SWORD, cells(w, foe.x, foe.y, 3, 8, 6), foe.id);
  for (const u of mem) u.group = Grp.Army;
  Object.assign(m, { ph: 2, tgt: foe.id, tx: foe.x, ty: foe.y, sx: foe.x, sy: foe.y, mem: mem.map(u => u.id), n0: 4, leg: w.tick });
  const job = w.sched.get(m.job)!;
  assert.equal(job.kind, AiJob.Army);
  assert.equal(armyRun(plus, job), 50);
  assert.equal(m.ph, 0, 'the army ended');
  assert.equal(m.st[3], 1, 'as a retreat');
  assert.deepEqual(m.back, [foe.id, w.tick]);
  assert.ok(mem.every(u => u.group === Grp.Army && u.path), 'members back to the field army, walking to the rally');
  // the town is not a target while the retreat is fresh
  militaryThink(plus, ps);
  assert.equal(m.aim, -1, 'no target within 6,000 ticks of the retreat');
});

test('raids: 2..4 fast units go for a civilian far from defenders, only while the loss budget allows it', { skip }, () => {
  assert.equal(raidBudget([3, 0, 0, 0, 0, 0], [1, 0, 0, 0, 0, 0]), false, 'a third lost: no more');
  assert.equal(raidBudget([4, 0, 0, 0, 0, 0], [1, 0, 0, 0, 0, 0]), true);
  assert.equal(raidBudget([0, 0, 0, 0, 0, 3], [0, 0, 0, 0, 0, 0]), true, 'the whole 18,000-tick window counts');
  const { w, plus, ps, home, foe, m } = setup(0);
  militaryThink(plus, ps);
  const pool = [...spawn(w, A, HUNTER, cells(w, m.rx, m.ry, 0, 3, 4), home.id), ...spawn(w, A, SWORD, cells(w, m.rx, m.ry, 3, 5, 2), home.id)];
  for (const u of pool) u.group = Grp.Army;
  const [vx, vy] = cells(w, foe.x, foe.y, 30, 40, 1)[0];
  w.spawnUnit(P, WOODCUTTER, vx, vy, foe.id);
  m.rl = [9, 0, 0, 0, 0, 0];
  militaryThink(plus, ps);   // counts the new fighters as trained
  assert.equal(m.tr[0], 6, 'six fighters trained');
  m.tr = [6, 0, 0, 0, 0, 0]; m.rl = [2, 0, 0, 0, 0, 0];
  militaryThink(plus, ps);
  assert.equal(m.raids.length, 0, '2 of 6 lost: no raid');
  m.rl = [1, 0, 0, 0, 0, 0];
  militaryThink(plus, ps);
  assert.equal(m.raids.length, 1, 'within the budget: a raid');
  assert.equal(m.st[1], 1);
  assert.equal(m.ph, 0, '6 units are no army');
  const party = m.raids[0].slice(4).map(id => w.get(id)!);
  assert.ok(party.length >= 2 && party.length <= 4);
  assert.ok(party.every(u => u.oid === pool[0].oid), 'hunters only (fast units)');
  assert.ok(party.every(u => u.path), 'on the way');
  const tg = w.get(m.raids[0][0]);
  assert.ok(tg && tg.owner === P, 'the target is a Pimmon civilian or site');
  // the next one waits for the personality's interval
  militaryThink(plus, ps);
  assert.equal(m.st[1], 1);
});

test('a raider that dies counts against the raid budget', { skip }, () => {
  const { w, plus, ps, home, foe, m } = setup(0);
  militaryThink(plus, ps);
  const party = spawn(w, A, HUNTER, cells(w, home.x, home.y, 6, 9, 3), home.id);
  for (const u of party) u.group = Grp.Army;
  const [vx, vy] = cells(w, foe.x, foe.y, 30, 40, 1)[0];
  const victim = w.spawnUnit(P, WOODCUTTER, vx, vy, foe.id);
  m.raids = [[victim.id, 0, w.tick, P, ...party.map(u => u.id)]];
  const rl = m.rl[0], st = m.st[4];
  w.combat.die(party[0]);
  armyRun(plus, w.sched.get(m.job)!);
  assert.equal(m.rl[0], rl + 1, 'the bucket of the raid losses');
  assert.equal(m.st[4], st + 1, 'and the counter');
  assert.equal(m.raids[0].length, 4 + 2, 'the dead raider left the party');
});

test('peace time (R1): no army and no raid against anybody while it lasts', { skip }, () => {
  const { w, plus, ps, home, m } = setup(0);
  w.peaceEnd = w.tick + 10000;
  militaryThink(plus, ps);
  const army = spawn(w, A, HUNTER, cells(w, m.rx, m.ry, 0, 4, 12), home.id);
  for (const u of army) u.group = Grp.Army;
  militaryThink(plus, ps);
  assert.equal(w.ai.hostile(A, P), false, 'not hostile during the peace time');
  assert.equal(m.ph, 0, 'no army');
  assert.equal(m.raids.length, 0, 'no raid');
});

test('nothing against a nation that is not hostile: no army, no raid, running attacks stopped', { skip }, () => {
  const { w, plus, ps, home, foe, m } = setup(0);
  w.diplomacy.setRelation(A, P, 3);
  militaryThink(plus, ps);
  const army = spawn(w, A, HUNTER, cells(w, m.rx, m.ry, 0, 4, 12), home.id);
  for (const u of army) u.group = Grp.Army;
  militaryThink(plus, ps);
  assert.equal(m.ph, 0, 'at peace: no army');
  assert.equal(m.raids.length, 0, 'and no raid');
  // an army under way and a unit attacking the peace partner: both stop at the next think
  const [px, py] = cells(w, foe.x, foe.y, 5, 8, 1)[0];
  const victim = w.spawnUnit(P, WOODCUTTER, px, py, foe.id);
  w.combat.startAttack(army[0], victim, true, false, 5, false);
  Object.assign(m, { ph: 2, tgt: foe.id, tx: foe.x, ty: foe.y, mem: army.slice(1).map(u => u.id), n0: 11 });
  militaryThink(plus, ps);
  assert.equal(jobKind(w, army[0]), 0, 'the attack on the peace partner is cancelled');
  assert.equal(m.ph, 0, 'the army ended');
  // war again: the rally turns toward the target, the field army gathers there (army job), then it goes
  w.diplomacy.setRelation(A, P, 1);
  militaryThink(plus, ps);
  assert.equal(m.aim, foe.id, 'the rally faces the enemy town');
  for (let i = 0; i < 1500; i++) w.step();
  militaryThink(plus, ps);
  assert.equal(m.ph, 1, 'hostile: the army marches');
});

test('diplomacy: hysteresis around -40 / 20, minimum durations, opinions moved by power, attacks, time and personality', {}, () => {
  // from war (and no contact): ceasefire above -30, peace above 30
  assert.equal(desiredState(-310, 1), 1); assert.equal(desiredState(-290, 1), 2); assert.equal(desiredState(310, 1), 3);
  // from ceasefire: war below -50, peace above 30
  assert.equal(desiredState(-490, 2), 2); assert.equal(desiredState(-510, 2), 1); assert.equal(desiredState(290, 2), 2); assert.equal(desiredState(310, 2), 3);
  // from peace: ceasefire below 10, war below -50
  assert.equal(desiredState(110, 3), 3); assert.equal(desiredState(90, 3), 2); assert.equal(desiredState(-510, 3), 1);
  const d = newDipNation();
  const t = 50000;
  d.chg[1] = t - MIN_CHANGE + 1;
  assert.equal(mayOffer(d, 1, 1, 2, t), false, 'the last change is too recent');
  d.chg[1] = t - MIN_CHANGE;
  assert.equal(mayOffer(d, 1, 1, 2, t), true);
  assert.equal(mayOffer(d, 1, 0, 2, t), false, 'no contact: no offer');
  assert.equal(mayOffer(d, 1, 2, 2, t), false, 'nothing to change');
  d.since[1] = t - MIN_PEACE + 1;
  assert.equal(mayOffer(d, 1, 3, 1, t), false, 'a peace is kept 12,000 ticks');
  d.since[1] = t - MIN_PEACE;
  assert.equal(mayOffer(d, 1, 3, 1, t), true);
  d.offer[1] = t - 100;
  assert.equal(mayOffer(d, 1, 3, 1, t), false, 'no new offer right after the last');
  const base: Factors = { profile: 2, mine: 100000, theirs: 100000, border: 200, grudge: 0, rel: 1, lasted: 0, common: false, crowded: false };
  const o = (f: Partial<Factors>) => opinionTarget({ ...base, ...f });
  assert.ok(o({ theirs: 30000 }) < o({}), 'greed toward the much weaker');
  assert.ok(o({ theirs: 300000 }) > o({}), 'fear of the much stronger');
  assert.ok(o({ grudge: 5 }) < o({}), 'attacks');
  assert.ok(o({ border: 40 }) < o({}), 'borders');
  assert.ok(o({ common: true }) > o({}), 'a common enemy');
  assert.ok(o({ lasted: 40000 }) > o({ lasted: 10000 }), 'a long war makes weary');
  assert.ok(o({ rel: 2, lasted: 30000, profile: 2 }) > o({ rel: 2, lasted: 0, profile: 2 }), 'a ceasefire drifts toward peace for the calm');
  assert.ok(o({ rel: 2, lasted: 30000, profile: 0 }) < o({ rel: 2, lasted: 0, profile: 0 }), 'and toward war for the restless');
  assert.ok(o({ rel: 3, lasted: 60000, profile: 0 }) < o({ rel: 3, lasted: 12000, profile: 0 }), 'a long peace makes the restless restless');
  assert.ok(o({ rel: 3, lasted: 60000, profile: 4 }) >= o({ rel: 3, lasted: 12000, profile: 4 }), 'but not the builder');
  assert.ok(o({ profile: 4 }) > o({ profile: 0 }), 'the personality');
});

test('at war the military goes only where the opinion asks for war; a running army ends when the nation stands down for a truce', { skip }, () => {
  const { w, plus, ps, home, foe, m } = setup(0);
  w.diplomacy.setRelation(A, P, 1);
  const d = plus.nation(A).dip;
  militaryThink(plus, ps);
  const army = spawn(w, A, HUNTER, cells(w, m.rx, m.ry, 0, 4, 12), home.id);
  for (const u of army) u.group = Grp.Army;
  const [vx, vy] = cells(w, foe.x, foe.y, 30, 40, 1)[0];
  w.spawnUnit(P, WOODCUTTER, vx, vy, foe.id);
  d.want[P] = 2;
  militaryThink(plus, ps);
  assert.equal(m.ph, 0, 'a truce wanted: no army');
  assert.equal(m.raids.length, 0, 'and no raid');
  d.want[P] = 1;
  militaryThink(plus, ps);
  assert.equal(m.ph, 1, 'war wanted: the army marches');
  // the opinion turns: the next diplomacy think stands down, the army ends
  d.op[P] = 900;
  diplomacyThink(plus, ps);
  assert.ok(d.want[P] >= 2, 'the opinion asks for a truce');
  assert.equal(m.ph, 0, 'the army ended');
});

test('no truce while a fight is under way: the acceptance flags stay 0 although the opinion is high', { skip }, () => {
  const { w, plus, ps, home, foe } = setup(2);
  w.diplomacy.setRelation(A, P, 1);
  const d = plus.nation(A).dip;
  const [ax, ay] = cells(w, foe.x, foe.y, 3, 6, 1)[0];
  const attacker = w.spawnUnit(P, SWORD, ax, ay, foe.id);
  const [vx, vy] = cells(w, home.x, home.y, 3, 6, 1)[0];
  const victim = w.spawnUnit(A, WOODCUTTER, vx, vy, home.id);
  w.combat.startAttack(attacker, victim, true, false, 5, false);
  d.op[P] = 900;
  diplomacyThink(plus, ps);
  assert.equal(w.diplomacy.acceptPeace[A][P], 0, 'no peace while fighting');
  assert.equal(w.diplomacy.acceptCeasefire[A][P], 0, 'no ceasefire either');
  w.logistics.cancelJob(attacker);
  diplomacyThink(plus, ps);
  assert.equal(w.diplomacy.acceptCeasefire[A][P], 1, 'the fight is over: accepted');
});

test('diplomacy think: the acceptance flags follow the opinion; the opinion moves toward its target', { skip }, () => {
  const { w, plus, ps } = setup(2);
  const d = plus.nation(A).dip;
  diplomacyThink(plus, ps);
  const first = d.op[P];
  for (let i = 0; i < 40; i++) diplomacyThink(plus, ps);
  assert.notEqual(d.op[P], first, 'the opinion moved');
  for (const op of [-600, -450, 50, 150]) {
    d.op[P] = op;
    // one think moves it by an eighth of the distance; the flags read the new value
    diplomacyThink(plus, ps);
    assert.equal(w.diplomacy.acceptPeace[A][P] === 1, d.op[P] > 100, `peace flag at ${d.op[P]}`);
    assert.equal(w.diplomacy.acceptCeasefire[A][P] === 1, d.op[P] > -500, `ceasefire flag at ${d.op[P]}`);
  }
});

test('an Enhanced snapshot keeps the military and diplomacy state; a skeleton state loads with defaults', { skip }, () => {
  const { w, plus, ps, home } = setup(0);
  spawn(w, A, HUNTER, cells(w, home.x, home.y, 4, 10, 6), home.id);
  militaryThink(plus, ps);
  diplomacyThink(plus, ps);
  militaryRun(plus, w.sched.get(w.ai.town(home.id)!.military)!);
  for (let i = 0; i < 300; i++) w.step();
  const snap = JSON.parse(JSON.stringify(w.snapshot()));
  assert.ok(snap.ai.plus, 'the plus state is saved');
  const tr = w.terrain;
  const r = World.restore({ ...tr, height: tr.height.slice(), cls: tr.cls.slice(), tile: tr.tile.slice() }, snap, w.rules, w.weapons);
  assert.equal(r.hash(), w.hash());
  assert.deepEqual(r.ai.plus.state.nations[A]?.mil, w.ai.plus.state.nations[A]?.mil);
  for (let i = 0; i < 400; i++) { w.step(); r.step(); }
  assert.equal(r.hash(), w.hash(), 'the same course after the restore');
  // a state from the skeleton ({ v: 0 }) gets every field on first use
  const n = plus.nation(A);
  n.mil = { v: 0 } as unknown as MilNation;
  const m = milNation(plus, A);
  assert.ok(Array.isArray(m.st) && Array.isArray(m.raids) && m.ph === 0 && m.tgt === -1, 'defaults filled');
});

test('Classic worlds make no enhanced state and keep their hashes', { skip }, () => {
  const a = mission('classic'), b = mission('classic');
  a.ai.start(); b.ai.start();
  for (let i = 0; i < 600; i++) { a.step(); b.step(); }
  assert.equal(a.ai.plus.active(), false);
  assert.equal(a.hash(), b.hash());
});

// ---------------------------------------------------------------- add-on: the transport-request cap

/** island free play, all three races computer players */
function islandFreePlay(seed: number, edition: 'classic' | 'enhanced'): World {
  const read = dataReader(GOLD);
  const base = parseMdb(read('InfiniteAO.mdb')!)[0];
  const m0 = applyFreePlay(base, { ...spDefaults(), development: 1, addon: true }, seed);
  const m = { ...m0, races: m0.races.map(r => ({ ...r, present: true, computer: true })) };
  const rules = rulesOf(GOLD, true);
  const pickOf = (n: string) => parseOs(read(`${n}.os`)!).pick;
  const hallOf = (race: number) => { const r = rules.rules.get(((race << 16) | 40) >>> 0); return r ? { sizeX: r.sizeX, sizeY: r.sizeY, radius: r.radius || 25 } : undefined; };
  const g = buildGeneratedWorld(m, { player: 0, hallOf, pick: CLASS_TILESET.map(pickOf), aoPick: aoPickTables(pickOf), animalTypes: animalTypeCount(rules.rules) });
  return new World(g.terrain, g.result.objects, rules.rules, {
    races: m.races, costs: rules.inventions.map(l => l.map(i => i.cost)), prerequisites: rules.inventions.map(l => l.map(i => i.prerequisites)),
    goals: m.goals, weapons: rules.weapons, orders: [], lists: g.result.lists, edition,
  });
}

test('add-on: the 50-request cap blocks armies in Classic; in Enhanced served requests are dropped and only open ones count', { skip: skipGold }, () => {
  for (const edition of ['classic', 'enhanced'] as const) {
    const w = islandFreePlay(1, edition);
    const race = w.economy.players.find(p => p && p.computer)!.race;
    const pl = w.naval.planner(race)!;
    assert.ok(pl, 'a naval planner');
    for (let i = 0; i < 51; i++) pl.requests.push({ id: pl.nextReq++, state: 3, px: 0, py: 0, dx: 0, dy: 0, waiting: [], goods: 0 });
    const req = w.naval.request(race, 1, 0, 10, 10, 20, 20, 1);
    if (edition === 'classic') assert.equal(req, 0, 'Classic: refused after 50 requests');
    else assert.ok(req > 0, 'Enhanced: served requests do not count');
    for (let i = 0; i < 30; i++) w.step();
    const served = pl.requests.filter(r => r.state === 3).length;
    if (edition === 'classic') assert.ok(served >= 51, 'Classic: served requests are kept');
    else assert.equal(served, 0, 'Enhanced: served requests no ship works for are dropped');
    // a unit that leaves its army leaves the waiting list (Enhanced army end)
    if (edition === 'enhanced' && req) {
      const u = w.entities.find(e => e.kind === 0 && e.alive && e.owner === race && (e.oid & 0xffff) === 9)!;
      w.naval.addWaiting(race, req, u);
      w.naval.dropWaiting(race, u);
      assert.ok(!pl.requests.some(r => r.waiting.includes(u.id)), 'no longer waiting');
    }
  }
});

test('add-on: an Enhanced warship patrols near its own town instead of a random map cell', { skip: skipGold }, () => {
  const w = islandFreePlay(1, 'enhanced');
  const t = w.economy.towns.find(x => x && x.alive && w.economy.players[x.race]?.computer)!;
  const coast = w.naval.spiral(t.x, t.y, 60, (x, y) => w.shipBlocked[(y << w.bits) | x] === 0)!;
  assert.ok(coast, 'the town has a coast');
  const [sx, sy] = coast;
  const ship = w.spawnUnit(t.race, 65, sx, sy, t.id);
  for (let k = 0; k < 6; k++) {
    w.logistics.assign(ship, AiJob.Explore, 1, [0, 0, 0, 0]);
    w.ai.runJob(w.sched.get(ship.job)!);
    if (ship.path) assert.ok(w.logistics.dist(ship.goalX, ship.goalY, sx, sy) <= 20 + 30, `goal ${ship.goalX},${ship.goalY} near the coast ${sx},${sy}`);
  }
});

test('add-on: an Enhanced mine site lies on the town\'s island, though its search reaches across the water', { skip: skipGold }, () => {
  const w = islandFreePlay(6, 'enhanced');
  const m = w.size - 1;
  const t = w.economy.towns.find(x => x && x.alive)!;
  const p = w.economy.players[t.race]!;
  const r = ruleOf(w.ai, t, 50)!;
  if (r.invention >= 0) p.progress[r.invention] = p.costs[r.invention];
  const home = w.islandAt(t.x, t.y);
  // a cell of the town's island from which a mountain site on another island lies within the
  // search's reach: the town is moved there
  let from: [number, number] | null = null;
  for (let y = 0; y < w.size && !from; y++) for (let x = 0; x < w.size && !from; x++) {
    if (w.heightAt(x, y) <= w.mountain || w.islandAt(x, y) === home || !siteOk(w.ai, t, r, x, y)) continue;
    for (let k = 1; k <= MINE_RINGS && !from; k++) for (const [px, py] of ring(x, y, k)) {
      const cx = px & m, cy = py & m;
      if (w.islandAt(cx, cy) === home && w.terrain.cls[(cy << w.bits) | cx] !== 11) { from = [cx, cy]; break; }
    }
  }
  assert.ok(from, 'a foreign mountain site within reach of the town\'s island');
  [t.x, t.y] = from!;
  // take the town's own mountain sites one after another: the search never crosses the water
  let placed = 0;
  for (; placed < 200; placed++) {
    const site = findSite(w.ai, t, 50, null);
    if (!site) break;
    assert.equal(w.islandAt(site[0], site[1]), home, `mine site ${placed + 1} on the town's island`);
    assert.ok(w.logistics.placeBuilding(t, 50, site[0], site[1]), 'placed');
  }
  assert.ok(placed < 200, `${placed} sites on the town's island, then none`);
});
