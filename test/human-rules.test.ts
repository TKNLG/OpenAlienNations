// The Enhanced Edition's measuring switches (docs/game/enhanced-edition.md 2.13, "Human rules"):
// World.humanRules (snapshot version 31, stored and hashed only when set; older saves load with
// none), Classic ignoring them, and each switch doing what it says on a small world: the human
// happiness formula and criminal divisor for computer towns (births and decay follow), no food
// gift, paid imports, human hauling (every free porter hauls, the leisure job).
// The synthetic tests need no game data; the others need AN_DATA.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { DATA, rulesOf } from './helpers/mission.ts';
import { World, Kind, SNAPSHOT_VERSION, humanRulesOf, type WorldSetup, type WorldSnapshot } from '../src/engine/world.ts';
import { HumanRule, HUMAN_RULE_NAMES, HUMAN_RULES_ALL, HUMAN_RULE_MASK, T, happinessFormula, type Town } from '../src/engine/economy.ts';
import { parseMdb } from '../src/formats/mission.ts';
import { parseOs } from '../src/formats/os.ts';
import { parseIdb } from '../src/formats/idb.ts';
import { CLASS_TILESET, type Terrain } from '../src/world/terrain.ts';
import { buildGeneratedWorld } from '../src/world/free-play.ts';
import { applyFreePlay, spDefaults } from '../src/client/frontend/freeplay.ts';
import { MF, MERCHANT } from '../src/engine/trade.ts';
import { MsRand } from '../src/world/rand.ts';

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

test('human rules: Enhanced keeps the switch bits, Classic always has none; names and numbers', {}, () => {
  assert.deepEqual([HumanRule.Happiness, HumanRule.Food, HumanRule.Imports, HumanRule.Hauling, HUMAN_RULES_ALL], [1, 2, 4, 8, 15]);
  assert.deepEqual([HumanRule.ForeignLuxOne, HumanRule.ForeignLuxNone, HumanRule.Vision, HUMAN_RULE_MASK], [16, 32, 64, 127]);
  assert.deepEqual([...HUMAN_RULE_NAMES], ['happiness', 'food', 'imports', 'hauling', 'foreignluxone', 'foreignluxnone', 'vision']);
  assert.equal(humanRulesOf(['happiness', 'imports']), 5);
  assert.equal(humanRulesOf(['hauling', 'nope']), 8, 'unknown names are dropped');
  assert.equal(humanRulesOf(['foreignluxone', 'happiness']), 17);
  assert.deepEqual([undefined, null, 'x', 1.5, -1, 99, 0, 6, 128 + 32, 128 + 64].map(humanRulesOf), [0, 0, 0, 0, 127, 99, 0, 6, 32, 64]);
  assert.equal(humanRulesOf(['vision', 'food']), 66);
  assert.equal(plain({ edition: 'enhanced' }).humanRules, 0, 'absent: none');
  assert.equal(plain({ edition: 'enhanced', humanRules: 5 }).humanRules, 5);
  assert.equal(plain({ humanRules: 15 }).humanRules, 0, 'Classic ignores them');
  assert.equal(plain({ humanRules: 15 }).economy.humanRule(HumanRule.Happiness), false);
});

test('human rules: snapshot 31 keeps the switches, none is not stored, older saves load without; hashed only when set', {}, () => {
  assert.ok(SNAPSHOT_VERSION >= 31);
  const w = plain({ edition: 'enhanced', humanRules: 7 });
  steps(w, 20);
  const snap = w.snapshot();
  assert.equal(snap.v, SNAPSHOT_VERSION);
  assert.equal(snap.humanRules, 7);
  const r = restore(snap);
  assert.equal(r.humanRules, 7);
  assert.equal(r.hash(), w.hash());
  steps(w, 30); steps(r, 30);
  assert.equal(r.hash(), w.hash(), 'the same course after the restore');
  // none: no field, so the snapshot and the hash are what they were before the switches existed
  const n = plain({ edition: 'enhanced' }), n0 = plain({ edition: 'enhanced', humanRules: 0 });
  assert.equal('humanRules' in n.snapshot(), false);
  assert.equal(n.hash(), n0.hash());
  assert.notEqual(n.hash(), plain({ edition: 'enhanced', humanRules: 1 }).hash(), 'a set switch is part of the hash');
  assert.equal(plain().hash(), plain({ humanRules: 15 }).hash(), 'a Classic world hashes as before whatever it is given');
  // a version-30 save (no field) loads with none; a Classic snapshot with a stray field too
  const old = plain({ edition: 'enhanced', humanRules: 3 }).snapshot();
  old.v = 30;
  delete old.humanRules;
  assert.equal(restore(old).humanRules, 0);
  const classic = plain().snapshot();
  classic.humanRules = 15;
  assert.equal(restore(classic).humanRules, 0);
  // the foreign-luxury variant bits (2.13 "Step 2, round 3") are kept and hashed like the others
  const v = plain({ edition: 'enhanced', humanRules: 1 | 32 });
  steps(v, 20);
  const vs = v.snapshot();
  assert.equal(vs.humanRules, 33);
  assert.equal(restore(vs).humanRules, 33);
  assert.equal(restore(vs).hash(), v.hash());
  assert.notEqual(v.hash(), plain({ edition: 'enhanced', humanRules: 1 }).hash());
  assert.equal(plain().hash(), plain({ humanRules: 127 }).hash(), 'a Classic world given every bit hashes as before');
});

test('human rules: the happiness formula as a function is the one of economy.md 5.5', {}, () => {
  // one open need, food for a round, no criminal: 83; without food 50; a criminal of 19 costs 1 or 2
  assert.equal(happinessFormula(0, 20, 4, 1, 0, 140).h, 83);
  assert.equal(happinessFormula(0, 20, 0, 1, 0, 140).h, 50);
  assert.equal(happinessFormula(1, 19, 10, 0, 0, 126).h, 98);
  // the motivation bonus: about the slider percent in points, capped at 100
  assert.deepEqual(happinessFormula(0, 20, 0, 1, 28, 140), { crime: 0, foodPct: 0, needsPct: 50, h: 70, bonus: 1 });
  assert.equal(happinessFormula(0, 20, 4, 0, 0, 140).bonus, 0, 'no bonus branch at 100');
});

// ---------------------------------------------------------------- the switches on a free-play world

const RACE_DIRS = ['AMAZONS', 'PIMONS', 'SAJIKI'];
/** a free-play world with three computer players (as tools/ai-bench.ts --mode ai3), seed 1 */
function freePlay(edition: 'classic' | 'enhanced', humanRules: number, ai: boolean): World {
  const rules = rulesOf(DATA, false);
  const pick = CLASS_TILESET.map(name => parseOs(readFileSync(`${DATA}/${name}.os`)).pick);
  const idb = RACE_DIRS.map(d => parseIdb(readFileSync(`${DATA}/${d}/DV.idb`)));
  const hallOf = (race: number) => { const r = rules.rules.get(((race << 16) | 40) >>> 0); return r ? { sizeX: r.sizeX, sizeY: r.sizeY, radius: r.radius || 25 } : undefined; };
  const base = parseMdb(readFileSync(`${DATA}/Infinite.mdb`))[0];
  const m0 = applyFreePlay(base, spDefaults(), 1);
  const m = { ...m0, races: m0.races.map(r => ({ ...r, present: true, computer: true })) };
  const g = buildGeneratedWorld(m, { player: 0, hallOf, pick });
  return new World(g.terrain, g.result.objects, rules.rules, {
    races: m.races, costs: idb.map(l => l.map(i => i.cost)), prerequisites: idb.map(l => l.map(i => i.prerequisites)),
    goals: m.goals, weapons: rules.weapons, orders: [], lists: g.result.lists, edition, humanRules, ai,
  });
}
const townOf = (w: World, race: number) => w.economy.towns.find(t => t.alive && t.race === race)!;
const hallOf = (w: World, t: Town) => w.get(t.hall)!;
const H = HumanRule;
/** number of rand() draws a call makes (the world's generator is a plain LCG) */
function draws(w: World, f: () => void): number {
  const probe = new MsRand(w.rand.state);
  f();
  for (let n = 0; n < 10000; n++) { if (probe.state === w.rand.state) return n; probe.next(); }
  throw new Error('generator diverged');
}

test('human rules, happiness: a computer town gets the human formula (one open need: 83), without the switch 100, Classic ignores it', { skip }, () => {
  for (const [edition, rules, want] of [['enhanced', H.Happiness, 83], ['enhanced', 0, 100], ['enhanced', H.Food | H.Imports | H.Hauling, 100], ['classic', 15, 100]] as const) {
    const w = freePlay(edition, rules, false);
    const t = townOf(w, 1);
    assert.ok(w.economy.players[1]!.computer && hallOf(w, t).active && t.population > 0);
    t.stock[4] = 25; t.open = [58];
    w.economy.updateHappiness(t);
    assert.equal(t.happiness, want, `${edition} ${rules}`);
    assert.equal(t.needsPct, want === 83 ? 50 : 100);
  }
});

test('foreign luxuries: Enhanced counts the open ones as one need (R7, variant A) or none (bit B) in needs%, for every town; the set stays', { skip }, () => {
  // a town of 80 with every building need closed, its own luxury in stock and food for a round: the
  // ceilings of 2.13 "Step 2, round 3" (C, the original: 77 with both foreign luxuries open, 83 with one;
  // the Enhanced rule R7 is variant A, so the bit ForeignLuxOne changes nothing)
  const cases: [string, number, number, number, number][] = [
    ['enhanced', H.Happiness, 83, 83, 1], ['enhanced', H.Happiness | H.ForeignLuxOne, 83, 83, 1],
    ['enhanced', H.Happiness | H.ForeignLuxNone, 100, 100, 0], ['enhanced', H.Happiness | H.ForeignLuxOne | H.ForeignLuxNone, 100, 100, 0],
    ['classic', 63, 100, 100, 2],
  ];
  for (const [edition, rules, both, one, counted] of cases) {
    const w = freePlay(edition as 'classic' | 'enhanced', rules, false);
    const t = townOf(w, 1);
    const own = 1006 + t.race, foreign = [1006, 1007, 1008].filter(g => g !== own);
    t.population = 80; t.stock[4] = 16; t.stock[6 + t.race] = 3;
    t.open = [...foreign];
    w.economy.updateHappiness(t);
    assert.equal(t.happiness, both, `${edition} ${rules}: both foreign luxuries open`);
    assert.equal(w.economy.openNeedsCounted(t), edition === 'classic' ? 2 : counted);
    assert.deepEqual(t.open, foreign, 'the open set itself is unchanged');
    t.open = [foreign[0]];
    w.economy.updateHappiness(t);
    assert.equal(t.happiness, one, `${edition} ${rules}: one open`);
    // the own luxury and the building needs count as before
    t.open = [51, own, foreign[0], foreign[1]].sort((a, b) => a - b);
    assert.equal(w.economy.openNeedsCounted(t), edition === 'classic' ? 4 : 2 + counted);
  }
  // a human town (the rule is for every town): an idle-human world is not needed, the count does not
  // look at the nation; R7 without any measuring bit, the original in Classic, B under its bit
  for (const [edition, rules, counted] of [['enhanced', 0, 2], ['classic', 0, 3], ['enhanced', H.ForeignLuxNone, 1]] as const) {
    const w = freePlay(edition, rules, false);
    const t = townOf(w, 0);
    t.open = [58, 1007, 1008];
    assert.equal(w.economy.openNeedsCounted(t), counted, `${edition} ${rules}`);
  }
});

test('foreign luxuries: R7 in a human town of the Enhanced Edition: happiness 83 with both open and everything else in order (the original: 77)', { skip }, () => {
  for (const [edition, want] of [['enhanced', 83], ['classic', 77]] as const) {
    const w = freePlay(edition, 0, false);
    const t = townOf(w, 0);
    // the nation as a human player's (the helper's worlds have computer nations only)
    w.economy.players[0]!.computer = false;
    const own = 1006 + t.race;
    t.population = 80; t.stock[4] = 16; t.stock[6 + t.race] = 3;
    t.open = [1006, 1007, 1008].filter(g => g !== own);
    w.economy.updateHappiness(t);
    assert.equal(t.happiness, want, edition);
  }
});

test('human rules, happiness: the criminal divisor 9 / 18 instead of 36 for computer towns', { skip }, () => {
  const born = (rules: number, pop: number, h: number) => {
    const w = freePlay('enhanced', rules, false);
    const t = townOf(w, 2), hall = hallOf(w, t);
    hall.occupancy--;   // a free resident place
    t.population = pop; t.happiness = h;
    const u = w.economy.birth(hall, T.Porter, false)!;
    return u.oid & 0xffff;
  };
  assert.equal(born(0, 18, 100), T.Porter, 'computer town: 18 is no multiple of 36');
  assert.equal(born(H.Happiness, 18, 100), T.Criminal, 'human rule: 18 is a multiple of 18');
  assert.equal(born(0, 9, 70), T.Porter);
  assert.equal(born(H.Happiness, 9, 70), T.Criminal, 'human rule below 90: every 9th');
  assert.equal(born(H.Happiness, 9, 95), T.Porter, 'human rule from 90: every 18th');
});

test('human rules, happiness: births are rolled below 80 and buildings decay below 50 in a computer town', { skip }, () => {
  for (const on of [false, true]) {
    const w = freePlay('enhanced', on ? H.Happiness : 0, false);
    const t = townOf(w, 0), eco = w.economy;
    w.economy.players[0]!.money = 1000;
    // no food, two open needs: (33 + 100 + 0) / 3 = 44
    t.stock[4] = 0; t.open = [51, 58];
    eco.updateHappiness(t);
    assert.equal(t.happiness, on ? 44 : 100);
    const roll = (eco as unknown as { birthRoll(t: Town): boolean }).birthRoll.bind(eco);
    assert.equal(draws(w, () => roll(t)), on ? 1 : 0, 'one rand() per roll below 80, none at 100');
    const hall = hallOf(w, t), hp = hall.hp;
    (eco as unknown as { decay(t: Town): void }).decay(t);
    assert.equal(hall.hp, on ? hp - 2 : hp, 'below 50: 2 hit points every 600 ticks');
  }
});

test('human rules, imports: a computer buyer pays for an import from another race like a human (limited by its money)', { skip }, () => {
  for (const on of [false, true]) {
    const w = freePlay('enhanced', on ? H.Imports : 0, false);
    const seller = townOf(w, 0), buyer = townOf(w, 1), trade = w.trade;
    seller.capacity = 50; seller.stock[4] = 40;
    trade.set(seller.id, 4, MF.Sell, 1); trade.set(seller.id, 4, MF.MinStock, 15); trade.set(seller.id, 4, MF.MinPrice, 3);
    buyer.capacity = 50; buyer.stock[4] = 8;
    trade.set(buyer.id, 4, MF.Buy, 1); trade.set(buyer.id, 4, MF.MaxStock, 37); trade.set(buyer.id, 4, MF.MaxPrice, 10);
    const ps = w.economy.players[0]!, pb = w.economy.players[1]!;
    ps.money = 100; pb.money = 10;
    const u = w.spawnUnit(0, MERCHANT, seller.x, seller.y + 3, seller.id);
    assert.equal(trade.exchange(u, seller, buyer, true), 4);
    if (on) {
      assert.deepEqual([u.carryAmount, ps.money, pb.money], [3, 109, 1], '10 / 3 = 3 units affordable, paid at 3 each');
    } else {
      assert.deepEqual([u.carryAmount, ps.money, pb.money], [5, 115, 10], 'the computer pays nothing (ai-diplomacy-trade.md 4.4)');
    }
  }
});

test('human rules, hauling: every free porter hauls in a computer town and idle porters get the leisure job; Classic ignores it', { skip }, () => {
  for (const [edition, rules, group, leisure] of [['enhanced', 0, 50, false], ['enhanced', H.Hauling, 0, true], ['classic', 15, 50, false]] as const) {
    const w = freePlay(edition, rules, true);
    const t = townOf(w, 0);
    assert.equal(w.logistics.haulGroup(t), group, `${edition} ${rules}`);
    assert.equal([...w.sched.jobs()].some(j => j.kind === 0x03 && j.owner === t.id), leisure);
  }
});

test('human rules, food: no +2 food gift for an Enhanced computer town that finds nothing edible', { skip }, () => {
  for (const on of [false, true]) {
    const w = freePlay('enhanced', on ? H.Food : 0, true);
    // nothing edible on the map: animals (class 7) and bushes (class 9) gone, every store empty
    for (const e of [...w.entities]) { const cls = w.rules.get(e.oid)?.cls; if (e.kind !== Kind.Building && (cls === 7 || cls === 9)) w.removeEntity(e); }
    for (const t of w.economy.towns) t.stock[4] = 0;
    let got = 0;
    const add = w.economy.addGood.bind(w.economy);
    w.economy.addGood = (t: Town, good: number, n: number) => { if (good === 4) got += n; return add(t, good, n); };
    steps(w, 600);
    if (on) assert.equal(got, 0, 'no food from anywhere');
    else assert.ok(got >= 2 * 3 * 3, `the gift: 2 food per town every 150 ticks (got ${got})`);
  }
});
