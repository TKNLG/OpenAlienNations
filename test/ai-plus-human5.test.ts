// The Enhanced computer player under the human rules, step 2 round 5 (docs/game/enhanced-edition.md
// 2.13 "Step 2, round 5"): money and the motivation slider. The budget for the upkeep of need
// buildings, farms and luxury works with the treasury rule and the training floor, and the
// motivation slider for towns its bonus lifts to 80, paid from the treasury above the floor.
// Everything acts only with the happiness switch; without it the routines are never called (the hash
// identity of whole worlds is checked with the benchmark, enhanced-edition.md section 4). Needs AN_DATA.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { DATA, rulesOf } from './helpers/mission.ts';
import { World, type Entity } from '../src/engine/world.ts';
import { HumanRule, happinessFormula, type Town } from '../src/engine/economy.ts';
import { parseMdb } from '../src/formats/mission.ts';
import { parseOs } from '../src/formats/os.ts';
import { parseIdb } from '../src/formats/idb.ts';
import { CLASS_TILESET } from '../src/world/terrain.ts';
import { buildGeneratedWorld } from '../src/world/free-play.ts';
import { applyFreePlay, spDefaults } from '../src/client/frontend/freeplay.ts';
import { U, B } from '../src/engine/ai-defs.ts';
import {
  humanBudget, humanMotivation, affordable, trainingFloor, motivationWanted, motivationPlan,
  FLOOR_MIN, FLOOR_ORDERS, FLOOR_ROUNDS, BUDGET_ROUNDS, MOT_CAP, MOT_ROUNDS,
} from '../src/engine/ai-plus/needs.ts';
import { findSite, ruleOf } from '../src/engine/ai-plus/sites.ts';

const skip = !existsSync(`${DATA}/dv.odb`) && 'AN_DATA not set';
const RACE_DIRS = ['AMAZONS', 'PIMONS', 'SAJIKI'];
const H = HumanRule;
const FOOD = 4;
/** a free-play world with three computer players (as tools/ai-bench.ts --mode ai3) */
function freePlay(humanRules: number, ai = true, seed = 1): World {
  const rules = rulesOf(DATA, false);
  const pick = CLASS_TILESET.map(name => parseOs(readFileSync(`${DATA}/${name}.os`)).pick);
  const idb = RACE_DIRS.map(d => parseIdb(readFileSync(`${DATA}/${d}/DV.idb`)));
  const hallOf = (race: number) => { const r = rules.rules.get(((race << 16) | 40) >>> 0); return r ? { sizeX: r.sizeX, sizeY: r.sizeY, radius: r.radius || 25 } : undefined; };
  const base = parseMdb(readFileSync(`${DATA}/Infinite.mdb`))[0];
  const m0 = applyFreePlay(base, spDefaults(), seed);
  const m = { ...m0, races: m0.races.map(r => ({ ...r, present: true, computer: true })) };
  const g = buildGeneratedWorld(m, { player: 0, hallOf, pick });
  return new World(g.terrain, g.result.objects, rules.rules, {
    races: m.races, costs: idb.map(l => l.map(i => i.cost)), prerequisites: idb.map(l => l.map(i => i.prerequisites)),
    goals: m.goals, weapons: rules.weapons, orders: [], lists: g.result.lists, edition: 'enhanced', humanRules, ai,
  });
}
const townOf = (w: World, race: number) => w.economy.towns.find(t => t.alive && t.race === race)!;
const steps = (w: World, n: number) => { for (let i = 0; i < n; i++) w.step(); };
/** a completed building of `type` for town t at the site finder's site (not staffed) */
function built(w: World, t: Town, type: number): Entity {
  const r = ruleOf(w.ai, t, type)!, p = w.economy.players[t.race]!;
  if (r.invention >= 0) p.progress[r.invention] = p.costs[r.invention];
  const site = findSite(w.ai, t, type, null);
  assert.ok(site, `a site for ${type}`);
  const b = w.logistics.placeBuilding(t, type, site![0], site![1])!;
  w.logistics.complete(b);
  for (let l = 0; l < t.lists.length; l++) t.lists[l] = t.lists[l].filter(id => id !== b.id);
  t.workerReqs = t.workerReqs.filter(([, id]) => id !== b.id);
  assert.ok(r);
  return b;
}
const research = (w: World, race: number, type: number) => {
  const p = w.economy.players[race]!, r = w.rules.get(((race << 16) | type) >>> 0)!;
  if (r.invention >= 0) p.progress[r.invention] = p.costs[r.invention];
};
/** the nation's money plan made plain: one town, its income and upkeep set, nothing pending */
function onlyTown(w: World, race: number, income: number, overheads: number, money: number): Town {
  const t = townOf(w, race);
  for (const id of w.economy.players[race]!.towns) { const o = w.economy.towns[id]; if (o && o !== t) o.alive = false; }
  t.income = income; t.overheads = overheads;
  w.economy.players[race]!.money = money;
  return t;
}
/** run the economy job's phase 0 of town t (gathering, the crop ring, repairs, sliders, motivation) */
function economy0(w: World, t: Town): void {
  const job = w.sched.get(w.ai.town(t.id)!.economy)!;
  job.data[0] = 0; w.ai.runJob(job);
}

// ---------------------------------------------------------------- the switch and the floor

test('round 5 acts only with the happiness switch', { skip }, () => {
  for (const rules of [0, H.Food, H.Imports, H.Hauling, H.Food | H.Imports | H.Hauling, H.Vision]) {
    const w = freePlay(rules, false);
    assert.equal(humanBudget(w.ai), false, `rules ${rules}`);
    assert.equal(humanMotivation(w.ai), false, `rules ${rules}`);
  }
  const w = freePlay(H.Happiness, false);
  assert.equal(humanBudget(w.ai), true);
  assert.equal(humanMotivation(w.ai), true);
});

test('the training floor: FLOOR_ORDERS orders of the dearest fighter the nation can train, at least FLOOR_MIN', { skip }, () => {
  const w = freePlay(H.Happiness);
  steps(w, 50);
  const t = townOf(w, 1), race = t.race;
  assert.equal(trainingFloor(w.ai, race), FLOOR_MIN, 'no training building: the minimum');
  const price = (type: number) => w.rules.get(((race << 16) | type) >>> 0)!.money;
  built(w, t, B.Barracks);
  research(w, race, U.Archer);
  assert.equal(trainingFloor(w.ai, race), Math.max(FLOOR_MIN, FLOOR_ORDERS * price(U.Archer)), 'archers only');
  research(w, race, 31);   // the swordsman (Schwertkämpfer, 380)
  assert.equal(trainingFloor(w.ai, race), Math.max(FLOOR_MIN, FLOOR_ORDERS * price(31)), 'the swordsman is the dearest');
  // a researched soldier without its training building (the mage tower) does not count
  research(w, race, 32);
  assert.equal(trainingFloor(w.ai, race), Math.max(FLOOR_MIN, FLOOR_ORDERS * price(31)), 'no mage tower: the mage is not trainable');
  // another nation's barracks does not count
  assert.equal(trainingFloor(w.ai, 2), FLOOR_MIN);
});

// ---------------------------------------------------------------- the budget

test('the budget: the share rule as before; beyond it the treasury rule replaces the 2,000-gold cliff', { skip }, () => {
  const w = freePlay(H.Happiness, false);
  const race = 0, floor = trainingFloor(w.ai, race), flow = Math.trunc(floor / FLOOR_ROUNDS);
  // the share rule: the surplus after the upkeep stays at 40 % of the income, whatever the money
  let t = onlyTown(w, race, 1000, 500, 0);
  assert.equal(affordable(w.ai, t, 20, 0), true, 'surplus 480 of 1000');
  assert.equal(affordable(w.ai, t, 20, 100), false, 'what the planner run took on counts: surplus 380');
  // never an upkeep beyond the income, however rich (round 4 took anything from 2,000 gold on)
  t = onlyTown(w, race, 1000, 990, 1_000_000);
  assert.equal(affordable(w.ai, t, 20, 0), false, 'surplus -10');
  // a surplus that covers the training flow: affordable from the floor on
  t = onlyTown(w, race, 1000, 800, floor - 1);
  assert.equal(affordable(w.ai, t, 20, 0), false, 'below the floor');
  w.economy.players[race]!.money = floor;
  assert.equal(affordable(w.ai, t, 20, 0), true, 'surplus 180 >= the flow, money at the floor');
  // a shortfall of the training flow: the treasury above the floor pays it for BUDGET_ROUNDS rounds
  t = onlyTown(w, race, 1000, 1000 - 20 - flow + 5, 0);   // the surplus after the new upkeep: flow - 5
  const need = floor + BUDGET_ROUNDS * 5;
  w.economy.players[race]!.money = need - 1;
  assert.equal(affordable(w.ai, t, 20, 0), false, 'one gold short');
  w.economy.players[race]!.money = need;
  assert.equal(affordable(w.ai, t, 20, 0), true, 'the treasury pays the shortfall');
  // the unstaffed need buildings, farms and luxury works count as upkeep already taken on
  t = onlyTown(w, race, 1000, 800, floor);
  built(w, t, B.Farm);   // completed, not staffed: pending
  const farm = ruleOf(w.ai, t, B.Farm)!.money;
  assert.equal(affordable(w.ai, t, 200 - flow - farm + 1, 0), false, 'the pending farm leaves the surplus below the flow');
  assert.equal(affordable(w.ai, t, 200 - flow - farm, 0), true);
});

test('the budget without the round-5 rule (a world without the switch): the old cliff', { skip }, () => {
  const w = freePlay(0, false);
  const t = onlyTown(w, 0, 1000, 990, 2000);
  assert.equal(affordable(w.ai, t, 20, 0), true, 'rounds 1..4: anything from 2,000 gold on');
  w.economy.players[0]!.money = 1999;
  assert.equal(affordable(w.ai, t, 20, 0), false);
});

// ---------------------------------------------------------------- the motivation slider

test('the slider a town wants: the smallest percent that lifts it to 80, with both truncations', { skip }, () => {
  const w = freePlay(H.Happiness);
  steps(w, 50);
  const t = townOf(w, 0);
  t.population = 30; t.income = 210; t.stock[FOOD] = 0; t.open = [];
  // food% 0, needs% 100, no criminal: (100 + 100 + 0) / 3 = 66
  assert.equal(happinessFormula(0, 30, 0, 0, 0, 210).h, 66);
  // 14 points: 14 % gives M = 29 and a bonus of trunc(2900 / 210) = 13; 15 % gives 31 and 14
  assert.equal(motivationWanted(w.ai, t, 0, 1), 15);
  const m = Math.trunc((15 * 210) / 100);
  assert.ok(happinessFormula(0, 30, 0, 0, m, 210).h >= 80, 'the bonus of 15 % lifts it to 80');
  assert.ok(happinessFormula(0, 30, 0, 0, Math.trunc((14 * 210) / 100), 210).h < 80, '14 % does not');
  // no free resident place beyond the homeless: no birth to gain
  assert.equal(motivationWanted(w.ai, t, 0, 0), 0);
  // at 80 or more already: nothing
  t.stock[FOOD] = 50;
  assert.equal(motivationWanted(w.ai, t, 0, 1), 0);
  // more than MOT_CAP points short: nothing (6 criminals of 30: crime% 20, h 60; 7: h 59)
  t.stock[FOOD] = 0;
  assert.equal(happinessFormula(6, 30, 0, 0, 0, 210).h, 60);
  assert.equal(motivationWanted(w.ai, t, 6, 1), 20 <= MOT_CAP ? 20 : 0, '20 points: 20 % (M 42, bonus 20)');
  assert.equal(happinessFormula(7, 30, 0, 0, 0, 210).h, 59);
  assert.equal(motivationWanted(w.ai, t, 7, 1), 22 <= MOT_CAP ? 22 : 0, '21 points: 22 % (21 % gives a bonus of 20)');
  // no income: no slider
  t.income = 0;
  assert.equal(motivationWanted(w.ai, t, 0, 1), 0);
});

test('the nation\'s plan: the cheapest towns first, while the treasury above the floor pays MOT_ROUNDS rounds of it', { skip }, () => {
  const w = freePlay(H.Happiness);
  steps(w, 50);
  const race = 1, t1 = townOf(w, race), hall1 = w.get(t1.hall)!;
  // a second town of the nation with its town hall active and its three places free
  const hall2 = w.spawn({ cls: 1, group: race, type: B.TownHall, owner: -1, x: (Math.floor(hall1.x / 256) + 40) & (w.size - 1), y: Math.floor(hall1.y / 256), z: 0 });
  const t2 = w.economy.foundTown(race, 99, hall2);
  hall2.complete = true; hall2.active = true; hall2.occupancy = 0;
  for (const [t, pop] of [[t1, 30], [t2, 60]] as [Town, number][]) { t.population = pop; t.income = 7 * pop; t.stock[FOOD] = 0; t.open = []; t.homeless = []; }
  hall1.occupancy = 0;
  const crim = new Map<number, number>();
  for (const e of w.entities) if ((e.oid & 0xffff) === U.Criminal && e.kind === 0 && (e.oid >>> 16) === race) crim.set(e.town, (crim.get(e.town) ?? 0) + 1);
  const want = (t: Town) => motivationWanted(w.ai, t, crim.get(t.id) ?? 0, 3);
  const m = (t: Town) => Math.trunc((want(t) * t.income) / 100);
  assert.ok(want(t1) > 0 && want(t2) > 0, 'both towns want a slider');
  assert.ok(m(t1) < m(t2), 'the smaller town is the cheaper');
  const floor = trainingFloor(w.ai, race), p = w.economy.players[race]!;
  p.money = floor + MOT_ROUNDS * m(t1) - 1;
  assert.equal(motivationPlan(w.ai, race).size, 0, 'one round of the cheapest town short');
  p.money = floor + MOT_ROUNDS * m(t1);
  assert.deepEqual([...motivationPlan(w.ai, race)], [[t1.id, want(t1)]], 'the cheapest town only');
  p.money = floor + MOT_ROUNDS * (m(t1) + m(t2));
  assert.deepEqual(new Map(motivationPlan(w.ai, race)), new Map([[t1.id, want(t1)], [t2.id, want(t2)]]), 'both');
  p.money = floor - 1;
  assert.equal(motivationPlan(w.ai, race).size, 0, 'below the floor: none');
});

test('the economy job sets the slider and lowers research by it; without the switch the slider stays 0', { skip }, () => {
  // with the food switch (no +2 food gift, which would fill the empty store at once)
  for (const rules of [H.Happiness | H.Food, 0]) {
    const w = freePlay(rules);
    steps(w, 400);
    const t = townOf(w, 2), p = w.economy.players[2]!, hall = w.get(t.hall)!;
    hall.occupancy = 0;
    t.homeless = [];
    t.stock[FOOD] = 0; t.stock[0] = 0;   // no food and no crops to convert (the crop ring runs first)
    p.money = 100_000;
    economy0(w, t);
    if (!rules) { assert.equal(t.motivationPct, 0, 'the original\'s sliders: motivation 0'); continue; }
    const crim = w.economy.count(t, U.Criminal, false);
    const pct = motivationWanted(w.ai, t, crim, 1);
    assert.ok(pct > 0, 'a town without food wants a slider');
    assert.equal(t.motivationPct, pct);
    // the settlement stores M and pays it, and the next happiness update reaches 80
    const before = p.money;
    let paid = false;
    for (let i = 0; i < 400 && !paid; i++) { w.step(); paid = t.motivationSpent > 0; }
    assert.ok(paid, 'settled with the slider');
    assert.ok(p.money < before + t.income, 'M paid out of the money');
    t.stock[FOOD] = 0;
    w.economy.updateHappiness(t);
    const hb = happinessFormula(w.economy.count(t, U.Criminal, false), t.population, 0, w.economy.openNeedsCounted(t), 0, t.income).h;
    if (80 - hb <= MOT_CAP) assert.ok(t.happiness >= 80, `the bonus lifts ${hb} to ${t.happiness}`);
  }
});
