// Rubble left by a demolished building or site (docs/game/combat.md 10.3 phase 1 step 2): a
// completed building leaves its stone cost; a site leaves the stone delivered to it (used by the
// builders plus lying in its local stock), nothing when no stone has arrived, paused or not;
// stone on its way stays with its porter; wood is lost. The same in both editions (a fidelity
// fix). Needs AN_DATA.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { DATA, setupOf } from './helpers/mission.ts';
import { parseMdb, parseDvm } from '../src/formats/mission.ts';
import { parseOs } from '../src/formats/os.ts';
import { parseOdb } from '../src/formats/odb.ts';
import { generateTerrain, CLASS_TILESET } from '../src/world/terrain.ts';
import { Kind, SUB, World, type Entity } from '../src/engine/world.ts';
import { LJ, TR } from '../src/engine/logistics.ts';

const skip = !existsSync(`${DATA}/dv.odb`) && 'AN_DATA not set';
const SCHOOL = 55, RUBBLE = 38, WOOD = 1, STONE = 2;
type Edition = 'classic' | 'enhanced';

/** Pimmons mission 0 without computer players, with a Pimmon school site (wood 2, stone 4) 8+ cells from the hall */
function schoolSite(edition: Edition = 'classic') {
  const m = parseMdb(readFileSync(`${DATA}/Pimmons.mdb`)).find(x => x.order === 0)!;
  const pick = CLASS_TILESET.map(name => parseOs(readFileSync(`${DATA}/${name}.os`)).pick);
  const terrain = generateTerrain(m.seed, m.sizeBits, pick);
  const objects = parseDvm(readFileSync(`${DATA}/${m.mapFile.replace(/\\/g, '/')}`));
  const w = new World(terrain, objects, parseOdb(readFileSync(`${DATA}/dv.odb`)), { ...setupOf(m), ai: false, edition });
  const me = m.humanRace, t = w.economy.towns.find(x => x.race === me)!;
  const r = w.rules.get((me << 16) | SCHOOL)!;
  assert.equal(r.cost[WOOD], 2); assert.equal(r.cost[STONE], 4);
  let spot: [number, number] | null = null;
  for (let rad = 8; rad < 30 && !spot; rad++)
    for (let dy = -rad; dy <= rad && !spot; dy++)
      for (let dx = -rad; dx <= rad && !spot; dx++)
        if (Math.max(Math.abs(dx), Math.abs(dy)) === rad && w.logistics.canPlace(t, r, t.x + dx, t.y + dy)) spot = [t.x + dx, t.y + dy];
  assert.ok(spot, 'a place for the school');
  w.schedule({ type: 'build', player: me, town: t.id, building: SCHOOL, x: spot![0], y: spot![1] });
  w.step();
  const site = w.entities.find(e => (e.oid & 0xffff) === SCHOOL && e.owner === me)!;
  assert.ok(site && !site.complete);
  return { w, me, t, site, r };
}

const stoneLeft = (b: Entity) => b.order?.list.find(([g]) => g === STONE)?.[1] ?? 0;

/** demolish with the player's command and run until the collapse is over; the rubble on and next to the footprint */
function demolish(w: World, me: number, b: Entity): Entity[] {
  w.schedule({ type: 'building', player: me, id: b.id, action: 'demolish' });
  w.step();
  assert.equal(b.alive, false, 'demolished');
  for (let i = 0; i < 200 && w.get(b.id); i++) w.step();
  assert.equal(w.get(b.id), undefined, 'the collapse is over');
  const bx = Math.floor(b.x / SUB), by = Math.floor(b.y / SUB);
  return w.entities.filter(e => e.kind === Kind.Nature && (e.oid & 0xffff) === RUBBLE && Math.abs(Math.floor(e.x / SUB) - bx) <= 3 && Math.abs(Math.floor(e.y / SUB) - by) <= 3);
}
const total = (piles: Entity[]) => piles.reduce((s, e) => s + e.amount, 0);

for (const edition of ['classic', 'enhanced'] as const) {
  test(`${edition}: a paused site with nothing delivered leaves no rubble`, { skip }, () => {
    const { w, me, site } = schoolSite(edition);
    w.schedule({ type: 'building', player: me, id: site.id, action: 'pause' });
    w.step();
    assert.ok(site.paused);
    assert.equal(site.needed.length, 0, 'the pause clears the needed-goods list');
    for (let i = 0; i < 100; i++) w.step();
    assert.equal(site.local[STONE], 0);
    assert.equal(stoneLeft(site), 4, 'no stone used');
    assert.equal(total(demolish(w, me, site)), 0);
  });

  test(`${edition}: stone on its way to a site is not rubble; the porter keeps it`, { skip }, () => {
    const { w, me, t, site } = schoolSite(edition);
    const carrying = (): Entity | undefined => w.entities.find(u => {
      if (u.kind !== Kind.Unit || u.town !== t.id || u.carryGood !== STONE || u.carryAmount <= 0 || !u.job) return false;
      const j = w.sched.get(u.job);
      return !!j && !j.cancelled && j.kind === LJ.Transport && j.data[TR.Dest] === site.id;
    });
    let porter: Entity | undefined;
    for (let i = 0; i < 2000 && !porter; i++) {
      w.step();
      if (site.local[STONE] === 0 && stoneLeft(site) === 4) porter = carrying();
    }
    assert.ok(porter, 'a porter carries stone to the site before any stone has arrived');
    assert.equal(site.local[STONE], 0); assert.equal(stoneLeft(site), 4);
    assert.equal(total(demolish(w, me, site)), 0, 'no rubble');
    assert.equal(porter!.carryGood, STONE, 'the porter still has the stone (it goes back to a store with his next job)');
  });

  test(`${edition}: a site leaves the stone used plus the stone lying there; wood is lost`, { skip }, () => {
    const { w, me, site } = schoolSite(edition);
    // one stone used, one lying at the site, both wood lying at the site
    site.order!.list = [[WOOD, 2], [STONE, 3]];
    site.order!.R = 5;
    site.local[WOOD] = 2; site.local[STONE] = 1;
    const piles = demolish(w, me, site);
    assert.equal(total(piles), 2);
    assert.equal(piles.length, 1, 'one pile of 2 (combat.md 10.3 phase 2)');
  });
}

test('a site in normal play: rubble = stone cost - stone still to consume + stone lying there', { skip }, () => {
  const { w, me, site } = schoolSite();
  for (let i = 0; i < 3000 && !(site.local[STONE] > 0 && stoneLeft(site) < 4); i++) w.step();
  assert.ok(site.local[STONE] > 0 && stoneLeft(site) < 4 && !site.complete, 'some stone used and some lying at the site');
  const delivered = 4 - stoneLeft(site) + site.local[STONE];
  assert.equal(total(demolish(w, me, site)), delivered);
});

test('a completed building leaves its full stone cost', { skip }, () => {
  const { w, me, site, r } = schoolSite();
  w.logistics.complete(site);
  assert.ok(site.complete);
  assert.equal(total(demolish(w, me, site)), r.cost[STONE]);
});
