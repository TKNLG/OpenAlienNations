// Nature placed by a map (docs/game/units-and-jobs.md 7.5.3): everything starts full, except crops,
// which grow 599 ticks from the map load like planted ones, with no pickup request; the porter the
// map orders onto a crop finds it growing and stops. The data tests need AN_DATA (Amazons mission
// 1, "Ein neues Land": map crops and a porter ordered onto cocoa).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { Kind, SUB, type Entity, type World } from '../src/engine/world.ts';
import { cropRipeAt, CROP_GROWTH_TICKS } from '../src/client/looks.ts';
import { loadMission } from './helpers/mission.ts';

const DATA = process.env.AN_DATA ?? '';
const skip = !(DATA && existsSync(`${DATA}/Amazons.mdb`)) && 'AN_DATA not set';

const cls = (w: World, e: Entity) => w.rules.get(e.oid)?.cls ?? -1;
const cell = (e: Entity) => [Math.floor(e.x / SUB), Math.floor(e.y / SUB)];

test('map nature: bushes, trees, stones and animals start full; crops start growing (amount 0, growth job, no request)', { skip }, () => {
  const { world: w } = loadMission('Amazons.mdb', 0, DATA, false);
  const nature = w.entities.filter(e => e.kind === Kind.Nature);
  const crops = nature.filter(e => cls(w, e) >= 10 && cls(w, e) <= 12);
  assert.ok(crops.length >= 5, 'the map places crops');
  for (const c of crops) {
    assert.equal(c.amount, 0, 'a map crop is not ripe at the start');
    assert.equal(c.full, 1);
    assert.ok(c.growJob && w.sched.get(c.growJob), 'it has its growth job');
    assert.equal(c.actionTick, 1, 'made at the load: its growth counts from the first tick');
    assert.equal(cropRipeAt(c, -Infinity), null, 'the client shows the growth sprite');
  }
  for (const e of nature.filter(e => cls(w, e) === 9 || cls(w, e) === 8 || cls(w, e) === 13)) {
    assert.equal(e.amount, e.full, 'full from the start');
    assert.ok(e.full > 0);
    assert.equal(e.growJob, 0, 'no growth or regrowth job');
    assert.equal(e.standing, cls(w, e) === 8, 'only trees stand');
  }
  // no pickup request for any crop (the towns' list 3, units-and-jobs.md 5.3)
  assert.ok(w.economy.towns.length > 0);
  for (const t of w.economy.towns) assert.equal(t.lists[3].filter(id => crops.some(c => c.id === id)).length, 0);
});

test('map crops ripen on the 600th tick after the load (a 599-tick job made at the load), the tick the client derives', { skip }, () => {
  const { world: w } = loadMission('Amazons.mdb', 0, DATA, false);
  const crops = w.entities.filter(e => e.kind === Kind.Nature && cls(w, e) >= 10 && cls(w, e) <= 12);
  assert.equal(w.tick, 0);
  while (w.tick < CROP_GROWTH_TICKS) w.step();
  for (const c of crops) if (c.alive) assert.equal(c.amount, 0, 'still growing one tick before');
  w.step();
  assert.equal(w.tick, CROP_GROWTH_TICKS + 1);
  const alive = crops.filter(c => c.alive && w.get(c.id));
  assert.ok(alive.length > 0);
  for (const c of alive) {
    assert.equal(c.amount, 1, 'ripe');
    assert.equal(c.growJob, 0);
    assert.equal(cropRipeAt(c, -Infinity), w.tick, 'ripening animation starts now');
  }
});

test('the porter the map orders onto a crop finds it growing, stops, and does not come back when it ripens', { skip }, () => {
  const { world: w } = loadMission('Amazons.mdb', 0, DATA, false);
  // Amazon0.dvm: an Amazon porter on (80,133) is ordered onto the cocoa on (79,134) (dvm.md "Orders")
  const crop = w.entities.find(e => e.kind === Kind.Nature && cls(w, e) === 10 && cell(e)[0] === 79 && cell(e)[1] === 134)!;
  const porter = w.entities.find(e => e.kind === Kind.Unit && (e.oid & 0xffff) === 9 && cell(e)[0] === 80 && cell(e)[1] === 133)!;
  assert.ok(crop && porter, 'the ordered porter and his crop');
  assert.ok(porter.job, 'the map order gives him a job');
  for (let i = 0; i < 300 && porter.job; i++) w.step();
  assert.equal(porter.job, 0, 'the job ends: nothing to take, no other usable crop');
  assert.equal(crop.amount, 0, 'the crop is still growing');
  assert.equal(porter.carryAmount, 0);
  while (w.tick < CROP_GROWTH_TICKS + 400) w.step();
  assert.ok(crop.alive && w.get(crop.id), 'nobody picks the ripe map crop');
  assert.equal(crop.amount, 1);
});
