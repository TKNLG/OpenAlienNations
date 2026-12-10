// The game data fingerprint (src/formats/fingerprint.ts, docs/architecture/desktop-client.md 5.5)
// and the cross-install check behind it (the 2.2 method): installs with the same fingerprint
// build the same world from the same multiplayer start. Needs AN_DATA; AN_DATA_EN, AN_DATA_FR and
// AN_GOLD add the English and French GOG data and the Gold Edition.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dataFingerprint, BASE_CAMPAIGN_FILES, ADDON_CAMPAIGN_FILES } from '../src/formats/fingerprint.ts';
import { ODB_RECORD } from '../src/formats/odb.ts';
import { parseMdb, parseDvm, parseDvmExtras } from '../src/formats/mission.ts';
import { parseOs } from '../src/formats/os.ts';
import type { ReadFile } from '../src/formats/addon.ts';
import { World } from '../src/engine/world.ts';
import type { GameSetup, Seat } from '../src/net/protocol.ts';
import { generateTerrain, CLASS_TILESET } from '../src/world/terrain.ts';
import { generateWorld } from '../src/world/populate.ts';
import { mpMission, slotRaces } from '../src/client/frontend/freeplay.ts';
import { CAMPAIGNS, CAMPAIGNS_AO, FREEPLAY_AO } from '../src/client/data.ts';
import { FREEPLAY_CAMPAIGN } from '../src/client/frontend/freeplay.ts';
import { DATA, GOLD, HAS_GOLD, dataReader, rulesOf } from './helpers/mission.ts';

const has = (dir: string) => dir !== '' && existsSync(`${dir}/dv.odb`);
const skip = !has(DATA) && 'AN_DATA not set';
const INSTALLS = ([['de', DATA], ['en', process.env.AN_DATA_EN ?? ''], ['fr', process.env.AN_DATA_FR ?? ''], ['gold', GOLD]] as const)
  .filter(([, dir]) => has(dir));
const skipMany = INSTALLS.length < 2 && 'needs two installs (AN_DATA, AN_DATA_EN, AN_DATA_FR, AN_GOLD)';

/** `read` with one file's bytes changed by `edit` */
function patched(read: ReadFile, file: string, edit: (b: Uint8Array) => void): ReadFile {
  return name => {
    const b = read(name);
    if (!b || name.toLowerCase() !== file.toLowerCase()) return b;
    const copy = new Uint8Array(b);
    edit(copy);
    return copy;
  };
}

test('data fingerprint: names, texts and tutorial maps do not count; a rule value or a campaign map does', { skip }, () => {
  const read = dataReader(DATA);
  const fp = dataFingerprint(read, false);
  assert.ok(/^[0-9a-f]{16}$/.test(fp ?? ''), `16 hex digits: ${fp}`);
  assert.equal(dataFingerprint(read, false), fp, 'the same every time');
  // record 1 of dv.odb: its hit points (+0xAC) are read by the simulation, its name (+0x14C) is not
  const hp = (b: Uint8Array) => { b[ODB_RECORD + 0xac] ^= 1; };
  const name = (b: Uint8Array) => { b[ODB_RECORD + 0x14c] ^= 0x20; };
  assert.notEqual(dataFingerprint(patched(read, 'dv.odb', hp), false), fp, 'a changed rule value');
  assert.equal(dataFingerprint(patched(read, 'dv.odb', name), false), fp, 'a changed name');
  // the trader bit 0x40: ignored on the trader (type 28 counts as one anyway), not on another unit
  const flagOn = (type: number) => (b: Uint8Array) => {
    for (let o = 0; o + ODB_RECORD <= b.length; o += ODB_RECORD) {
      const v = new DataView(b.buffer, b.byteOffset + o);
      if (v.getInt32(0xa0, true) === 1 && v.getInt32(0xa8, true) === type) v.setUint32(0xb8, v.getUint32(0xb8, true) | 0x40, true);
    }
  };
  assert.equal(dataFingerprint(patched(read, 'dv.odb', flagOn(28)), false), fp, 'the trader bit on the trader');
  assert.notEqual(dataFingerprint(patched(read, 'dv.odb', flagOn(9)), false), fp, 'the trader bit on the porter');
  const map = parseMdb(read('Pimmons.mdb')!).find(m => m.mapFile)!.mapFile;
  const mid = (b: Uint8Array) => { b[b.length >> 1] ^= 0xff; };
  assert.notEqual(dataFingerprint(patched(read, map, mid), false), fp, 'a changed campaign map');
  assert.equal(dataFingerprint(patched(read, 'Tutorial1.dvm', mid), false), fp, 'tutorials are no multiplayer missions');
  if (!read('Addon.odb')) assert.equal(dataFingerprint(read, true), null, 'no add-on data: no add-on fingerprint');
});

test('data fingerprint: its campaign files are the ones multiplayer can play (the client\'s campaign list without the tutorials)', {}, () => {
  assert.deepEqual([...BASE_CAMPAIGN_FILES].sort(), [FREEPLAY_CAMPAIGN, ...CAMPAIGNS].filter(c => c.id !== 'tutorials').map(c => c.mdb).sort());
  assert.deepEqual([...ADDON_CAMPAIGN_FILES].sort(), [FREEPLAY_AO, ...CAMPAIGNS_AO].map(c => c.mdb).sort());
});

test('data fingerprint: the German, English and French GOG data and the Gold Edition share the base fingerprint; the add-on one needs the Gold add-on files', { skip: skipMany }, () => {
  const fps = INSTALLS.map(([label, dir]) => ({ label, base: dataFingerprint(dataReader(dir), false), addon: dataFingerprint(dataReader(dir), true) }));
  for (const f of fps) assert.equal(f.base, fps[0].base, `${f.label}: base fingerprint`);
  for (const f of fps) {
    if (f.label === 'gold') assert.ok(f.addon, 'Gold: add-on fingerprint');
    else assert.equal(f.addon, null, `${f.label}: no add-on data`);
  }
  if (HAS_GOLD) {
    // a GOG install with the Gold add-on files copied in (formats/addon.ts withGoldBaseFlags)
    const gold = dataReader(GOLD), gold_ = fps.find(f => f.label === 'gold')!;
    for (const [label, dir] of INSTALLS.filter(([l]) => l !== 'gold')) {
      const gog = dataReader(dir);
      const mixed: ReadFile = name => gog(name) ?? gold(name);
      assert.equal(dataFingerprint(mixed, true), gold_.addon, `${label} with the Gold add-on files: Gold's add-on fingerprint`);
    }
  }
});

/** what the client builds for a multiplayer free-play start (client/main.ts, as in multiplayer.test.ts), from `data` */
function mpWorld(data: string, setup: GameSetup, seats: Seat[]): World {
  const read = dataReader(data);
  const m = mpMission(parseMdb(read('Infinite.mdb')!)[0], setup, seats);
  const humans = slotRaces(seats);
  const rules = rulesOf(data, false);
  const races = m.races.map(r => ({ ...r, computer: r.present && !humans.includes(r.race) }));
  const hallOf = (race: number) => { const h = rules.rules.get(((race << 16) | 40) >>> 0)!; return { sizeX: h.sizeX, sizeY: h.sizeY, radius: h.radius || 25 }; };
  const players = races.filter(r => r.present).map(r => ({ race: r.race, computer: r.computer, hall: hallOf(r.race) }));
  const opt = { resources: m.resources ?? 2, players, network: true, hall: hallOf(humans[0]), humanTownHall: false };
  const g = generateWorld(m.seed, m.sizeBits, (sd, b) => generateTerrain(sd, b, CLASS_TILESET.map(n => parseOs(read(`${n}.os`)!).pick)), opt);
  return new World(g.terrain, g.result.objects, rules.rules, {
    races, costs: rules.inventions.map(l => l.map(i => i.cost)), prerequisites: rules.inventions.map(l => l.map(i => i.prerequisites)),
    goals: m.goals, weapons: rules.weapons, orders: [], lists: g.result.lists, edition: setup.edition,
  });
}

/** a campaign mission with its computer players (helpers/mission.ts loadMission, file names in any case) */
function missionWorld(data: string, mdb: string, order: number): World {
  const read = dataReader(data);
  const m = parseMdb(read(mdb)!).find(x => x.order === order)!;
  const rules = rulesOf(data, false);
  const map = read(m.mapFile)!;
  const terrain = generateTerrain(m.seed, m.sizeBits, CLASS_TILESET.map(n => parseOs(read(`${n}.os`)!).pick));
  const { orders, lists } = parseDvmExtras(map);
  return new World(terrain, parseDvm(map), rules.rules, {
    races: m.races, costs: rules.inventions.map(l => l.map(i => i.cost)), prerequisites: rules.inventions.map(l => l.map(i => i.prerequisites)),
    goals: m.goals, weapons: rules.weapons, orders, lists, ai: true,
  });
}

/** steps every world `ticks` times and checks their hashes every 500 ticks */
function runTogether(label: string, worlds: [string, World][], ticks: number): void {
  for (let t = 1; t <= ticks; t++) {
    for (const [, w] of worlds) w.step();
    if (t % 500 === 0 || t === ticks) {
      const ref = worlds[0][1].hash() >>> 0;
      for (const [who, w] of worlds) assert.equal(w.hash() >>> 0, ref, `${label}, ${who}: same world as ${worlds[0][0]} at tick ${t}`);
    }
  }
}

test('cross-install: the same multiplayer start builds the same world from every install with the same fingerprint (free play in both editions with computer players, and a campaign map)', { skip: skipMany }, () => {
  const seats: Seat[] = [{ race: 0, kind: 'computer' }, { race: 1, kind: 'human', slot: 0, name: 'A' }, { race: 2, kind: 'computer' }];
  for (const edition of ['classic', 'enhanced'] as const) {
    const setup: GameSetup = { mode: 'random', seed: 4711, sizeBits: 8, resources: 2, development: 2, stock: 2, edition };
    runTogether(`free play, ${edition}`, INSTALLS.map(([label, dir]) => [label, mpWorld(dir, setup, seats)]), 3000);
  }
  // a mission room: a campaign map with computer players
  runTogether('Pimmons mission 3', INSTALLS.map(([label, dir]) => [label, missionWorld(dir, 'Pimmons.mdb', 3)]), 2000);
});
