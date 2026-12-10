// The Enhanced computer player's difficulty (docs/game/enhanced-edition.md 2.12): the setting
// (World.difficulty, snapshot version 29, hashed only when not Normal; the free-play record and the
// multiplayer setup / start message), Classic ignoring it, and the parameter table on top of the
// personalities: Normal leaves every personality as it is, Leicht and Schwer move the attack
// threshold, the minimum army, the first attack, raids, recruiting and the diplomacy tendency.
// The synthetic tests need no game data; the computer-player tests need AN_DATA.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { Socket } from 'node:net';
import { setupOf, DATA } from './helpers/mission.ts';
import {
  World, SNAPSHOT_VERSION, DIFFICULTY_EASY, DIFFICULTY_NORMAL, DIFFICULTY_HARD, difficultyOf,
  type WorldSetup, type WorldSnapshot, type Entity,
} from '../src/engine/world.ts';
import { parseMdb, parseDvm, type Mission } from '../src/formats/mission.ts';
import { parseOs } from '../src/formats/os.ts';
import { parseOdb } from '../src/formats/odb.ts';
import { generateTerrain, CLASS_TILESET, type Terrain } from '../src/world/terrain.ts';
import { applyFreePlay, mpMission, spDefaults, mpDefaults } from '../src/client/frontend/freeplay.ts';
import { Grp } from '../src/engine/ai-defs.ts';
import type { AiPlayer } from '../src/engine/ai.ts';
import {
  PERSONA, DIFFICULTY, persona, withLevel, levelOf, attackReady, raidBudget, minArmy, militaryThink, milNation,
} from '../src/engine/ai-plus/military.ts';
import { opinionTarget, type Factors } from '../src/engine/ai-plus/diplomacy.ts';
import { acceptUpgrade } from '../src/server/ws.ts';
import { Lobby } from '../src/server/lobby.ts';
import type { ServerMsg, ClientMsg } from '../src/net/protocol.ts';
import { BUILD_VERSION, PROTOCOL_VERSION } from '../src/net/version.ts';

const skip = !existsSync(`${DATA}/dv.odb`) && 'AN_DATA not set';

function flatTerrain(bits: number): Terrain {
  const n = 1 << bits;
  return { sizeBits: bits, size: n, height: new Uint16Array(n * n).fill(128), cls: new Uint8Array(n * n), tile: new Uint8Array(n * n) };
}
const setup = (extra: Partial<WorldSetup> = {}): WorldSetup => ({ races: [], costs: [], goals: [], ai: false, noRecord: true, ...extra });
const plain = (extra: Partial<WorldSetup> = {}) => new World(flatTerrain(7), [], new Map(), setup(extra));
const steps = (w: World, n: number) => { for (let i = 0; i < n; i++) w.step(); };
const restore = (s: WorldSnapshot) => World.restore(flatTerrain(7), JSON.parse(JSON.stringify(s)) as WorldSnapshot, new Map(), []);

// ---------------------------------------------------------------- the setting

test('difficulty: levels 0..2 in the Enhanced Edition, Normal for anything else; Classic is always Normal', {}, () => {
  assert.deepEqual([DIFFICULTY_EASY, DIFFICULTY_NORMAL, DIFFICULTY_HARD], [0, 1, 2]);
  assert.deepEqual([0, 1, 2, undefined, null, 3, -1, 'x', NaN, 1.5, '2'].map(difficultyOf), [0, 1, 2, 1, 1, 1, 1, 1, 1, 1, 2]);
  assert.equal(plain({ edition: 'enhanced' }).difficulty, 1, 'absent: Normal');
  assert.equal(plain({ edition: 'enhanced', difficulty: 0 }).difficulty, 0, 'Leicht (0) is not dropped as "absent"');
  assert.equal(plain({ edition: 'enhanced', difficulty: 2 }).difficulty, 2);
  for (const d of [0, 2]) {
    const c = plain({ difficulty: d });
    assert.equal(c.difficulty, 1, `Classic ignores ${d}`);
    assert.equal(levelOf(c.ai), DIFFICULTY[1], 'and its computer players read the Normal row');
  }
});

test('difficulty: snapshot 29 keeps Leicht and Schwer, Normal is not stored; older saves and Classic load as Normal; hashed only when not Normal', {}, () => {
  assert.ok(SNAPSHOT_VERSION >= 29);
  for (const d of [0, 2]) {
    const w = plain({ edition: 'enhanced', difficulty: d });
    steps(w, 20);
    const snap = w.snapshot();
    assert.equal(snap.v, SNAPSHOT_VERSION);
    assert.equal(snap.difficulty, d);
    const r = restore(snap);
    assert.equal(r.difficulty, d);
    assert.equal(r.hash(), w.hash());
    steps(w, 30); steps(r, 30);
    assert.equal(r.hash(), w.hash(), 'the same course after the restore');
  }
  // Normal: no field, so a Normal snapshot is what it was before the setting existed
  const n = plain({ edition: 'enhanced' });
  assert.equal('difficulty' in n.snapshot(), false);
  // a version-28 save (no field) loads as Normal
  const old = plain({ edition: 'enhanced', difficulty: 0 }).snapshot();
  old.v = 28;
  delete old.difficulty;
  assert.equal(restore(old).difficulty, 1);
  // a Classic snapshot never carries it, and a forced field is ignored
  const c = plain({ difficulty: 2 });
  assert.equal('difficulty' in c.snapshot(), false);
  assert.equal(restore({ ...c.snapshot(), difficulty: 2 }).difficulty, 1);
  // the hash: Normal as before the setting existed; Leicht and Schwer each differently
  const none = plain({ edition: 'enhanced' }), normal = plain({ edition: 'enhanced', difficulty: 1 });
  const easy = plain({ edition: 'enhanced', difficulty: 0 }), hard = plain({ edition: 'enhanced', difficulty: 2 });
  assert.equal(normal.hash(), none.hash());
  assert.notEqual(easy.hash(), none.hash());
  assert.notEqual(hard.hash(), none.hash());
  assert.notEqual(easy.hash(), hard.hash());
});

test('difficulty: the free-play record (a restart keeps it) and the multiplayer setup carry it; Normal leaves both as they were', {}, () => {
  assert.equal(spDefaults().difficulty, 1, 'single player: Normal');
  assert.equal(mpDefaults().difficulty, 1, 'multiplayer: Normal');
  const base = { index: 0, goals: [], order: 0, title: '', briefing: '', mapFile: '', humanRace: 0, seed: -1, sizeBits: 9,
    races: [0, 1, 2].map(race => ({ race, present: true, computer: race !== 0, aiProfile: 0, gold: 0, startGoods: Array.from({ length: 9 }, () => [0, 0] as [number, number]),
      researchLevel: 0, preResearched: [], disabled: [], relations: [0, 0, 0] })) } as unknown as Mission;
  assert.equal('difficulty' in applyFreePlay(base, spDefaults(), 1), false, 'Normal: the record stays as it was');
  const easy = applyFreePlay(base, { ...spDefaults(), difficulty: 0 }, 1);
  assert.equal(easy.difficulty, 0);
  assert.equal(applyFreePlay(base, { ...spDefaults(), difficulty: 2 }, 1).difficulty, 2);
  // the restart (front end 3.11) keeps the record and draws a new seed
  assert.equal({ ...easy, seed: 7 }.difficulty, 0);
  const seats = [{ race: 0, kind: 'human' as const, slot: 0, name: 'A' }, { race: 1, kind: 'computer' as const }, { race: 2, kind: 'empty' as const }];
  assert.equal(mpMission(base, { mode: 'random', seed: 3, difficulty: 0, edition: 'enhanced' }, seats).difficulty, 0);
  assert.equal(mpMission(base, { mode: 'random', seed: 3, difficulty: 2, edition: 'enhanced' }, seats).difficulty, 2);
  assert.equal('difficulty' in mpMission(base, { mode: 'random', seed: 3 }, seats), false, 'absent: Normal');
});

class Client {
  ws: WebSocket;
  inbox: ServerMsg[] = [];
  constructor(url: string) {
    this.ws = new WebSocket(url);
    this.ws.onmessage = ev => { this.inbox.push(JSON.parse(String(ev.data)) as ServerMsg); };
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

test('difficulty: the multiplayer start message carries Leicht to every peer, whose worlds agree', { skip: typeof WebSocket === 'undefined' && 'no WebSocket client' }, async () => {
  const lobby = new Lobby({ messagesPerSecond: Infinity, burst: Infinity }) /* the test steps lockstep as fast as it can, not at game speed */;
  const server: Server = createServer((_req, res) => { res.writeHead(404); res.end(); });
  server.on('upgrade', (req, socket: Socket) => { const ws = acceptUpgrade(req, socket); if (ws) lobby.connect(ws); });
  await new Promise<void>(r => server.listen(0, '127.0.0.1', () => r()));
  const url = `ws://127.0.0.1:${(server.address() as { port: number }).port}/ws`;
  const [a, b] = [new Client(url), new Client(url)];
  await Promise.all([a.opened(), b.opened()]);
  a.send({ t: 'hello', name: 'A', version: BUILD_VERSION, proto: PROTOCOL_VERSION }); b.send({ t: 'hello', name: 'B', version: BUILD_VERSION, proto: PROTOCOL_VERSION });
  a.send({ t: 'create', name: 'Leicht', maxPlayers: 2, setup: { mode: 'random', seed: 5, edition: 'enhanced', difficulty: 0 } });
  const room = await a.waitFor('room');
  assert.equal(room.room.setup.difficulty, 0);
  b.send({ t: 'join', room: room.room.id, edition: 'enhanced' });
  await b.waitFor('room');
  a.send({ t: 'race', race: 0 }); b.send({ t: 'race', race: 1 });
  await a.waitFor('room'); await b.waitFor('room');
  a.send({ t: 'start' });
  const sa = await a.waitFor('start'), sb = await b.waitFor('start');
  assert.equal(sa.setup.difficulty, 0);
  assert.equal(sb.setup.difficulty, 0);
  const wa = plain({ edition: sa.setup.edition, difficulty: sa.setup.difficulty }), wb = plain({ edition: sb.setup.edition, difficulty: sb.setup.difficulty });
  assert.equal(wa.difficulty, 0);
  assert.equal(wa.hash(), wb.hash());
  for (const c of [a, b]) c.ws.close();
  await new Promise<void>(r => server.close(() => r()));
});

// ---------------------------------------------------------------- the parameter table

test('difficulty table: Normal leaves every personality as it is; Leicht asks more superiority, troops and patience, Schwer less', {}, () => {
  assert.equal(DIFFICULTY.length, 3);
  PERSONA.forEach((p, k) => assert.deepEqual(withLevel(p, DIFFICULTY[1]), p, `personality ${k} on Normal`));
  const N = DIFFICULTY[1];
  assert.deepEqual([N.raid, N.parties, N.budget, N.min, N.firstArmy, N.firstRaid, N.base, N.div, N.def, N.gold, N.bias], [100, 2, 3, 0, 0, 0, 0, 100, 100, 0, 0]);
  PERSONA.forEach((p, k) => {
    const e = withLevel(p, DIFFICULTY[0]), h = withLevel(p, DIFFICULTY[2]);
    assert.ok(e.sup > p.sup && h.sup < p.sup && h.sup >= 110, `superiority ${k}: ${e.sup} / ${p.sup} / ${h.sup}`);
    assert.ok(e.min > p.min && h.min <= p.min && h.min >= Math.min(6, p.min), `minimum army ${k}`);
    assert.ok(e.base > p.base && h.base < p.base, `offence base ${k}`);
    assert.ok(e.div > p.div && h.div < p.div && e.divOut > p.divOut && h.divOut < p.divOut, `offence divisor ${k}`);
    assert.equal(e.def, p.def, `Leicht keeps the defence (${k})`);
    assert.ok(h.def > p.def, `Schwer keeps more (${k})`);
    if (p.raid) assert.ok(e.raid > p.raid && h.raid < p.raid, `raid interval ${k}`);
    else assert.ok(!e.raid && !h.raid, 'the builder never raids');
  });
  // the attack threshold: an army 1.3 times the target's defence, the aggressive personality (1.2)
  const sup = (d: number) => withLevel(PERSONA[0], DIFFICULTY[d]).sup;
  assert.deepEqual([0, 1, 2].map(d => attackReady(130, 12, 100, sup(d), 8)), [false, true, true]);
  // 1.15 times, the opportunist (1.5): only Schwer
  const opp = (d: number) => withLevel(PERSONA[1], DIFFICULTY[d]).sup;
  assert.deepEqual([0, 1, 2].map(d => attackReady(150, 12, 100, opp(d), 8)), [false, true, true]);
  assert.deepEqual([0, 1, 2].map(d => attackReady(130, 12, 100, opp(d), 8)), [false, false, true]);
  // the minimum army with the escalating personality's growth
  assert.deepEqual([0, 1, 2].map(d => minArmy(0, 0, DIFFICULTY[d].min)), [12, 8, 6]);
  assert.deepEqual([0, 1, 2].map(d => minArmy(5, 200000, DIFFICULTY[d].min)), [22, 18, 16]);
  assert.equal(minArmy(5, 200000), minArmy(5, 200000, 0), 'Normal as before');
  // the raid budget: Leicht stops at a fifth lost, Normal and Schwer at a third
  assert.equal(raidBudget([10, 0, 0, 0, 0, 0], [2, 0, 0, 0, 0, 0], DIFFICULTY[0].budget), false);
  assert.equal(raidBudget([10, 0, 0, 0, 0, 0], [2, 0, 0, 0, 0, 0], DIFFICULTY[1].budget), true);
  assert.equal(raidBudget([10, 0, 0, 0, 0, 0], [2, 0, 0, 0, 0, 0]), true, 'the default is Normal\'s');
  // diplomacy: the tendency moves with the level; Normal adds nothing
  const f: Factors = { profile: 0, mine: 100, theirs: 100, border: 200, grudge: 0, rel: 1, lasted: 0, common: false, crowded: false };
  const op = [0, 1, 2].map(d => opinionTarget({ ...f, bias: DIFFICULTY[d].bias }));
  assert.equal(op[1], opinionTarget(f));
  assert.ok(op[0] > op[1] && op[1] > op[2], `opinions ${op}`);
});

// ---------------------------------------------------------------- the computer player

/** Pimmons mission 7 (128 x 128): the Amazons a computer town at (8, 1) that can train archers, the Pimmons a town at (74, 100); no AI started */
function mission(difficulty: number, edition: 'classic' | 'enhanced' = 'enhanced'): World {
  const m = parseMdb(readFileSync(`${DATA}/Pimmons.mdb`)).find(x => x.order === 7)!;
  const pick = CLASS_TILESET.map(name => parseOs(readFileSync(`${DATA}/${name}.os`)).pick);
  const terrain = generateTerrain(m.seed, m.sizeBits, pick);
  const objects = parseDvm(readFileSync(`${DATA}/${m.mapFile.replace(/\\/g, '/')}`));
  return new World(terrain, objects, parseOdb(readFileSync(`${DATA}/dv.odb`)), { ...setupOf(m), ai: false, edition, difficulty });
}
function player(race: number, profile: number): AiPlayer {
  return { race, profile, think: 0, army: 0, armyTown: -1, armyMembers: [], lastArmy: 0, lastMission: [0, 0, 0], discovered: [], cursor: 0, started: [], founding: 0, noSite: 0 };
}
/** the Amazons as an Enhanced computer player, every armed unit of both nations removed, the pair hostile */
function computer(difficulty: number, profile = 0) {
  const w = mission(difficulty);
  for (const e of [...w.entities]) if (e.kind === 0 && e.alive && e.owner >= 0 && w.ai.power(e) > 0) w.combat.die(e);
  const home = w.economy.towns[0], foe = w.economy.towns[1];
  const ps = player(0, profile);
  w.ai.players[0] = ps;
  w.ai.startTown(home);
  w.diplomacy.setRelation(0, 1, 0);
  return { w, ps, home, foe, plus: w.ai.plus, m: milNation(w.ai.plus, 0) };
}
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
const spawn = (w: World, race: number, type: number, at: [number, number][], town: number): Entity[] => at.map(([x, y]) => w.spawnUnit(race, type, x, y, town));
const HUNTER = 17, ARCHER = 29, SWORD = 31;

test('difficulty in play: the same army launches against a defence 1.13 times weaker only on Schwer; Leicht waits for its first attack tick', { skip }, () => {
  // an overwhelming army (12 hunters, 63,000, against one swordsman, 15,500: four times): Normal and
  // Schwer march at once, Leicht only from its first attack tick on
  const launched: boolean[] = [];
  for (const d of [0, 1, 2]) {
    const { w, plus, ps, home, foe, m } = computer(d);
    assert.equal(persona(w.ai, ps).sup, withLevel(PERSONA[0], DIFFICULTY[d]).sup);
    spawn(w, 1, SWORD, cells(w, foe.x, foe.y, 3, 8, 1), foe.id);
    militaryThink(plus, ps);
    const army = spawn(w, 0, HUNTER, cells(w, m.rx, m.ry, 0, 4, 12), home.id);
    for (const u of army) u.group = Grp.Army;
    militaryThink(plus, ps);
    launched.push(m.ph === 1);
    if (d === 0) {
      assert.ok(w.tick < DIFFICULTY[0].firstArmy);
      w.tick = DIFFICULTY[0].firstArmy;
      militaryThink(plus, ps);
      assert.equal(m.ph, 1, 'Leicht marches from its first attack tick on');
    }
  }
  assert.deepEqual(launched, [false, true, true], 'Leicht: no main attack before tick 48,000, however strong');
  // against three swordsmen and a wounded fourth (hp 88: 55,800, 1.13 times): Schwer only
  const close: boolean[] = [];
  for (const d of [1, 2]) {
    const { w, plus, ps, home, foe, m } = computer(d);
    const guards = spawn(w, 1, SWORD, cells(w, foe.x, foe.y, 3, 8, 4), foe.id);
    guards[3].hp = 88;
    militaryThink(plus, ps);
    const army = spawn(w, 0, HUNTER, cells(w, m.rx, m.ry, 0, 4, 12), home.id);
    for (const u of army) u.group = Grp.Army;
    militaryThink(plus, ps);
    close.push(m.ph === 1);
  }
  assert.deepEqual(close, [false, true], 'about 1.13 times: below Normal\'s 1.2, above Schwer\'s 1.1');
});

test('difficulty in play: offence recruiting grows from Leicht to Schwer, and Schwer turns piled-up gold into more soldiers', { skip }, () => {
  const archers: number[] = [];
  for (const [d, money] of [[0, 5000], [1, 5000], [2, 5000], [2, 200000]] as const) {
    const { w, plus, ps, home } = computer(d);
    home.population = 60;
    w.economy.players[0]!.money = money;
    militaryThink(plus, ps);
    archers.push(w.ai.town(home.id)!.C[ARCHER]);
  }
  // K = (60 - base) / div with the aggressive personality (base 12, div 5): Leicht 44 / 7, Normal
  // 48 / 5, Schwer 50 / 3, plus one per 20,000 gold (at most 10); archers get half
  assert.deepEqual(archers, [3, 4, 8, 13]);
  // the defence keeps its heads on Leicht (the same factor), more on Schwer
  const def = [0, 1, 2].map(d => { const { w, ps } = computer(d); return persona(w.ai, ps).def; });
  assert.deepEqual(def, [100, 100, 110]);
});
