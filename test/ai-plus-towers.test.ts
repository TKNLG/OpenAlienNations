// Enhanced computer player: watchtower sites (docs/game/enhanced-edition.md 2.6 "Watchtowers").
// Towers stand at the territory border, at least the tower's sight radius from each other and
// half of it from the town hall and the outposts; a tower that does not fit is not wanted (the
// planner's check draws no random number and counts no failed search). Classic keeps the
// original's diagonal anchors (ai-audit.test.ts, ADT 1.5). Needs AN_DATA.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { DATA, setupOf } from './helpers/mission.ts';
import { parseMdb, parseDvm } from '../src/formats/mission.ts';
import { parseOs } from '../src/formats/os.ts';
import { parseOdb } from '../src/formats/odb.ts';
import { generateTerrain, CLASS_TILESET } from '../src/world/terrain.ts';
import { World, SUB, type Entity } from '../src/engine/world.ts';
import type { Town } from '../src/engine/economy.ts';
import { planOf } from '../src/engine/ai-plus/planner.ts';
import { findSite, ruleOf, towerSite } from '../src/engine/ai-plus/sites.ts';

const skip = !existsSync(`${DATA}/dv.odb`) && 'AN_DATA not set';
const WOOD = 1, STONE = 2, TOWN_HALL = 40, SMALL_OUTPOST = 52, LARGE_OUTPOST = 53, WATCHTOWER = 60;
const AMAZONS = 0, PIMMONS = 1;
const cell = (e: Entity): [number, number] => [Math.floor(e.x / SUB), Math.floor(e.y / SUB)];

/** Pimmons mission 4, Enhanced, with its computer players */
function mission4(): World {
  const m = parseMdb(readFileSync(`${DATA}/Pimmons.mdb`)).find(x => x.order === 4)!;
  const pick = CLASS_TILESET.map(name => parseOs(readFileSync(`${DATA}/${name}.os`)).pick);
  const terrain = generateTerrain(m.seed, m.sizeBits, pick);
  const objects = parseDvm(readFileSync(`${DATA}/${m.mapFile.replace(/\\/g, '/')}`));
  return new World(terrain, objects, parseOdb(readFileSync(`${DATA}/dv.odb`)), { ...setupOf(m), edition: 'enhanced' });
}
const townOf = (w: World, race: number): Town => w.economy.towns.find(t => t.race === race && t.alive)!;
const research = (w: World, t: Town, type: number) => {
  const r = ruleOf(w.ai, t, type)!, p = w.economy.players[t.race]!;
  if (r.invention >= 0) p.progress[r.invention] = p.costs[r.invention];
};
/** cells from (x, y) to the nearest cell the town does not own (square rings) */
function edgeDistance(w: World, t: Town, x: number, y: number): number {
  const m = w.size - 1;
  for (let k = 0; k < 64; k++) for (let dy = -k; dy <= k; dy++) for (let dx = -k; dx <= k; dx++) {
    if (Math.max(Math.abs(dx), Math.abs(dy)) === k && w.territory.ownerAt((x + dx) & m, (y + dy) & m) !== t.id) return k;
  }
  return 64;
}
const ofType = (w: World, race: number, types: number[]) =>
  w.entities.filter(e => e.kind === 1 && e.alive && (e.oid >>> 16) === race && types.includes(e.oid & 0xffff));

test('watchtowers: at the border, spread out by the sight radius, never next to the town hall; the check finds a site exactly when a placement does and draws nothing', { skip }, () => {
  const w = mission4();
  for (let i = 0; i < 200; i++) w.step();
  const t = townOf(w, AMAZONS);
  research(w, t, WATCHTOWER);
  const R = ruleOf(w.ai, t, WATCHTOWER)!.radius;
  assert.equal(R, 30, 'the tower record sees 30 cells');
  // an outpost of another nation next to the site the first placement would take (the random
  // stream put back): the tower keeps out of its reach
  const st0 = w.rand.state;
  const first = findSite(w.ai, t, WATCHTOWER, null)!;
  w.rand.state = st0;
  assert.ok(first, 'a young town has a tower site');
  const foe = w.logistics.placeSite(townOf(w, PIMMONS), SMALL_OUTPOST, (first[0] + 3) & (w.size - 1), (first[1] + 3) & (w.size - 1))!;
  const foeReach = ruleOf(w.ai, townOf(w, PIMMONS), SMALL_OUTPOST)!.radius + 2;
  const placed: [number, number][] = [];
  for (let n = 0; n < 20; n++) {
    const state = w.rand.state, hash = w.hash();
    const check = towerSite(w.ai, t, null);
    assert.equal(w.rand.state, state, 'the check draws no random number');
    assert.equal(w.hash(), hash, 'the check changes nothing');
    const site = findSite(w.ai, t, WATCHTOWER, null);
    assert.equal(!!site, !!check, `check and placement agree (tower ${n + 1})`);
    if (!site) break;
    const [x, y] = site;
    assert.ok(edgeDistance(w, t, x, y) <= 10, `tower ${n + 1} at the border (${edgeDistance(w, t, x, y)} cells inside)`);
    for (const h of ofType(w, t.race, [TOWN_HALL, SMALL_OUTPOST, LARGE_OUTPOST])) {
      const [hx, hy] = cell(h);
      assert.ok(w.logistics.dist(x, y, hx, hy) >= R / 2, `tower ${n + 1} at least ${R / 2} from the hall and the outposts`);
    }
    for (const [px, py] of placed) assert.ok(w.logistics.dist(x, y, px, py) >= R, `tower ${n + 1} at least ${R} from tower (${px}, ${py})`);
    assert.ok(w.logistics.dist(x, y, ...cell(foe)) >= foeReach, `tower ${n + 1} out of the foreign outpost's reach`);
    const b = w.logistics.placeBuilding(t, WATCHTOWER, x, y)!;
    assert.ok(b, 'placed');
    w.logistics.complete(b);
    for (let l = 0; l < t.lists.length; l++) t.lists[l] = t.lists[l].filter(id => id !== b.id);
    placed.push(cell(b));
  }
  // a lone town hall's territory (about 21 cells across from the hall) holds a few spaced towers, not a ring of them
  assert.ok(placed.length >= 2 && placed.length <= 6, `${placed.length} towers fit`);
});

test('watchtowers: a tower without a site is not wanted, its request is dropped and no failed search is counted', { skip }, () => {
  const w = mission4();
  for (let i = 0; i < 200; i++) w.step();
  const t = townOf(w, AMAZONS);
  research(w, t, WATCHTOWER);
  const s = w.ai.town(t.id)!, p = planOf(w.ai.plus, t.id);
  const job = w.sched.get(s.planner)!;
  for (const g of [WOOD, STONE]) t.stock[g] = 25;
  // with a site: one more tower (the extra want) is queued or placed
  s.C[WATCHTOWER] = 1;
  s.build = [];
  job.data[0] = 0;
  w.ai.runJob(job);
  const towers = () => ofType(w, t.race, [WATCHTOWER]).filter(e => e.town === t.id);
  assert.ok(s.build.some(r => r[0] === WATCHTOWER) || towers().length === 1, 'a tower is wanted while a site exists');
  // fill every tower site, then want one more
  for (const e of towers()) w.logistics.complete(e);
  for (let site = findSite(w.ai, t, WATCHTOWER, null); site; site = findSite(w.ai, t, WATCHTOWER, null)) {
    const b = w.logistics.placeBuilding(t, WATCHTOWER, site[0], site[1])!;
    w.logistics.complete(b);
  }
  for (let l = 0; l < t.lists.length; l++) t.lists[l] = t.lists[l].filter(id => !towers().some(b => b.id === id));
  assert.equal(towerSite(w.ai, t, null), null, 'no site left');
  s.C[WATCHTOWER] = towers().length + 1;
  s.build = [[WATCHTOWER, 14, 0, t.x, t.y]];
  p.miss = 0; p.fails = 0;
  job.data[0] = 0;
  w.ai.runJob(job);
  assert.equal(s.build.some(r => r[0] === WATCHTOWER), false, 'the queued tower request is dropped');
  assert.equal(p.miss, 0, 'no miss: a tower that does not fit is not a failed search');
  assert.ok(!p.back.some((v, k) => k % 2 === 0 && v === WATCHTOWER), 'no back-off for the tower: it was not searched');
});
