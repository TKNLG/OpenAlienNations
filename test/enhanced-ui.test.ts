// Enhanced Edition screens (our additions): the world-parameter rows "Addon", "Kartentyp" and
// "Seefahrt" and the free-play record and multiplayer setup they make (docs/ui/front-end.md 3.7),
// the peace-time countdown in the world view (docs/ui/side-panel.md 1.2) and the world-view cursor
// during and after the peace time (docs/ui/cursors.md 7.2). The records part needs AN_GOLD.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseMdb, type Mission } from '../src/formats/mission.ts';
import { applyFreePlay, mpMission, spDefaults, mpDefaults, worldChoice, type FreePlayParams } from '../src/client/frontend/freeplay.ts';
import type { GameSetup, Seat } from '../src/net/protocol.ts';
import { World, peaceTicks, type Edition, type WorldSetup } from '../src/engine/world.ts';
import type { Terrain } from '../src/world/terrain.ts';
import { peaceClock, peaceLeft, peaceTimerText } from '../src/client/peace-timer.ts';
import { Slot, worldCursor, cursorFor, selectionHasFighters, selectionHasHunters } from '../src/client/cursors.ts';
import { setLang, lang } from '../src/client/i18n.ts';
import { GOLD, HAS_GOLD, dataReader } from './helpers/mission.ts';

const MAP_TYPES = [0, 1, 2, 3];
const params = (addon: boolean, mapType: number, seafaring: boolean): FreePlayParams => ({ ...spDefaults(), addon, mapType, seafaring });

// ---------------------------------------------------------------- the rows' choice

test('world parameters: Addon Ja is the island free play, Addon Nein a map type, with the add-on rules only for Seefahrt Ja (Gold data, Enhanced)', {}, () => {
  for (const addon of [false, true]) for (const mapType of MAP_TYPES) for (const seafaring of [false, true]) {
    const p = params(addon, mapType, seafaring), what = JSON.stringify({ addon, mapType, seafaring });
    // Classic: the original rows only, Addon Ja = island free play, never a map type
    assert.deepEqual(worldChoice(p, false, true), { addon, mapType: 0 }, `classic gold ${what}`);
    assert.deepEqual(worldChoice(p, false, false), { addon: false, mapType: 0 }, `classic base ${what}`);
    // Enhanced, base install: no Addon and no Seefahrt row, the map type changes only the landscape
    assert.deepEqual(worldChoice(p, true, false), { addon: false, mapType }, `enhanced base ${what}`);
    // Enhanced, Gold data: Addon Ja = islands (the Kartentyp row is not offered, whatever it held);
    // Addon Nein = the map type, with ships when Seefahrt is Ja and the map type is not Klassisch
    const gold = worldChoice(p, true, true);
    if (addon) assert.deepEqual(gold, { addon: true, mapType: 0 }, `enhanced gold ${what}`);
    else assert.deepEqual(gold, { addon: mapType > 0 && seafaring, mapType }, `enhanced gold ${what}`);
  }
  // the defaults: Seefahrt Nein, so a new free play or session is the plain landscape
  for (const d of [spDefaults(), mpDefaults()]) {
    assert.equal(d.seafaring, false);
    assert.deepEqual(worldChoice({ ...d, mapType: 2 }, true, true), { addon: false, mapType: 2 });
  }
});

// ---------------------------------------------------------------- the records (Gold data)

test('world parameters: the free-play record and the multiplayer record carry the rows\' choice as add-on flag and map type', { skip: !HAS_GOLD && 'AN_GOLD not set' }, () => {
  const read = dataReader(GOLD);
  const records = { base: parseMdb(read('Infinite.mdb')!), addon: parseMdb(read('InfiniteAO.mdb')!) };
  const seats: Seat[] = [{ race: 0, kind: 'human', slot: 0, name: 'A' }, { race: 1, kind: 'computer' }, { race: 2, kind: 'empty' }];
  for (const addon of [false, true]) for (const mapType of MAP_TYPES) for (const seafaring of [false, true]) for (const enhanced of [false, true]) {
    const p = params(addon, mapType, seafaring), what = JSON.stringify({ addon, mapType, seafaring, enhanced });
    const k = worldChoice(p, enhanced, true);
    // single player (app.ts startFreePlay): the add-on records for k.addon, the map type of k
    const base: Mission = (k.addon ? records.addon : records.base)[1];
    const m = applyFreePlay(base, { ...p, mapType: k.mapType }, 4711);
    assert.equal(m.addon, k.addon, `record addon ${what}`);
    assert.equal(m.mapType ?? 0, k.mapType, `record map type ${what}`);
    // multiplayer (multiplayer.ts create): the setup's add-on flag picks the records, the map type
    // is sent only by an Enhanced host when not Klassisch
    const ed: Edition = enhanced ? 'enhanced' : 'classic';
    const setup: GameSetup = { mode: 'random', seed: 4711, sizeBits: 8, resources: 2, development: 2, stock: 2, addon: k.addon, edition: ed, ...(enhanced && k.mapType ? { mapType: k.mapType } : {}) };
    const mp = mpMission((setup.addon ? records.addon : records.base)[0], setup, seats);
    assert.equal(mp.addon, k.addon, `mp addon ${what}`);
    assert.equal(mp.mapType ?? 0, k.mapType, `mp map type ${what}`);
  }
  // the three worlds the Enhanced rows offer with Gold data
  const pick = (p: FreePlayParams) => worldChoice(p, true, true);
  assert.deepEqual(pick(params(true, 2, true)), { addon: true, mapType: 0 }, 'island free play');
  assert.deepEqual(pick(params(false, 2, true)), { addon: true, mapType: 2 }, 'Binnenmeer with ships');
  assert.deepEqual(pick(params(false, 2, false)), { addon: false, mapType: 2 }, 'Binnenmeer, base rules');
});

// ---------------------------------------------------------------- a synthetic world

function flatTerrain(bits: number): Terrain {
  const n = 1 << bits;
  return { sizeBits: bits, size: n, height: new Uint16Array(n * n).fill(128), cls: new Uint8Array(n * n), tile: new Uint8Array(n * n) };
}
const world = (extra: Partial<WorldSetup>) => new World(flatTerrain(7), [], new Map(), { races: [], costs: [], goals: [], ai: false, noRecord: true, ...extra });
const steps = (w: World, n: number) => { for (let i = 0; i < n; i++) w.step(); };

// ---------------------------------------------------------------- the countdown

test('peace time: the countdown in the world view shows m:ss of game time, rounded up, and goes at the end tick', {}, () => {
  assert.equal(peaceClock(peaceTicks(60)), '60:00');
  assert.equal(peaceClock(3000), '5:00');
  assert.equal(peaceClock(2999), '5:00');
  assert.equal(peaceClock(2990), '4:59');
  assert.equal(peaceClock(10), '0:01');
  assert.equal(peaceClock(1), '0:01');
  const before = lang();
  try {
    const w = world({ edition: 'enhanced', peaceEnd: peaceTicks(5) });
    setLang('de'); assert.equal(peaceTimerText(w), 'Friedenszeit 5:00');
    setLang('en'); assert.equal(peaceTimerText(w), 'Peace time 5:00');
    setLang('fr'); assert.equal(peaceTimerText(w), 'Trêve 5:00');
    setLang('de');
    steps(w, 2995);
    assert.equal(peaceLeft(w), 5);
    assert.equal(peaceTimerText(w), 'Friedenszeit 0:01');
    steps(w, 5);
    assert.equal(w.peace(), false);
    assert.equal(peaceTimerText(w), '', 'gone at the end tick');
    // no countdown without peace time, and none in Classic whatever the setup says
    assert.equal(peaceTimerText(world({ edition: 'enhanced', peaceEnd: 0 })), '');
    assert.equal(peaceTimerText(world({ edition: 'classic', peaceEnd: peaceTicks(5) })), '');
  } finally { setLang(before); }
});

// ---------------------------------------------------------------- the cursor

test('peace time: selected fighters show the arrow until the end tick, then the sword; patrol mode keeps its cursor; Classic unchanged', {}, () => {
  const ARCHER = 29, PORTER = 9;
  const sel = [{ owner: 0, oid: ARCHER }, { owner: 0, oid: PORTER }];
  const fighters = selectionHasFighters(sel, 0, false);
  assert.equal(fighters, true);
  const w = world({ edition: 'enhanced', peaceEnd: 50 });
  const rule = (patrol = false) => worldCursor(patrol, fighters, w.peace());
  assert.equal(rule(), Slot.Arrow, 'during the peace time');
  assert.equal(rule(true), Slot.Patrol);
  assert.equal(worldCursor(false, false, w.peace()), Slot.Arrow);
  steps(w, 49);
  assert.equal(rule(), Slot.Arrow, 'the last tick of the peace time');
  steps(w, 1);
  assert.equal(rule(), Slot.Sword, 'from the end tick on');
  assert.equal(rule(true), Slot.Patrol);
  // Classic and Enhanced worlds without peace time: the original rule (cursors.md 4)
  for (const ed of ['classic', 'enhanced'] as const) {
    const c = world({ edition: ed, peaceEnd: ed === 'classic' ? 50 : 0 });
    assert.equal(worldCursor(false, fighters, c.peace()), Slot.Sword, ed);
  }
  const state = { area: 'world' as const, placement: false, patrol: false, fighters: true, minimapDrag: false };
  assert.equal(cursorFor(state), Slot.Sword);
  assert.equal(cursorFor({ ...state, peace: false }), Slot.Sword);
  assert.equal(cursorFor({ ...state, peace: true }), Slot.Arrow);
  assert.equal(cursorFor({ ...state, peace: true, placement: true }), 'none');
  // hunters may still hunt animals during the peace time: a selection with hunters keeps the sword
  // (main.ts passes peace only without hunters)
  const HUNTER = 17;
  assert.equal(selectionHasHunters([{ owner: 0, oid: HUNTER }, { owner: 0, oid: ARCHER }], 0), true);
  assert.equal(selectionHasHunters(sel, 0), false);
  assert.equal(selectionHasHunters([{ owner: 1, oid: HUNTER }], 0), false, 'not own units');
  const w2 = world({ edition: 'enhanced', peaceEnd: 50 });
  const hunters = [{ owner: 0, oid: (1 << 16) | HUNTER }];
  assert.equal(worldCursor(false, selectionHasFighters(hunters, 0, false), w2.peace() && !selectionHasHunters(hunters, 0)), Slot.Sword);
});
