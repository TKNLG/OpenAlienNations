// "Export all" and its import (src/client/backup.ts, docs/architecture/desktop-client.md 4.3): the
// backup file's content, reading it back, the settings merge and which saves an import adds.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import {
  BACKUP_MAGIC, BACKUP_VERSION, buildBackup, backupParts, backupFileName, readBackup, mergeSettings, planSaveImport,
  isGameKey, isProgressKey, type Backup,
} from '../src/client/backup.ts';
import { packGzip, readGzipJson, saveOfFile, type SaveGame } from '../src/client/saves.ts';
import { progressKey, SETTINGS_KEY } from '../src/client/frontend/settings.ts';
import type { WorldSnapshot } from '../src/engine/world.ts';

function save(id: string, savedAt: number, extra: Partial<SaveGame> = {}): SaveGame {
  return { id, name: `Spiel ${id}`, savedAt, mission: { campaign: 'amazons', index: 2 }, player: 0, snapshot: { v: 1, tick: savedAt } as unknown as WorldSnapshot, ...extra };
}

const UUID_A = '3f2b9c1e-0d4a-4b7e-9a51-2c6e8f0b1d23';
const UUID_B = '7c1d2e3f-4a5b-4c6d-8e7f-90a1b2c3d4e5';
const UUID_C = 'a0b1c2d3-e4f5-4a6b-9c7d-8e9fa0b1c2d3';

/** a fresh id generator: new-1, new-2, ... */
function ids(): () => string { let n = 0; return () => `new-${++n}`; }

function throwsWith(fn: () => unknown, re: RegExp): void {
  try { fn(); } catch (err) { assert.ok(re.test(String(err instanceof Error ? err.message : err)), String(err)); return; }
  assert.ok(false, 'did not throw');
}

test('the game\'s keys: the "an." namespace; progress keys of both editions', {}, () => {
  for (const k of ['an.name', 'an.music', 'an.uiCrisp', 'an.uiScale', 'an.edition', SETTINGS_KEY, progressKey('amazons', 'classic'), progressKey('tutorials', 'enhanced')]) assert.ok(isGameKey(k), k);
  for (const k of ['other.app', 'anx', 'AN.name', '', 'debug']) assert.ok(!isGameKey(k), k);
  for (const c of ['amazons', 'pimmons-ao', 'tutorials']) {
    assert.ok(isProgressKey(progressKey(c, 'classic')), c);
    assert.ok(isProgressKey(progressKey(c, 'enhanced')), c);
  }
  assert.ok(!isProgressKey('an.name'));
  assert.ok(!isProgressKey(SETTINGS_KEY));
});

test('a backup holds every save and only the game\'s settings', {}, () => {
  const saves = [save(UUID_A, 1000), save('autosave.enhanced', 2000, { edition: 'enhanced' })];
  const b = buildBackup({ 'an.name': 'Anna', 'an.progress.amazons': '3', 'other.app': 'x', 'an.uiScale': '1.5' }, saves, 1234, '0.6.1');
  assert.equal(b.magic, BACKUP_MAGIC);
  assert.equal(b.v, BACKUP_VERSION);
  assert.equal(b.exportedAt, 1234);
  assert.equal(b.version, '0.6.1');
  assert.deepEqual(b.settings, { 'an.name': 'Anna', 'an.progress.amazons': '3', 'an.uiScale': '1.5' });
  assert.deepEqual(b.saves, saves);
  // the JSON written in parts is the backup's JSON
  const parts = backupParts(b);
  assert.equal(parts.join(''), JSON.stringify(b));
  assert.deepEqual(readBackup(JSON.parse(parts.join(''))), b);
  // no saves at all
  const empty = buildBackup({}, [], 5);
  assert.equal(backupParts(empty).join(''), JSON.stringify(empty));
  assert.deepEqual(readBackup(JSON.parse(backupParts(empty).join(''))), empty);
});

test('a backup survives gzip; a .ansave file is told apart from a backup', {}, async () => {
  const b = buildBackup({ 'an.name': 'Zoë' }, [save(UUID_A, 1000, { name: 'Ümläut ✓' })], 99, '1.0.0');
  const back = await readGzipJson(await packGzip(backupParts(b)));
  assert.deepEqual(readBackup(back), b);
  assert.equal(saveOfFile(back), null);
  // a save file as the server and older exports write it (Node's gzip)
  const file = await readGzipJson(new Blob([gzipSync(JSON.stringify({ magic: 'an-rebuild-save', save: save(UUID_B, 7) }))]));
  assert.deepEqual(saveOfFile(file), save(UUID_B, 7));
  assert.equal(readBackup(file), null);
  // not gzip at all
  let failed = false;
  try { await readGzipJson(new Blob(['{"magic":"an-rebuild-backup"}'])); } catch { failed = true; }
  assert.ok(failed);
});

test('reading a backup: wrong magic, newer format, bad entries', {}, () => {
  assert.equal(readBackup(null), null);
  assert.equal(readBackup([1]), null);
  assert.equal(readBackup({ magic: 'an-rebuild-save', v: 1 }), null);
  assert.equal(readBackup({ magic: BACKUP_MAGIC }), null);
  assert.equal(readBackup({ magic: BACKUP_MAGIC, v: 0 }), null);
  throwsWith(() => readBackup({ magic: BACKUP_MAGIC, v: BACKUP_VERSION + 1, settings: {}, saves: [] }), /.+/);
  const b = readBackup({
    magic: BACKUP_MAGIC, v: 1, exportedAt: 'later',
    settings: { 'an.name': 'Bert', 'an.uiScale': 2, 'evil.key': 'x', 'an.music': null },
    saves: [save(UUID_A, 1), null, { id: 'x' }, save('', 2), { ...save(UUID_B, 3), snapshot: null }, { ...save(UUID_B, 4), savedAt: '4' }, save(UUID_B, 5)],
  }) as Backup;
  assert.deepEqual(b.settings, { 'an.name': 'Bert' });
  assert.deepEqual(b.saves.map(s => s.savedAt), [1, 5]);
  assert.equal(b.exportedAt, 0);
  assert.equal(b.version, undefined);
  // no settings or saves: an empty backup
  assert.deepEqual(readBackup({ magic: BACKUP_MAGIC, v: 1 }), { magic: BACKUP_MAGIC, v: 1, exportedAt: 0, settings: {}, saves: [] });
});

test('settings merge: imported values win, progress never goes down, options merged by field', {}, () => {
  const stored: Record<string, string> = {
    'an.name': 'Desk',
    'an.progress.amazons': '5',
    'an.progress.pimmons': '1',
    'an.enhanced.progress.sajiki': 'garbage',
    [SETTINGS_KEY]: JSON.stringify({ soundOn: true, music: 40, newOption: true }),
    'an.uiScale': '2',
  };
  const get = (k: string) => stored[k] ?? null;
  const writes = mergeSettings(get, {
    'an.name': 'Browser',
    'an.progress.amazons': '3',        // lower: kept at 5
    'an.progress.pimmons': '4',        // higher: 4
    'an.progress.tutorials': '2',      // new
    'an.enhanced.progress.sajiki': '1', // stored value is broken: imported
    'an.progress.alien': 'x',          // not a number: ignored
    'an.progress.empty': '',           // empty: ignored
    [SETTINGS_KEY]: JSON.stringify({ soundOn: false, music: 80 }),
    'an.uiScale': '2',                 // same: not written
    'other.app': 'x',                  // not ours
  });
  assert.deepEqual(writes, {
    'an.name': 'Browser',
    'an.progress.pimmons': '4',
    'an.progress.tutorials': '2',
    'an.enhanced.progress.sajiki': '1',
    [SETTINGS_KEY]: JSON.stringify({ soundOn: false, music: 80, newOption: true }),
  });
  // importing the same settings again changes nothing
  Object.assign(stored, writes);
  assert.deepEqual(mergeSettings(get, {
    'an.name': 'Browser', 'an.progress.amazons': '3', 'an.progress.pimmons': '4', 'an.progress.tutorials': '2',
    [SETTINGS_KEY]: JSON.stringify({ soundOn: false, music: 80 }),
  }), {});
  // broken options in the file never replace the stored ones; no stored options: the file's
  assert.deepEqual(mergeSettings(get, { [SETTINGS_KEY]: '{broken' }), {});
  assert.deepEqual(mergeSettings(() => null, { [SETTINGS_KEY]: '{"music":10}' }), { [SETTINGS_KEY]: '{"music":10}' });
});

test('save import: new saves keep their ids, taken ids get new ones, nothing is replaced or doubled', {}, () => {
  // the target already has its own autosave and one save
  const existing = [save('autosave', 5000, { name: '.Automatische Speicherung.' }), save(UUID_A, 1000)];
  const incoming = [
    save(UUID_A, 1000),                                             // the same save: skipped
    save('autosave', 4000, { name: '.Automatische Speicherung.' }),  // another autosave: new id
    save('quicksave', 3000),                                        // free slot: kept
    save(UUID_B, 2000, { edition: 'enhanced' }),                    // free UUID: kept
    save('file-0badc0de', 2500),                                    // not an id we keep: new id
  ];
  const plan = planSaveImport(existing, incoming, ids());
  assert.equal(plan.skipped, 1);
  assert.deepEqual(plan.add.map(s => [s.id, s.savedAt]), [['new-1', 4000], ['quicksave', 3000], [UUID_B, 2000], ['new-2', 2500]]);
  // the saves themselves are unchanged apart from the id
  assert.deepEqual({ ...plan.add[2] }, incoming[3]);
  assert.deepEqual({ ...plan.add[0], id: 'autosave' }, incoming[1]);
  // importing the same backup again adds nothing: the re-identified saves are recognised too
  const after = [...existing, ...plan.add];
  const again = planSaveImport(after, incoming, ids());
  assert.deepEqual(again.add, []);
  assert.equal(again.skipped, incoming.length);
  // the target's own autosave was never touched
  assert.deepEqual(after.find(s => s.id === 'autosave'), existing[0]);
});

test('save import: same time and name but another mission or edition is a different save', {}, () => {
  const existing = [save(UUID_A, 1000)];
  const plan = planSaveImport(existing, [
    save(UUID_B, 1000, { mission: { campaign: 'amazons', index: 3 } }),
    save('quicksave.enhanced', 1000, { edition: 'enhanced' }),
    save(UUID_C, 1000, { name: existing[0].name }),   // same time, name, mission and edition as UUID_A: skipped
    save(UUID_A, 1001),   // id taken by another save: new id
  ], ids());
  assert.deepEqual(plan.add.map(s => s.id), [UUID_B, 'quicksave.enhanced', 'new-1']);
  assert.equal(plan.skipped, 1);
  // a backup holding the same save twice adds it once
  const twice = planSaveImport([], [save(UUID_A, 1), save(UUID_A, 1)], ids());
  assert.deepEqual([twice.add.length, twice.skipped], [1, 1]);
});

test('backup file name: local date and time', {}, () => {
  assert.equal(backupFileName(new Date(2026, 11, 3, 9, 5)), 'OpenAlienNations-2026-12-03-0905.anbackup');
});
