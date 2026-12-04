// The Enhanced computer player under the human rules, step 2 round 1 (docs/game/enhanced-edition.md
// 2.13 "Step 2, round 1"): food (the crop ring, food gatherers, the food market setting, farms and
// their sites) and the need buildings (targets ahead of the threshold, the budget, the research
// order, priests for temples). Everything acts only with the happiness switch; without it the
// routines are never called (the hash identity of whole worlds is checked with the benchmark,
// enhanced-edition.md section 4). Needs AN_DATA.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { DATA, rulesOf } from './helpers/mission.ts';
import { World } from '../src/engine/world.ts';
import { HumanRule, type Town } from '../src/engine/economy.ts';
import { parseMdb } from '../src/formats/mission.ts';
import { parseOs } from '../src/formats/os.ts';
import { parseIdb } from '../src/formats/idb.ts';
import { CLASS_TILESET } from '../src/world/terrain.ts';
import { buildGeneratedWorld } from '../src/world/free-play.ts';
import { applyFreePlay, spDefaults } from '../src/client/frontend/freeplay.ts';
import { MF } from '../src/engine/trade.ts';
import { census } from '../src/engine/ai-town.ts';
import { Grp } from '../src/engine/ai-defs.ts';
import {
  humanNeeds, humanFood, humanNeedBuildings, foodGoal, cropRing, foodGangs, foodMarket, farmTarget, farmSite,
  needTargets, needLead, humanTargets, affordable, dueResearch, NEED_TYPES,
} from '../src/engine/ai-plus/needs.ts';
import { planOf, keepNeedIron, operatorsOfCompleted } from '../src/engine/ai-plus/planner.ts';
import { findSite, ruleOf } from '../src/engine/ai-plus/sites.ts';

const skip = !existsSync(`${DATA}/dv.odb`) && 'AN_DATA not set';
const RACE_DIRS = ['AMAZONS', 'PIMONS', 'SAJIKI'];
/** a free-play world with three computer players (as tools/ai-bench.ts --mode ai3) */
function freePlay(humanRules: number, ai = true, seed = 1, edition: 'classic' | 'enhanced' = 'enhanced'): World {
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
    goals: m.goals, weapons: rules.weapons, orders: [], lists: g.result.lists, edition, humanRules, ai,
  });
}
const townOf = (w: World, race: number) => w.economy.towns.find(t => t.alive && t.race === race)!;
const steps = (w: World, n: number) => { for (let i = 0; i < n; i++) w.step(); };
const H = HumanRule;

test('needs: the gate is the happiness switch (food alone, imports or Classic: off)', { skip }, () => {
  for (const [rules, edition, on] of [[H.Happiness, 'enhanced', true], [H.Happiness | H.Food, 'enhanced', true], [0, 'enhanced', false],
    [H.Food | H.Imports, 'enhanced', false], [15, 'classic', false]] as const) {
    const w = freePlay(rules, false, 1, edition);
    assert.equal(humanNeeds(w.ai), on, `${edition} ${rules}`);
    assert.equal(humanFood(w.ai), on);
    assert.equal(humanNeedBuildings(w.ai), on);
  }
});

test('needs: the food goal is two rounds of consumption plus 2, at most the capacity less 6', {}, () => {
  const t = { population: 50, capacity: 75, stock: [0, 0, 0, 0, 0, 0, 0, 0, 0], foodRate: 0 } as unknown as Town;
  assert.deepEqual(foodGoal(t), { round: 10, goal: 22, short: true, low: true });
  t.stock[4] = 12; t.foodRate = 11;
  assert.deepEqual(foodGoal(t), { round: 10, goal: 22, short: false, low: false }, 'the last rounds brought more than 110 % of what it eats');
  t.capacity = 25;
  assert.equal(foodGoal(t).goal, 19, 'capacity 25: at most 19');
  t.population = 4;
  assert.equal(foodGoal(t).round, 1);
  assert.equal(foodGoal(t).goal, 4);
});

test('needs: the crop ring converts while food is short, keeps crops for an active luxury works at the goal, converts now below one round', { skip }, () => {
  const w = freePlay(H.Happiness, false);
  const plus = w.ai.plus, t = townOf(w, 0);
  t.population = 50; t.capacity = 75;
  // short: ring 100
  t.stock[0] = 3; t.stock[4] = 15;
  cropRing(plus, t);
  assert.equal(t.cropPct, 100);
  assert.equal(t.stock[0], 3, 'not converted now: one round (10) is in stock');
  // below one round: the crops are converted now (4 food each in the Enhanced Edition)
  t.stock[4] = 5;
  cropRing(plus, t);
  assert.deepEqual([t.stock[0], t.stock[4], t.cropPct], [0, 17, 100]);
  // at the goal, no luxury works: ring 0 unless crops pile up beyond 6
  t.stock[4] = 30; t.stock[0] = 5;
  cropRing(plus, t);
  assert.equal(t.cropPct, 0);
  t.stock[0] = 7;
  cropRing(plus, t);
  assert.equal(t.cropPct, 100);
  // a crop stock at the capacity is converted now while food has room
  t.stock[0] = 72; t.stock[4] = 30;
  cropRing(plus, t);
  assert.ok(t.stock[0] < 72 && t.stock[4] > 30);
});

test('needs: food gatherers grow while food is short, up to the animals within reach and population / 8; bush porters alongside', {}, () => {
  const t = { population: 80, capacity: 100, stock: [0, 0, 0, 0, 5, 0, 0, 0, 0], foodRate: 4 } as unknown as Town;
  // lack: 80 x 0.2 x 1.2 - 4 = 15.2 food a round -> 3 + ceil(15.2 / 1.5) = 14, capped by 80 / 8 = 10
  assert.deepEqual(foodGangs(t, 3, 3, 0, { animals: 50, bushes: 9 }), { hunters: 10, bush: 2 });
  assert.deepEqual(foodGangs(t, 3, 3, 0, { animals: 4, bushes: 0 }), { hunters: 4, bush: 0 }, 'at most the animals within reach');
  assert.deepEqual(foodGangs(t, 3, 3, 0, { animals: 0, bushes: 0 }), { hunters: 3, bush: 0 }, 'never below the original three');
  // not short: the gang keeps its size; a full store: the original's sizes
  t.stock[4] = 40; t.foodRate = 30;
  assert.deepEqual(foodGangs(t, 3, 7, 2, { animals: 50, bushes: 9 }), { hunters: 7, bush: 2 });
  t.stock[4] = 95;
  assert.deepEqual(foodGangs(t, 3, 7, 2, { animals: 50, bushes: 9 }), { hunters: 3, bush: 0 });
});

test('needs: no food sold below the food goal + 5, bought up to the goal + 10 while below it', { skip }, () => {
  const w = freePlay(H.Happiness, false);
  const t = townOf(w, 0), trade = w.trade;
  trade.hasActiveMarket = () => true;
  t.population = 50; t.capacity = 100;
  const row = () => [trade.get(t.id, 4, MF.Buy), trade.get(t.id, 4, MF.Sell), trade.get(t.id, 4, MF.MaxStock), trade.get(t.id, 4, MF.MinStock)];
  t.stock[4] = 10; foodMarket(w.ai, t);
  assert.deepEqual(row().slice(0, 3), [1, 0, 32]);
  t.stock[4] = 25; trade.set(t.id, 4, MF.Sell, 1); foodMarket(w.ai, t);
  assert.deepEqual(row().slice(0, 2), [0, 0]);
  t.stock[4] = 40; trade.set(t.id, 4, MF.Sell, 1); trade.set(t.id, 4, MF.MinStock, 10); foodMarket(w.ai, t);
  assert.deepEqual([row()[0], row()[1], row()[3]], [0, 1, 27], 'the original sells; the minimum stock rises to the goal + 5');
});

test('needs: a need building is wanted needLead people ahead of its threshold, one at a time, within the budget', { skip }, () => {
  const w = freePlay(H.Happiness, false);
  const t = townOf(w, 0), ai = w.ai;
  assert.deepEqual([15, 25, 31, 35, 45, 72].map(needLead), [3, 4, 5, 5, 7, 12]);
  // the budget open: money, and (round 5: never an upkeep beyond the income) an income to pay it from
  w.economy.players[0]!.money = 100000;
  t.income = 1000; t.overheads = 0;
  const c = census(ai, t);
  const run = (pop: number) => { t.population = pop; const tg = new Array<number>(w.typeWidth).fill(0); const r = needTargets(ai, t, c, tg, 0); return { tg, prio: r.prio }; };
  assert.equal(run(11).tg[58], 0, '11 people: no tavern yet');
  let r = run(12);
  assert.deepEqual([r.tg[58], r.prio.get(58)], [1, 12], '12 people: the tavern, ahead of its threshold');
  r = run(15);
  assert.deepEqual([r.tg[58], r.prio.get(58)], [1, 8], 'its need open: the higher priority');
  r = run(40);
  assert.deepEqual(NEED_TYPES.map(ty => r.tg[ty]), [1, 1, 1, 1, 1], 'tavern, news, police, temple and culture at 40 people');
  // one at a time: a placed tavern that is not staffed yet stops the next one
  c.all[58] = 1; c.active[58] = 0;
  assert.equal(run(40).tg[58], 0);
  // the budget: a poor nation whose upkeep eats its income builds none
  w.economy.players[0]!.money = 0;
  t.income = 300; t.overheads = 250; c.all[58] = 0;
  assert.equal(affordable(ai, t, 20, 0), false);
  assert.deepEqual(NEED_TYPES.map(ty => run(40).tg[ty]), [0, 0, 0, 0, 0]);
  t.overheads = 100;
  assert.equal(affordable(ai, t, 20, 0), true);
});

test('needs: inventions due first: the farm from 4 people, a need building 8 people ahead of its threshold', { skip }, () => {
  const w = freePlay(H.Happiness, false);
  const t = townOf(w, 0), ai = w.ai;
  const inv = (ty: number) => ruleOf(ai, t, ty)?.invention ?? -1;
  for (const o of w.economy.towns) if (o && o.race === 0) o.population = 3;
  assert.deepEqual(dueResearch(ai, t, inv), []);
  t.population = 7;
  assert.deepEqual(dueResearch(ai, t, inv), [inv(45), inv(58)]);
  t.population = 27;
  // round 2: the luxury works' invention by the own luxury threshold (30)
  assert.deepEqual(dueResearch(ai, t, inv), [inv(45), inv(58), inv(51), inv(44), inv(54), inv(59)]);
});

test('needs: a farm site gives its farmer more land to plant on than the nearest site', { skip }, () => {
  const w = freePlay(H.Happiness);
  steps(w, 20000);
  const t = townOf(w, 1), ai = w.ai, lg = w.logistics;
  const r = ruleOf(ai, t, 45)!;
  const land = ([x, y]: [number, number]) => {
    let s = 0;
    for (let dy = -5; dy <= 3; dy++) for (let dx = -5; dx <= 3; dx++) if (!(dx >= -r.sizeX && dx <= 1 && dy >= -r.sizeY && dy <= 1) && lg.plantSiteFree(x + dx, y + dy)) s++;
    return s;
  };
  const a = farmSite(ai, t), b = findSite(ai, t, 45, null);
  assert.ok(a && b);
  assert.ok(land(a!) >= land(b!), `${land(a!)} >= ${land(b!)}`);
  assert.ok(lg.canPlace(t, r, a![0], a![1]));
});

test('needs: farms for food while short, at most three on the way, one per 8 people; luxury works by the original count below the own luxury', { skip }, () => {
  const w = freePlay(H.Happiness, false);
  const t = townOf(w, 0), ai = w.ai;
  // the budget open: money, and (round 5: never an upkeep beyond the income) an income to pay it from
  w.economy.players[0]!.money = 100000;
  t.income = 1000; t.overheads = 0;
  const c = census(ai, t);
  assert.equal(c.all[45], 0, 'the start town has no farm');
  t.population = 50; t.capacity = 75; t.stock[4] = 0; t.stock[0] = 0; t.foodRate = 0;
  assert.equal(farmTarget(ai, t, c, 0), 1, 'short: one more than it has');
  assert.equal(farmTarget(ai, t, c, 2), 2, 'never fewer than the original target');
  c.all[45] = 2; c.active[45] = 2;
  assert.equal(farmTarget(ai, t, c, 0), 3);
  c.all[45] = 4; c.active[45] = 1;
  assert.equal(farmTarget(ai, t, c, 0), 0, 'three on the way (placed, not staffed): no further one');
  c.all[45] = 4; c.active[45] = 2;
  assert.equal(farmTarget(ai, t, c, 0), 5, 'two on the way: one more');
  c.all[45] = 7; c.active[45] = 7;
  assert.equal(farmTarget(ai, t, c, 0), 0, '50 people: at most 7 farms');
  c.all[45] = 2; c.active[45] = 2; t.stock[0] = 4;
  assert.equal(farmTarget(ai, t, c, 0), 0, 'crops in stock: the ring converts them first');
  t.stock[0] = 0; t.stock[4] = 30; t.foodRate = 20;
  assert.equal(farmTarget(ai, t, c, 0), 0, 'not short');
  // the planner's wants: the luxury works held at the original's farm target while the own luxury
  // is not wanted yet; from then on by consumption (round 2, `luxTarget`): one works at 50 people
  c.completed = 30; c.porters = 20;
  const tg = new Array<number>(w.typeWidth).fill(0);
  tg[45] = 2; tg[44] = 3;
  t.population = 20;
  humanTargets(ai, t, c, tg);
  assert.equal(tg[44], 2);
  t.population = 50; tg[45] = 2; tg[44] = 3;
  humanTargets(ai, t, c, tg);
  assert.equal(tg[44], 1);
});

test('needs: a priest of the field army goes back to a temple without its operator (switch on only)', { skip }, () => {
  for (const rules of [H.Happiness, 0]) {
    const w = freePlay(rules);
    steps(w, 6000);
    const t = townOf(w, 1);
    // a completed house of the town becomes a temple without its operator, a porter a priest of the field army
    const house = w.entities.find(e => e.kind === 1 && e.alive && e.complete && e.town === t.id && (e.oid & 0xffff) === 37)!;
    const porter = w.entities.find(e => e.kind === 0 && e.alive && e.town === t.id && (e.oid & 0xffff) === 9 && e.inside < 0)!;
    assert.ok(house && porter, 'a house and a porter outside');
    w.logistics.cancelJob(porter);
    house.oid = ((t.race << 16) | 59) >>> 0; house.operatorId = -1;
    porter.oid = ((t.race << 16) | 22) >>> 0; porter.group = Grp.Army; porter.carryAmount = 0;
    steps(w, 200);
    assert.equal(porter.group === Grp.Army, rules === 0, `rules ${rules}: group ${porter.group}`);
  }
});

test('needs: operators are trained only for completed buildings (a site does not count)', { skip }, () => {
  const w = freePlay(H.Happiness, false);
  const t = townOf(w, 0), ai = w.ai, lg = w.logistics;
  const r = ruleOf(ai, t, 58)!;
  const pl = w.economy.players[0]!;
  pl.progress[r.invention] = pl.costs[r.invention];
  let site: [number, number] | null = null;
  for (let k = 0; k < 40 && !site; k++) site = findSite(ai, t, 58, null);
  assert.ok(site);
  t.stock[1] = 25; t.stock[2] = 25;
  assert.ok(lg.placeBuilding(t, 58, site![0], site![1]), 'a tavern site');
  assert.equal(census(ai, t).opBld[r.operator], 1, 'the census counts the site');
  assert.equal(operatorsOfCompleted(ai, t)[r.operator], 0);
});

test('needs: the iron of a wanted temple is reserved and counted in the demand', { skip }, () => {
  const w = freePlay(H.Happiness, false);
  const t = townOf(w, 0), ai = w.ai;
  const p = planOf(ai.plus, t.id);
  p.reserve = [0, 6, 6, 0, 0, 0, 0, 0, 0]; p.need = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  keepNeedIron(ai, t, p, [59, 58], new Map([[59, 8], [58, 8]]));
  assert.deepEqual([p.reserve[3], p.need[3]], [1, 1]);
  p.reserve[3] = 0; p.need[3] = 0;
  keepNeedIron(ai, t, p, [58], new Map([[59, 8], [58, 8]]));
  assert.deepEqual([p.reserve[3], p.need[3]], [0, 0], 'only a wanted temple');
});
