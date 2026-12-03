// The computer planner's most urgent need and the police row (docs/game/ai-diplomacy-trade.md 1.4,
// docs/game/economy.md 5.3): the urgent need is the first entry of the town's need list (lowest
// current threshold) if its threshold is below the population, never a luxury, whatever the open
// set holds; the police row is written after the urgent-need block, so an urgent police station
// keeps the target 1; together with the x 2.2 per staffed building a computer town stops at
// 2 taverns, 2 news stands, 1 police station, 1 temple and 1 cultural building.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { DATA, rulesOf } from './helpers/mission.ts';
import { World } from '../src/engine/world.ts';
import type { Town, EcoEntity } from '../src/engine/economy.ts';
import { parseMdb } from '../src/formats/mission.ts';
import { parseOs } from '../src/formats/os.ts';
import { parseIdb } from '../src/formats/idb.ts';
import { CLASS_TILESET } from '../src/world/terrain.ts';
import { buildGeneratedWorld } from '../src/world/free-play.ts';
import { applyFreePlay, spDefaults } from '../src/client/frontend/freeplay.ts';
import { urgentNeed, classicTargets, census, newTownState, type Census } from '../src/engine/ai-town.ts';

const skip = !existsSync(`${DATA}/dv.odb`) && 'AN_DATA not set';
const TAVERN = 58, NEWS = 51, POLICE = 54, TEMPLE = 59, CULTURE = 57;
const NEED_TYPES = [TAVERN, NEWS, POLICE, TEMPLE, CULTURE];

/** a town with the given need list (type -> current threshold), sorted as the economy keeps it */
function town(population: number, needs: [number, number][], open: number[]): Town {
  const list = needs.map(([type, threshold]) => ({ type, base: threshold, threshold })).sort((a, b) => a.threshold - b.threshold);
  return { population, needs: list, open } as unknown as Town;
}
const BASE: [number, number][] = [[TAVERN, 15], [NEWS, 25], [POLICE, 31], [TEMPLE, 35], [CULTURE, 45]];

test('urgent need: the lowest-threshold entry of the need list below the population, not the lowest type id', {}, () => {
  // nothing active, population 26: tavern (15) and news (25) are open; the open set is kept in
  // ascending number order (news 51 first), the need list by threshold (tavern first)
  assert.equal(urgentNeed(town(26, BASE, [NEWS, TAVERN])), TAVERN);
  // strictly below: at population 15 the tavern need is open but not urgent
  assert.equal(urgentNeed(town(15, BASE, [TAVERN])), -1);
  assert.equal(urgentNeed(town(16, BASE, [TAVERN])), TAVERN);
  // only the first entry counts: one active tavern and police station (news 25, tavern 33, temple
  // 35, culture 45, police 68) at population 40: news, although the tavern is below 40 as well
  assert.equal(urgentNeed(town(40, [[TAVERN, 33], [NEWS, 25], [POLICE, 68], [TEMPLE, 35], [CULTURE, 45]], [NEWS, TAVERN, TEMPLE])), NEWS);
  // the open set is not read: just after an activation the type is out of the set, its new
  // threshold still below the population, and it is urgent all the same
  assert.equal(urgentNeed(town(40, [[TAVERN, 33], [NEWS, 55], [POLICE, 68], [TEMPLE, 77], [CULTURE, 99]], [])), TAVERN);
  // never a luxury: every building need above the population, the own luxury (30) open
  assert.equal(urgentNeed(town(32, [[TAVERN, 33], [NEWS, 55], [POLICE, 68], [TEMPLE, 77], [CULTURE, 99]], [1006])), -1);
  assert.equal(urgentNeed(town(32, [], [1006])), -1, 'an empty need list: none');
});

const RACE_DIRS = ['AMAZONS', 'PIMONS', 'SAJIKI'];
/** a Classic free-play world with three computer players (as tools/ai-bench.ts --mode ai3) */
function freePlay(seed = 1): World {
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
    goals: m.goals, weapons: rules.weapons, orders: [], lists: g.result.lists, edition: 'classic', ai: true,
  });
}

/**
 * The planner's inputs for the normal target table (1.4): more than four completed buildings, no
 * porter shortage, no construction site; rand() replaced by a counter that always returns 0, so
 * every urgent-need draw hits (chance 1/30 otherwise)
 */
function setup(): { w: World; t: Town; c: Census; draws: () => number; targets: () => number[] } {
  const w = freePlay();
  const t = w.economy.towns.find(x => x.alive && x.race === 0)!;
  const c = census(w.ai, t);
  c.completed = 20; c.sites = 0; c.porters = 1000;
  let n = 0;
  w.rand.next = () => { n++; return 0; };
  const s = newTownState(t.id, w.typeWidth);
  return { w, t, c, draws: () => n, targets: () => classicTargets(w.ai, t, s, c)! };
}
/** give the town one more staffed building of that type: the census and the economy's activation (x 2.2, re-sorted) */
function staff(w: World, t: Town, c: Census, type: number): void {
  c.all[type]++; c.done[type]++; c.active[type]++;
  const b: EcoEntity = { id: -1, kind: 1, oid: ((t.race << 16) | type) >>> 0, owner: t.race, x: t.x, y: t.y, town: t.id, home: -1, inside: -1, hp: 100, occupancy: 0, complete: true, active: false, houseJob: 0 };
  w.economy.activate(b);
}
const order = (t: Town) => t.needs.map(n => `${n.type}:${n.threshold}`).join(' ');

test('classic targets: the urgent need comes from the need list; the police row overrides an urgent police station', { skip }, () => {
  const { w, t, c, draws, targets } = setup();
  assert.equal(order(t), '58:15 51:25 54:31 59:35 57:45', 'nothing active: the base thresholds');
  // population 26, nothing active: one more tavern, not a news stand
  t.population = 26;
  let tg = targets();
  assert.equal(draws(), 1, 'one draw for the urgent need');
  assert.equal(tg[TAVERN], 1);
  assert.equal(tg[NEWS], 0);
  // an urgent tavern with an unstaffed one: the draw is spent before the all-active test
  c.all[TAVERN] = 1; c.done[TAVERN] = 1;
  tg = targets();
  assert.equal(draws(), 2);
  assert.equal(tg[TAVERN], 0, 'an unstaffed tavern blocks the next');
  assert.equal(tg[NEWS], 0, 'and nothing behind it is planned');
  c.all[TAVERN] = 0; c.done[TAVERN] = 0;
  // the police station first (31) with one active station: the police row writes 1 after it
  staff(w, t, c, POLICE);   // police 68
  for (const ty of [TAVERN, TAVERN, NEWS, NEWS, TEMPLE, CULTURE]) staff(w, t, c, ty);
  assert.equal(order(t), '54:68 58:72 59:77 57:99 51:121');
  t.population = 80;
  tg = targets();
  assert.equal(draws(), 3, 'the urgent police station draws');
  assert.equal(tg[POLICE], 1, 'but the police row keeps the target at 1');
  assert.equal(tg[TAVERN], 0, 'only the first entry is looked at');
  assert.equal(tg[TEMPLE], 0);
  // below 18 people no police station: the urgent tavern of a small town asks for none
  t.population = 17;
  for (const n of t.needs) n.threshold = n.base;
  t.needs.sort((a, b) => a.threshold - b.threshold);
  c.all.fill(0); c.done.fill(0); c.active.fill(0);
  tg = targets();
  assert.equal(tg[POLICE], 0);
  assert.equal(tg[TAVERN], 1);
  // no urgent need (every threshold at or above the population, a luxury open): no draw at all
  t.population = 15;
  t.open = [TAVERN, 1007];
  const d = draws();
  targets();
  assert.equal(draws(), d, 'no draw');
});

test('classic targets: a computer town stops at 2 taverns, 2 news stands, 1 police station, 1 temple, 1 cultural building', { skip }, () => {
  const { w, t, c, targets } = setup();
  const firstAt: Record<number, number[]> = {};
  for (let pop = 1; pop <= 400; pop++) {
    t.population = pop;
    w.economy.evaluateNeeds(t);   // the open set as a birth leaves it (not read by the planner)
    // build and staff every need building the targets ask for (one per type and evaluation, as the
    // queue does), until nothing more is asked at this population
    for (let more = true; more;) {
      more = false;
      const tg = targets();
      for (const ty of NEED_TYPES) {
        if (tg[ty] > c.all[ty]) { staff(w, t, c, ty); (firstAt[ty] ??= []).push(pop); more = true; }
      }
    }
  }
  assert.deepEqual(NEED_TYPES.map(ty => c.all[ty]), [2, 2, 1, 1, 1], 'tavern, news, police, temple, culture');
  // the best case of 1.4: a tavern from 16, the police station from its row at 18, news from 26,
  // the second tavern from 34, the temple from 36, culture from 46, the second news stand from 56
  assert.deepEqual(firstAt, { [TAVERN]: [16, 34], [POLICE]: [18], [NEWS]: [26, 56], [TEMPLE]: [36], [CULTURE]: [46] });
  assert.equal(order(t), '54:68 58:72 59:77 57:99 51:121', 'from 69 people the police station is urgent for good');
});
