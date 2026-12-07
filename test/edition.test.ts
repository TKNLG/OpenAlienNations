// The edition switch (docs/roadmap.md "Enhanced Edition"): the engine flag (WorldSetup.edition,
// World.edition: default classic, snapshot version 27, restore of older snapshots as classic,
// part of the hash only when enhanced), the edition art lookup of hd/manifest.json "enhanced"
// (client/edition.ts pickEditionArt), the overlays of every edition (pickOverlays), per-edition storage keys (campaign progress, autosave ids,
// save lists) and the comfort options, which apply only in the Enhanced Edition. No game data
// needed.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { World, SNAPSHOT_VERSION, type WorldSetup, type WorldSnapshot } from '../src/engine/world.ts';
import type { Terrain } from '../src/world/terrain.ts';
import { pickEditionArt, pickOverlays, editionOf, specialSaveId, setEdition, edition, type EditionArtManifest } from '../src/client/edition.ts';
import { readFileSync, existsSync } from 'node:fs';
import { comfortOn, progressKey, type Settings } from '../src/client/frontend/settings.ts';

function flatTerrain(bits: number): Terrain {
  const n = 1 << bits;
  return { sizeBits: bits, size: n, height: new Uint16Array(n * n).fill(128), cls: new Uint8Array(n * n), tile: new Uint8Array(n * n) };
}
const units = [
  { cls: 0, group: 0, type: 9, owner: 1, x: 5, y: 5, z: 0 },
  { cls: 0, group: 1, type: 9, owner: 2, x: 40, y: 40, z: 0 },
];
const setup = (extra: Partial<WorldSetup> = {}): WorldSetup => ({ races: [], costs: [], goals: [], ai: false, noRecord: true, ...extra });
const world = (extra: Partial<WorldSetup> = {}) => new World(flatTerrain(6), units, new Map(), setup(extra));
const steps = (w: World, n: number) => { for (let i = 0; i < n; i++) w.step(); };

test('World.edition: classic by default, enhanced from the setup', {}, () => {
  assert.equal(new World(flatTerrain(6), units).edition, 'classic');
  assert.equal(world().edition, 'classic');
  assert.equal(world({ edition: 'classic' }).edition, 'classic');
  assert.equal(world({ edition: 'enhanced' }).edition, 'enhanced');
});

test('the edition changes the hash only when enhanced (classic hashes stay as before)', {}, () => {
  const plain = world(), classic = world({ edition: 'classic' }), enhanced = world({ edition: 'enhanced' });
  steps(plain, 20); steps(classic, 20); steps(enhanced, 20);
  assert.equal(classic.hash(), plain.hash());
  assert.notEqual(enhanced.hash(), classic.hash());
});

test('snapshot 27 keeps the edition; restore gives it back with the same hash', {}, () => {
  assert.ok(SNAPSHOT_VERSION >= 27);
  for (const ed of ['classic', 'enhanced'] as const) {
    const w = world({ edition: ed });
    steps(w, 15);
    const snap = w.snapshot();
    assert.equal(snap.v, SNAPSHOT_VERSION);
    assert.equal(snap.edition, ed);
    const r = World.restore(flatTerrain(6), JSON.parse(JSON.stringify(snap)) as WorldSnapshot);
    assert.equal(r.edition, ed);
    assert.equal(r.hash(), w.hash());
    steps(w, 10); steps(r, 10);
    assert.equal(r.hash(), w.hash(), `${ed}: same course after the restore`);
  }
});

test('a version-26 snapshot (no edition field) loads as classic', {}, () => {
  const w = world({ edition: 'enhanced' });
  steps(w, 5);
  const old = JSON.parse(JSON.stringify(w.snapshot())) as WorldSnapshot;
  old.v = 26;
  delete old.edition;
  const r = World.restore(flatTerrain(6), old);
  assert.equal(r.edition, 'classic');
  // an unknown value is classic too
  const odd = JSON.parse(JSON.stringify(w.snapshot())) as Record<string, unknown>;
  odd.edition = 'gold';
  assert.equal(World.restore(flatTerrain(6), odd as unknown as WorldSnapshot).edition, 'classic');
});

// ---------------------------------------------------------------- client: storage, comfort, art

test('saves and sessions without an edition are classic', {}, () => {
  assert.equal(editionOf(undefined), 'classic');
  assert.equal(editionOf({}), 'classic');
  assert.equal(editionOf({ edition: 'classic' }), 'classic');
  assert.equal(editionOf({ edition: 'enhanced' }), 'enhanced');
  assert.equal(editionOf({ edition: 'other' as never }), 'classic');
});

test('classic keeps the old storage keys; enhanced has its own progress key and autosave ids', {}, () => {
  assert.equal(progressKey('pimmons', 'classic'), 'an.progress.pimmons');
  assert.equal(progressKey('pimmons', 'enhanced'), 'an.enhanced.progress.pimmons');
  assert.equal(specialSaveId('autosave', 'classic'), 'autosave');
  assert.equal(specialSaveId('quicksave', 'classic'), 'quicksave');
  assert.notEqual(specialSaveId('autosave', 'enhanced'), 'autosave');
  assert.notEqual(specialSaveId('quicksave', 'enhanced'), specialSaveId('autosave', 'enhanced'));
});

test('comfort options apply only in the Enhanced Edition', {}, () => {
  const before = edition();
  const on = { selectionRings: true, smoothMovement: true, cursorHints: true, advisorQueue: true, smoothTerrain: true, silhouettes: true } as Settings;
  const off = { selectionRings: false, smoothMovement: false, cursorHints: false, advisorQueue: false, smoothTerrain: false, silhouettes: false } as Settings;
  try {
    setEdition('classic');
    for (const k of ['selectionRings', 'smoothMovement', 'cursorHints', 'advisorQueue', 'smoothTerrain', 'silhouettes'] as const) assert.equal(comfortOn(k, on), false, k);
    setEdition('enhanced');
    for (const k of ['selectionRings', 'smoothMovement', 'cursorHints', 'advisorQueue', 'smoothTerrain', 'silhouettes'] as const) {
      assert.equal(comfortOn(k, on), true, k);
      assert.equal(comfortOn(k, off), false, k);
    }
  } finally { setEdition(before); }
});

test('edition art: manifest "enhanced" map by archive|name|frame, game language first, then "*"', {}, () => {
  const m: EditionArtManifest = {
    enhanced: {
      'mainmenu.gd|MAINMENU|0': { de: 'mainmenu-de.webp', en: 'mainmenu-en.webp', '*': 'mainmenu.webp' },
      'mainmenu.gd|LOADING|0': { fr: 'loading-fr.webp' },
      'mainmenu.gd|RASSENWAHL|0': { '*': 'race.webp' },
    },
  };
  assert.equal(pickEditionArt(m, 'mainmenu.gd', 'MAINMENU', 0, 'de'), 'mainmenu-de.webp');
  assert.equal(pickEditionArt(m, 'mainmenu.gd', 'MAINMENU', 0, 'en'), 'mainmenu-en.webp');
  assert.equal(pickEditionArt(m, 'mainmenu.gd', 'MAINMENU', 0, 'fr'), 'mainmenu.webp');
  assert.equal(pickEditionArt(m, 'mainmenu.gd', 'LOADING', 0, 'fr'), 'loading-fr.webp');
  assert.equal(pickEditionArt(m, 'mainmenu.gd', 'LOADING', 0, 'de'), undefined, 'no entry for the language, no "*"');
  assert.equal(pickEditionArt(m, 'mainmenu.gd', 'RASSENWAHL', 0, 'en'), 'race.webp');
  assert.equal(pickEditionArt(m, 'mainmenu.gd', 'MAINMENU', 1, 'de'), undefined, 'other frame');
  assert.equal(pickEditionArt(m, 'pimons/interface.gd', 'MAINMENU', 0, 'de'), undefined, 'other archive');
  // a pack without the map, or no manifest at all
  assert.equal(pickEditionArt({}, 'mainmenu.gd', 'MAINMENU', 0, 'de'), undefined);
  assert.equal(pickEditionArt(null, 'mainmenu.gd', 'MAINMENU', 0, 'de'), undefined);
  // file names stay inside hd/enhanced/
  const bad: EditionArtManifest = { enhanced: { 'mainmenu.gd|MAINMENU|0': { '*': '../manifest.json' }, 'mainmenu.gd|LOADING|0': { '*': '/etc/x.png' } } };
  assert.equal(pickEditionArt(bad, 'mainmenu.gd', 'MAINMENU', 0, 'de'), undefined);
  assert.equal(pickEditionArt(bad, 'mainmenu.gd', 'LOADING', 0, 'de'), undefined);
});

test('overlays: manifest "overlays" map by archive|name|frame, every entry checked', {}, () => {
  const m = {
    overlays: {
      'mainmenu.gd|MAINMENU|0': [
        { file: 'open.1234abcd.webp', x: 260, y: 95, w: 95, h: 50 },
        { file: '../manifest.json', x: 0, y: 0, w: 10, h: 10 },          // leaves hd/overlays/
        { file: 'b.webp', x: 0, y: 0, w: 0, h: 10 },                     // empty rectangle
        { file: 'c.webp', x: '1', y: 0, w: 10, h: 10 },                  // not a number
        { file: 'd.webp', x: 1, y: 2, w: 3, h: 4 },
      ],
      'mainmenu.gd|LOADING|0': 'not a list',
    },
  };
  assert.deepEqual(pickOverlays(m, 'mainmenu.gd', 'MAINMENU', 0), [
    { file: 'open.1234abcd.webp', x: 260, y: 95, w: 95, h: 50 },
    { file: 'd.webp', x: 1, y: 2, w: 3, h: 4 },
  ]);
  assert.deepEqual(pickOverlays(m, 'mainmenu.gd', 'LOADING', 0), []);
  assert.deepEqual(pickOverlays(m, 'mainmenu.gd', 'MAINMENU', 1), [], 'other frame');
  assert.deepEqual(pickOverlays({}, 'mainmenu.gd', 'MAINMENU', 0), []);
  assert.deepEqual(pickOverlays(null, 'mainmenu.gd', 'MAINMENU', 0), []);
});

test('shipped hd/manifest.json: the edition art and overlay files exist and the overlay lies inside its picture', {}, () => {
  const m = JSON.parse(readFileSync(new URL('../hd/manifest.json', import.meta.url), 'utf8'));
  for (const lang of ['de', 'en', 'fr'] as const) {
    const f = pickEditionArt(m, 'mainmenu.gd', 'MAINMENU', 0, lang);
    assert.ok(f && existsSync(new URL(`../hd/enhanced/${f}`, import.meta.url)), `edition art ${lang}: ${f}`);
  }
  const ov = pickOverlays(m, 'mainmenu.gd', 'MAINMENU', 0);
  assert.ok(ov.length >= 1, 'the "Open" scrap');
  for (const v of ov) {
    assert.ok(existsSync(new URL(`../hd/overlays/${v.file}`, import.meta.url)), v.file);
    assert.ok(v.x >= 0 && v.y >= 0 && v.x + v.w <= 800 && v.y + v.h <= 600, 'inside the 800 x 600 menu picture');
  }
});
