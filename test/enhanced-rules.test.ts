// The Enhanced Edition's rules for everybody (docs/game/enhanced-edition.md section 1): R1 peace
// time (one hostility decision: no attack orders on another nation, no guard, tower, help rule
// or computer-player hostility, impacts set no war; World.peaceEnd in the snapshot, version 28,
// and in the hash), R3 food (a crop gives 4 food in both conversion paths) and R4 selections of
// more than 12 units (the selection limits; large id lists through the commands and the
// multiplayer server). Classic stays as it was in each. The synthetic tests need no game data; the
// crop-ring test on a real mission needs AN_DATA.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { Socket } from 'node:net';
import { World, SUB, Kind, SNAPSHOT_VERSION, TICKS_PER_MINUTE, peaceTicks, type Entity, type WorldSetup, type WorldSnapshot } from '../src/engine/world.ts';
import { CJ } from '../src/engine/combat.ts';
import { Economy, cropFood, CROP_FOOD_CLASSIC, CROP_FOOD_ENHANCED, type Town } from '../src/engine/economy.ts';
import type { ObjectRule } from '../src/formats/odb.ts';
import type { Weapon } from '../src/formats/wdb.ts';
import { parseMdb, parseDvm, type Mission } from '../src/formats/mission.ts';
import { parseOs } from '../src/formats/os.ts';
import { parseOdb } from '../src/formats/odb.ts';
import { generateTerrain, CLASS_TILESET, type Terrain } from '../src/world/terrain.ts';
import { chooseSelection, combineSelection, sameTypeNear, ownUnitsMax, Cat, OWN_UNITS_MAX_ENHANCED, type Hit } from '../src/client/picking.ts';
import { applyFreePlay, mpMission, spDefaults, mpDefaults, PEACE_MINUTES } from '../src/client/frontend/freeplay.ts';
import { acceptUpgrade } from '../src/server/ws.ts';
import { Lobby } from '../src/server/lobby.ts';
import { Lockstep } from '../src/net/lockstep.ts';
import type { ServerMsg, ClientMsg } from '../src/net/protocol.ts';
import { DATA, setupOf } from './helpers/mission.ts';
import { BUILD_VERSION, PROTOCOL_VERSION } from '../src/net/version.ts';

// ---------------------------------------------------------------- a synthetic world

const AMAZONS = 0, PIMMONS = 1;
const PORTER = 9, ARCHER = 29, FIGHTER = 30, PRIEST = 22, SMALL = 52;
const BOW = 0, SWORD = 1, HEAL = 2;
const oid = (race: number, type: number) => ((race << 16) | type) >>> 0;

function weapons(): Weapon[] {
  const w = (index: number, kind: number, projectile: number, min: number, max: number, range: number, cooldown: number, hit: number): Weapon =>
    ({ index, kind, projectile, min, max, range, speed: 1000, cooldown, hit, name: '' });
  return [w(BOW, 2, 1, 10, 20, 6, 35, 100), w(SWORD, 1, -1, 5, 10, 0, 10, 100), w(HEAL, 1, -1, -10, -5, 0, 10, 100)];
}

function rules(): Map<number, ObjectRule> {
  const m = new Map<number, ObjectRule>();
  const base = { name: '', sound: 0, soundFrame: 7, soundAction: 1, radius: 6, residents: 0, flags: 0, money: 0,
    garrison: 0, invention: -1, madeAt: -1, cost: [0, 0, 5, 0, 0, 0, 0, 0, 0], product: -1, amount: 0, slot: 0, needPop: 0,
    message: 0, weapon: -1, impact: 0, points: [] as [number, number][], operator: -1 };
  const unit = (race: number, type: number, cls: number, weapon: number) => m.set(oid(race, type), { ...base, id: oid(race, type), group: race, kind: 0, type,
    sizeX: 1, sizeY: 1, doorDx: 0, doorDy: 0, hp: 100, cls, weapon, stepTime: [5, 6, 7, 8] } as ObjectRule);
  for (const race of [AMAZONS, PIMMONS]) {
    unit(race, PORTER, 0, -1); unit(race, ARCHER, 2, BOW); unit(race, FIGHTER, 1, SWORD); unit(race, PRIEST, 0, HEAL);
  }
  const pts = (l: [number, number][]) => [...l, ...new Array(8 - l.length).fill([0, 0])] as [number, number][];
  m.set(oid(PIMMONS, SMALL), { ...base, id: oid(PIMMONS, SMALL), group: PIMMONS, kind: 1, type: SMALL, sizeX: 2, sizeY: 2, doorDx: 1, doorDy: -1,
    hp: 600, cls: 6, garrison: 2, radius: 15, stepTime: [0, 0, 0, 0], points: pts([[151, 97], [178, 114]]) } as ObjectRule);
  return m;
}
function flatTerrain(bits: number): Terrain {
  const n = 1 << bits;
  return { sizeBits: bits, size: n, height: new Uint16Array(n * n).fill(128), cls: new Uint8Array(n * n), tile: new Uint8Array(n * n) };
}
const jobKind = (w: World, e: Entity) => (e.job ? w.sched.get(e.job)?.kind ?? -1 : 0);
const steps = (w: World, n: number) => { for (let i = 0; i < n; i++) w.step(); };
const setup = (extra: Partial<WorldSetup> = {}): WorldSetup => ({ races: [], costs: [], goals: [], ai: false, noRecord: true, ...extra });

/** Amazons and Pimmons with relation `rel` (default 0, no contact: hostile in AI, guard and tower code) */
function peaceWorld(extra: Partial<WorldSetup> = {}, rel = 0) {
  const w = new World(flatTerrain(7), [], rules(), setup(extra));
  w.weapons = weapons();
  w.economy.ensurePlayer(AMAZONS); w.economy.ensurePlayer(PIMMONS);
  w.combat.setRelation(PIMMONS, AMAZONS, rel);
  const unit = (race: number, t: number, x: number, y: number) => w.spawn({ cls: 0, group: race, type: t, owner: -1, x, y, z: 0 });
  return { w, unit };
}
const PEACE = 200;
const enhancedPeace = (rel = 0) => peaceWorld({ edition: 'enhanced', peaceEnd: PEACE }, rel);

// ---------------------------------------------------------------- R1 peace time

test('R1: peace time exists only in the Enhanced Edition; one decision says "not hostile" for every pair of nations until the end tick', {}, () => {
  assert.equal(TICKS_PER_MINUTE, 600, '10 ticks per second at normal speed');
  assert.deepEqual(PEACE_MINUTES.map(peaceTicks), [0, 3000, 9000, 18000, 36000]);
  // Classic ignores the setting
  const c = peaceWorld({ peaceEnd: PEACE }).w;
  assert.equal(c.peaceEnd, 0);
  assert.equal(c.peace(), false);
  assert.equal(c.diplomacy.hostile(AMAZONS, PIMMONS), true);
  // Enhanced: not hostile while it lasts, whatever the relation; the relation counts again afterwards
  const { w } = enhancedPeace();
  assert.equal(w.peaceEnd, PEACE);
  for (const [a, b] of [[0, 1], [1, 0], [0, 2], [1, 2]]) {
    assert.equal(w.diplomacy.truce(a, b), true);
    assert.equal(w.diplomacy.hostile(a, b), false, `${a}-${b}`);
    assert.equal(w.ai.hostile(a, b), false, `ai ${a}-${b}`);
  }
  assert.equal(w.diplomacy.truce(1, 1), false, 'a nation and itself: no truce (no entry)');
  assert.equal(w.diplomacy.truce(1, 6), false, 'nature is not a nation');
  steps(w, PEACE - 1);
  assert.equal(w.peace(), true, 'the last tick of the peace time');
  w.step();
  assert.equal(w.tick, PEACE);
  assert.equal(w.peace(), false, 'over at the end tick');
  assert.equal(w.diplomacy.hostile(AMAZONS, PIMMONS), true, 'no contact is hostile again');
  assert.equal(w.ai.hostile(AMAZONS, PIMMONS), true);
  w.combat.setRelation(AMAZONS, PIMMONS, 3);
  assert.equal(w.diplomacy.hostile(AMAZONS, PIMMONS), false, 'a peace agreed meanwhile holds');
});

test('R1: an attack order on another nation is refused until the end tick (unarmed units still walk); afterwards it is an attack', {}, () => {
  const { w, unit } = enhancedPeace();
  const f = unit(PIMMONS, FIGHTER, 30, 30), p = unit(PIMMONS, PORTER, 30, 32), target = unit(AMAZONS, PORTER, 40, 30);
  w.schedule({ type: 'order', player: PIMMONS, ids: [f.id, p.id], target: target.id });
  steps(w, 20);
  assert.notEqual(jobKind(w, f), CJ.Attack, 'the fighter is not attacking');
  assert.equal(f.job, 0, 'the fighter took no job');
  assert.ok(!f.path, 'nor a walk');
  assert.equal(p.goTarget, target.id, 'the porter walks to the target as usual');
  assert.equal(target.hp, 100);
  steps(w, PEACE - w.tick);
  w.schedule({ type: 'order', player: PIMMONS, ids: [f.id], target: target.id });
  steps(w, 3);
  assert.equal(jobKind(w, f), CJ.Attack, 'after the peace time the order is an attack');
  // the same order in Classic is an attack at once
  const c = peaceWorld({ peaceEnd: PEACE });
  const cf = c.unit(PIMMONS, FIGHTER, 30, 30), ct = c.unit(AMAZONS, PORTER, 40, 30);
  c.w.schedule({ type: 'order', player: PIMMONS, ids: [cf.id], target: ct.id });
  steps(c.w, 3);
  assert.equal(jobKind(c.w, cf), CJ.Attack);
});

test('R1: towers do not fire and guards do not engage until the end tick', {}, () => {
  for (const ed of ['enhanced', 'classic'] as const) {
    const { w, unit } = peaceWorld({ edition: ed, peaceEnd: PEACE });
    const post = w.spawn({ cls: 1, group: PIMMONS, type: SMALL, owner: -1, x: 60, y: 60, z: 0 });
    post.complete = true;
    const a = unit(PIMMONS, ARCHER, 60, 60);
    w.motion.vacate(a);
    w.putInside(a, post);
    w.combat.startOutpost(post);
    const enemy = unit(AMAZONS, PORTER, 60, 66);
    const guard = unit(PIMMONS, FIGHTER, 20, 20), near = unit(AMAZONS, PORTER, 23, 20);
    w.combat.startGuard(guard, [], 2);
    let fired = -1, engaged = -1;
    for (let i = 0; i < PEACE + 60; i++) {
      w.step();
      if (fired < 0 && jobKind(w, a) === CJ.GarrisonFire) fired = w.tick;
      if (engaged < 0 && (jobKind(w, guard) === CJ.Attack || w.sched.get(guard.job)?.data?.[19] === 1)) engaged = w.tick;
    }
    if (ed === 'classic') {
      assert.ok(fired > 0 && fired < 30, `classic: the tower fires at its first run (${fired})`);
      assert.ok(engaged > 0 && engaged < 30, `classic: the guard engages at once (${engaged})`);
    } else {
      assert.ok(fired >= PEACE && fired <= PEACE + 20, `enhanced: the tower fires at its first run after the end tick (${fired})`);
      assert.ok(engaged >= PEACE && engaged <= PEACE + 5, `enhanced: the guard engages after the end tick (${engaged})`);
      assert.ok(enemy.hp <= 100 && near.hp <= 100);
    }
  }
});

test('R1: no help rule against another nation, and an impact sets no war while the peace time lasts', {}, () => {
  for (const ed of ['enhanced', 'classic'] as const) {
    // ceasefire (2) between the two: in Classic the first impact means war (combat.md 5.1 step 6)
    const { w, unit } = peaceWorld({ edition: ed, peaceEnd: PEACE }, 2);
    const att = unit(AMAZONS, FIGHTER, 30, 30), vic = unit(PIMMONS, PORTER, 31, 30), friend = unit(PIMMONS, FIGHTER, 32, 31);
    assert.equal(w.combat.mayAct(att, vic), ed === 'classic', `${ed}: the attack check`);
    // an attack made directly (no system makes one during the peace time; this checks the impact)
    w.combat.startAttack(att, vic, true, false, 1, false);
    steps(w, 40);
    assert.ok(vic.hp < 100 || !vic.alive, `${ed}: the blows landed`);
    if (ed === 'enhanced') {
      assert.equal(w.diplomacy.relation(AMAZONS, PIMMONS), 2, 'enhanced: still ceasefire');
      assert.notEqual(jobKind(w, friend), CJ.Attack, 'enhanced: the friend does not answer (help rule)');
    } else {
      assert.equal(w.diplomacy.relation(AMAZONS, PIMMONS), 1, 'classic: war');
      assert.equal(jobKind(w, friend), CJ.Attack, 'classic: the friend answers the strike');
    }
  }
});

test('R1: snapshot 28 keeps the end tick; restore gives the same hash; older snapshots have none; the hash moves only when it is set', {}, () => {
  assert.ok(SNAPSHOT_VERSION >= 28);
  const { w } = enhancedPeace();
  steps(w, 30);
  const snap = w.snapshot();
  assert.equal(snap.v, SNAPSHOT_VERSION);
  assert.equal(snap.peaceEnd, PEACE);
  const r = World.restore(flatTerrain(7), JSON.parse(JSON.stringify(snap)) as WorldSnapshot, rules(), weapons());
  assert.equal(r.peaceEnd, PEACE);
  assert.equal(r.hash(), w.hash());
  steps(w, PEACE); steps(r, PEACE);
  assert.equal(r.hash(), w.hash(), 'the same course through the end of the peace time');
  // a version-27 save (no field) loads without peace time
  const old = JSON.parse(JSON.stringify(snap)) as WorldSnapshot;
  old.v = 27;
  delete old.peaceEnd;
  const o = World.restore(flatTerrain(7), old, rules(), weapons());
  assert.equal(o.peaceEnd, 0);
  assert.equal(o.peace(), false);
  // a Classic snapshot never carries it, even if one is forced in
  const c = peaceWorld({ peaceEnd: PEACE }).w;
  assert.equal('peaceEnd' in c.snapshot(), false);
  const forced = { ...JSON.parse(JSON.stringify(c.snapshot())), peaceEnd: PEACE } as WorldSnapshot;
  assert.equal(World.restore(flatTerrain(7), forced, rules(), weapons()).peaceEnd, 0);
  // hash: an Enhanced world without peace time hashes as before; with it, differently
  const none = peaceWorld({ edition: 'enhanced' }).w, some = enhancedPeace().w;
  const plain = peaceWorld({ edition: 'enhanced', peaceEnd: 0 }).w;
  steps(none, 5); steps(some, 5); steps(plain, 5);
  assert.equal(none.hash(), plain.hash());
  assert.notEqual(some.hash(), none.hash());
});

test('R1: the free-play record and the multiplayer setup carry the setting in minutes', {}, () => {
  assert.equal(spDefaults().peace, 0, 'single player: Aus');
  assert.equal(mpDefaults().peace, 0, 'multiplayer: Aus');
  const base = { index: 0, goals: [], order: 0, title: '', briefing: '', mapFile: '', humanRace: 0, seed: -1, sizeBits: 9,
    races: [0, 1, 2].map(race => ({ race, present: true, computer: race !== 0, aiProfile: 0, gold: 0, startGoods: Array.from({ length: 9 }, () => [0, 0] as [number, number]),
      researchLevel: 0, preResearched: [], disabled: [], relations: [0, 0, 0] })) } as unknown as Mission;
  assert.equal(applyFreePlay(base, spDefaults(), 1).peace, undefined, 'Aus: the record stays as it was');
  assert.equal(applyFreePlay(base, { ...spDefaults(), peace: 15 }, 1).peace, 15);
  const seats = [{ race: 0, kind: 'human' as const, slot: 0, name: 'A' }, { race: 1, kind: 'computer' as const }, { race: 2, kind: 'empty' as const }];
  assert.equal(mpMission(base, { mode: 'random', seed: 3, peace: 30, edition: 'enhanced' }, seats).peace, 30);
  assert.equal(mpMission(base, { mode: 'random', seed: 3 }, seats).peace, undefined);
});

// ---------------------------------------------------------------- R3 food

/** a town with only what the storage code reads (economy.md 7) */
const town = (): Town => ({ stock: new Array(9).fill(0), capacity: 50, cropPct: 0, cropAcc: 0, cropDiv: 0, foodNow: 0 } as unknown as Town);

test('R3: a crop gives 4 food in the Enhanced Edition (deliveries and "convert now"), 2 in Classic', {}, () => {
  assert.equal(CROP_FOOD_CLASSIC, 2);
  assert.equal(CROP_FOOD_ENHANCED, 4);
  assert.equal(cropFood('classic'), 2);
  assert.equal(cropFood(undefined), 2);
  assert.equal(cropFood('enhanced'), 4);
  for (const [ed, k] of [['classic', 2], ['enhanced', 4]] as const) {
    // the world is the economy's host: its edition decides
    const eco = new Economy(peaceWorld({ edition: ed }).w);
    const CROP = 0, FOOD = 4;
    // deliveries through the ring at 50 %: divisor 2, accumulator 1; 3 crops -> 2 converted
    const t = town();
    eco.setCropRing(t, 50);
    eco.addGood(t, CROP, 3);
    assert.deepEqual([t.stock[CROP], t.stock[FOOD], t.cropAcc, t.foodNow], [1, 2 * k, 0, 2 * k], `${ed}: delivery`);
    // "convert now": the ring's share of the stock, limited by the food space / k
    const u = town();
    eco.setCropRing(u, 50);
    u.stock[CROP] = 10;
    eco.convertNow(u);
    assert.deepEqual([u.stock[CROP], u.stock[FOOD], u.foodNow], [5, 5 * k, 5 * k], `${ed}: convert now`);
    u.stock[FOOD] = u.capacity - 10;
    eco.convertNow(u);
    const n = Math.min(2, Math.trunc(10 / k));
    assert.deepEqual([u.stock[CROP], u.stock[FOOD]], [5 - n, u.capacity - 10 + k * n], `${ed}: convert now near a full store`);
  }
  // a nearly full store: Classic converts by the food space and loses the rest (the original's
  // rule); Enhanced converts only the crops whose food fits, the others stay crops
  for (const [ed, crop, food] of [['classic', 3, 50], ['enhanced', 5, 47]] as const) {
    const eco = new Economy(peaceWorld({ edition: ed }).w);
    const t = town();
    eco.setCropRing(t, 100);   // divisor 1, accumulator 0.5
    t.stock[4] = 47;
    // accumulator 1.5, space 3: Classic n = 1 -> 2 food; Enhanced n = trunc(3 / 4) = 0
    eco.addGood(t, 0, 1);
    // accumulator 4.5, space 1: Classic n = 1 -> 1 food (one lost), 3 crops stored; Enhanced
    // accumulator 5.5, n = 0: all five crops stay crops (converted once there is room)
    eco.addGood(t, 0, 4);
    assert.deepEqual([t.stock[0], t.stock[4]], [crop, food], ed);
  }
});

const skipData = !existsSync(`${DATA}/dv.odb`) && 'AN_DATA not set';

test('R3: the crop ring on a real mission through the convert command, both editions', { skip: skipData }, () => {
  for (const [ed, k] of [['classic', 2], ['enhanced', 4]] as const) {
    const m = parseMdb(readFileSync(`${DATA}/Pimmons.mdb`)).find(x => x.order === 0)!;
    const pick = CLASS_TILESET.map(name => parseOs(readFileSync(`${DATA}/${name}.os`)).pick);
    const w = new World(generateTerrain(m.seed, m.sizeBits, pick), parseDvm(readFileSync(`${DATA}/${m.mapFile.replace(/\\/g, '/')}`)),
      parseOdb(readFileSync(`${DATA}/dv.odb`)), { ...setupOf(m), ai: false, edition: ed });
    const me = m.humanRace, t = w.economy.towns.find(x => x.race === me)!;
    t.stock[0] = 0; t.stock[4] = 0;
    w.schedule({ type: 'convert', player: me, town: t.id, percent: 50 });
    steps(w, 2);
    w.economy.addGood(t, 0, 3);
    assert.deepEqual([t.stock[0], t.stock[4]], [1, 2 * k], `${ed}: delivery`);
    t.stock[0] = 6; t.stock[4] = 0;
    w.schedule({ type: 'convert', player: me, town: t.id, percent: 255 });
    steps(w, 2);
    assert.deepEqual([t.stock[0], t.stock[4]], [3, 3 * k], `${ed}: convert now`);
    // UMWANDELN is never disabled (side-panel.md class 10): with no raw material it does nothing
    t.stock[0] = 0;
    w.schedule({ type: 'convert', player: me, town: t.id, percent: 255 });
    steps(w, 2);
    assert.deepEqual([t.stock[0], t.stock[4], t.cropPct], [0, 3 * k, 50], `${ed}: convert now with an empty stock`);
  }
});

// ---------------------------------------------------------------- R4 selections above 12

test('R4: the selection keeps 12 own units in Classic and 100 in the Enhanced Edition (box, shift, ctrl, double click)', {}, () => {
  assert.equal(ownUnitsMax('classic'), 12);
  assert.equal(ownUnitsMax(undefined), 12);
  assert.equal(ownUnitsMax('enhanced'), OWN_UNITS_MAX_ENHANCED);
  assert.equal(OWN_UNITS_MAX_ENHANCED, 100);
  const hits: Hit[] = Array.from({ length: 150 }, (_, i) => ({ id: i + 1, cat: Cat.OwnUnit }));
  const ids = (n: number, from = 1) => Array.from({ length: n }, (_, i) => i + from);
  // box: the frontmost up to the limit
  assert.deepEqual(chooseSelection(hits, false), { cat: Cat.OwnUnit, ids: ids(12) });
  assert.deepEqual(chooseSelection(hits, false, ownUnitsMax('classic')).ids.length, 12);
  assert.deepEqual(chooseSelection(hits, false, ownUnitsMax('enhanced')), { cat: Cat.OwnUnit, ids: ids(100) });
  assert.deepEqual(chooseSelection(hits, true, 100), { cat: Cat.OwnUnit, ids: [1] }, 'a click still takes one');
  // other categories keep 1
  assert.deepEqual(chooseSelection([{ id: 7, cat: Cat.OwnBuilding }, { id: 8, cat: Cat.OwnBuilding }], false, 100).ids, [7]);
  // shift adds up to the limit, ctrl removes
  const cur = { cat: Cat.OwnUnit, ids: ids(40) };
  const more = { cat: Cat.OwnUnit, ids: ids(80, 41) };
  assert.equal(combineSelection(cur, more, true, false).ids.length, 40, 'classic: no room above 12');
  assert.deepEqual(combineSelection(cur, more, true, false, 100).ids, ids(100));
  assert.deepEqual(combineSelection(cur, { cat: Cat.OwnUnit, ids: [5] }, false, true, 100).ids, ids(40).filter(i => i !== 5));
  // double click: own units of the type within 5 cells, nearest first
  const P = 1, porter = (id: number) => ({ id, kind: 0, owner: P, oid: (P << 16) | 9 });
  const near = Array.from({ length: 60 }, (_, i) => ({ e: porter(i + 1), d: i / 20 }));
  assert.equal(sameTypeNear(porter(1), near, P).ids.length, 12);
  assert.equal(sameTypeNear(porter(1), near, P, 100).ids.length, 60);
});

test('R4: a move and an order with 100 unit ids act on every unit', {}, () => {
  const { w, unit } = peaceWorld({ edition: 'enhanced' });
  const us: Entity[] = [];
  for (let i = 0; i < 100; i++) us.push(unit(PIMMONS, PORTER, 10 + (i % 10) * 2, 10 + Math.floor(i / 10) * 2));
  w.schedule({ type: 'move', player: PIMMONS, ids: us.map(u => u.id), x: 90, y: 90 });
  steps(w, 2);
  assert.equal(us.filter(u => u.path && u.ordered).length, 100, 'every unit walks');
  const goals = new Set(us.map(u => u.goalY * 1000 + u.goalX));
  assert.equal(goals.size, 100, 'each to its own cell');
  const t = unit(AMAZONS, PORTER, 60, 10);
  w.schedule({ type: 'order', player: PIMMONS, ids: us.map(u => u.id), target: t.id });
  steps(w, 2);
  assert.equal(us.filter(u => u.goTarget === t.id).length, 100, 'every unit took the order');
});

// ---------------------------------------------------------------- multiplayer: setting and large id lists

class Client {
  ws: WebSocket;
  inbox: ServerMsg[] = [];
  ls: Lockstep | null = null;
  constructor(url: string) {
    this.ws = new WebSocket(url);
    this.ws.onmessage = ev => {
      const m = JSON.parse(String(ev.data)) as ServerMsg;
      if (this.ls) this.ls.receive(m); else this.inbox.push(m);
      if (m.t === 'start') this.inbox.push(m);
    };
  }
  opened(): Promise<void> { return new Promise(r => { this.ws.onopen = () => r(); }); }
  send(m: ClientMsg): void { this.ws.send(JSON.stringify(m)); }
  async waitFor<T extends ServerMsg['t']>(t: T): Promise<Extract<ServerMsg, { t: T }>> {
    for (let i = 0; i < 400; i++) {
      const k = this.inbox.findIndex(m => m.t === t);
      if (k >= 0) return this.inbox.splice(k, 1)[0] as Extract<ServerMsg, { t: T }>;
      await new Promise(r => setTimeout(r, 5));
    }
    throw new Error(`timeout waiting for ${t}`);
  }
}

test('multiplayer: the start message carries the peace time; a 100-unit move goes through the server and both peers stay in sync', { skip: typeof WebSocket === 'undefined' && 'no WebSocket client' }, async () => {
  const lobby = new Lobby({ messagesPerSecond: Infinity, burst: Infinity }) /* the test steps lockstep as fast as it can, not at game speed */;
  const server: Server = createServer((_req, res) => { res.writeHead(404); res.end(); });
  server.on('upgrade', (req, socket: Socket) => { const ws = acceptUpgrade(req, socket); if (ws) lobby.connect(ws); });
  await new Promise<void>(r => server.listen(0, '127.0.0.1', () => r()));
  const url = `ws://127.0.0.1:${(server.address() as { port: number }).port}/ws`;
  const [a, b] = [new Client(url), new Client(url)];
  await Promise.all([a.opened(), b.opened()]);
  a.send({ t: 'hello', name: 'A', version: BUILD_VERSION, proto: PROTOCOL_VERSION }); b.send({ t: 'hello', name: 'B', version: BUILD_VERSION, proto: PROTOCOL_VERSION });
  a.send({ t: 'create', name: 'Frieden', maxPlayers: 2, setup: { mode: 'mission', campaign: 'test', mission: 0, edition: 'enhanced', peace: 5 } });
  const room = await a.waitFor('room');
  assert.equal(room.room.setup.peace, 5);
  b.send({ t: 'join', room: room.room.id, edition: 'enhanced' });
  await b.waitFor('room');
  a.send({ t: 'start' });
  const sa = await a.waitFor('start'), sb = await b.waitFor('start');
  assert.equal(sa.setup.peace, 5);
  assert.equal(sb.setup.peace, 5);
  const objs = Array.from({ length: 100 }, (_, i) => ({ cls: 0, group: 0, type: 9, owner: 1, x: 4 + (i % 10) * 2, y: 4 + Math.floor(i / 10) * 2, z: 0 }));
  for (const [c, s] of [[a, sa], [b, sb]] as const) {
    const w = new World(flatTerrain(7), objs, new Map(), setup({ edition: s.setup.edition, peaceEnd: peaceTicks(s.setup.peace ?? 0) }));
    assert.equal(w.peaceEnd, 3000);
    c.ls = new Lockstep(w, s.you, s.players, m => c.send(m));
    for (const m of c.inbox.splice(0)) c.ls.receive(m);
  }
  const la = a.ls!, lb = b.ls!;
  const ids = la.world.entities.filter(e => e.kind === Kind.Unit).map(e => e.id);
  assert.equal(ids.length, 100);
  let guard = 0;
  while ((la.world.tick < 400 || lb.world.tick < 400) && guard++ < 200000) {
    if (la.world.tick === 10 && la.slot === 0) la.issue({ type: 'move', player: 0, ids, x: 80, y: 80 });
    let progressed = false;
    if (la.world.tick < 400 && la.step()) progressed = true;
    if (lb.world.tick < 400 && lb.step()) progressed = true;
    if (!progressed) await new Promise(r => setTimeout(r, 1));
  }
  assert.equal(la.world.hash(), lb.world.hash(), 'the peers agree');
  assert.equal(la.desync, null);
  const moved = lb.world.entities.filter(e => e.kind === Kind.Unit && Math.hypot(e.x / SUB - 80, e.y / SUB - 80) < 60).length;
  assert.equal(moved, 100, 'every unit of the 100-id move walked toward the goal on the other peer too');
  for (const c of [a, b]) c.ws.close();
  await new Promise<void>(r => server.close(() => r()));
});
