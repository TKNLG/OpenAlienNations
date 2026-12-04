// A GOG base install with the add-on files of a Gold Edition install (formats/addon.ts
// withGoldBaseFlags, docs/formats/addon.md 12.1, 12.3): the add-on rules must equal the Gold
// rules, and add-on saves made before the fix get their towns' storage capacity back on restore.
// Needs AN_GOLD; AN_DATA, AN_DATA_EN and AN_DATA_FR give the GOG dv.odb of each language.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { loadRules, goldBaseFlags } from '../src/formats/addon.ts';
import { parseOdb } from '../src/formats/odb.ts';
import { World } from '../src/engine/world.ts';
import { parseDvmFile, dvmLayout } from '../src/formats/mission.ts';
import { addonTerrainFromStored } from '../src/world/addon-terrain.ts';
import { dataReader, rulesOf, loadAddonMission, loadMission, DATA, GOLD, HAS_GOLD } from './helpers/mission.ts';

const skipGold = !HAS_GOLD && 'AN_GOLD not set';
const GOG = [['German', DATA], ['English', process.env.AN_DATA_EN ?? ''], ['French', process.env.AN_DATA_FR ?? '']]
  .filter(([, dir]) => dir !== '' && existsSync(`${dir}/dv.odb`));
const WOOD = 1;

test('a GOG dv.odb with the Gold add-on files gives the Gold add-on rules (every field but the names)', { skip: skipGold || (GOG.length === 0 && 'no GOG data') }, () => {
  const gold = dataReader(GOLD), ref = rulesOf(GOLD, true).rules;
  const strip = (r: object) => JSON.stringify({ ...r, name: undefined });
  for (const [label, dir] of GOG) {
    const base = dataReader(dir);
    // the case the fix is for: the GOG town hall lacks the Gold storage flag
    const hall = parseOdb(base('dv.odb')!).get(40)!;
    assert.equal(hall.flags & goldBaseFlags(0, 40), 0, `${label}: the GOG town hall has no flag 0x10`);
    const rules = loadRules(f => (f.toLowerCase() === 'dv.odb' ? base(f) : gold(f)), true, { objects: false }).rules;
    assert.equal(rules.size, ref.size, `${label}: same records`);
    for (const [id, r] of ref) assert.equal(strip(rules.get(id)!), strip(r), `${label}: record ${r.group}/${r.type}`);
  }
});

test('add-on save with capacity 0 (made on a mixed install before the fix): restored with the stores\' capacity; deliveries count again', { skip: skipGold }, () => {
  const { world: w, mission: m, rules } = loadAddonMission('PimmonsAO.mdb', 1);
  const before = new Map(w.economy.towns.filter(t => t?.capacity > 0).map(t => [t.id, t.capacity]));
  assert.ok(before.size > 0, 'the mission has towns with an active store');
  // an unbroken save restores unchanged (the client rebuilds the terrain from the map file; in this
  // mission the computer's research cursor is 0 already, which every load resets it to)
  const fresh = () => addonTerrainFromStored(parseDvmFile(dataReader(GOLD)(m.mapFile)!, dvmLayout(m)).terrain!);
  assert.equal(World.restore(fresh(), w.snapshot(), rules.rules, rules.weapons).hash(), w.hash(), 'a Gold save is restored as it was');
  // the state the old build left on a mixed install: every town at capacity 0
  for (const t of w.economy.towns) if (t) t.capacity = 0;
  const r = World.restore(fresh(), w.snapshot(), rules.rules, rules.weapons);
  for (const [id, cap] of before) assert.equal(r.economy.town(id)!.capacity, cap, `town ${id}: capacity of its active stores`);
  const t = r.economy.towns.find(x => x?.race === m.humanRace && x.capacity > 0)!;
  const wood = t.stock[WOOD];
  r.economy.addGood(t, WOOD, 1);
  assert.ok(wood < t.capacity, 'room in the store');
  assert.equal(t.stock[WOOD], wood + 1, 'a delivery raises the stock again');
});

test('base games: capacity 0 in a save is left alone (the repair is for add-on worlds only)', { skip: !existsSync(`${DATA}/dv.odb`) && 'AN_DATA not set' }, () => {
  const { world: w } = loadMission('Pimmons.mdb', 0, DATA, false);
  const t = w.economy.towns.find(x => x && x.capacity > 0)!;
  t.capacity = 0;
  const { world: fresh } = loadMission('Pimmons.mdb', 0, DATA, false);
  const r = World.restore(fresh.terrain, w.snapshot(), fresh.rules, w.weapons);
  assert.equal(r.economy.town(t.id)!.capacity, 0);
});
