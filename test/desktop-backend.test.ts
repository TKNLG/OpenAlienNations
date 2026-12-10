// Desktop mode of the server (docs/architecture/desktop-client.md 4.5): the host protocol, the
// loopback gate and the file storage. The last test starts the real server with --desktop.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { gzipSync } from 'node:zlib';
import { spawn } from 'node:child_process';
import { eventLine, lineSplitter, hostAllowed, cookieValue, cookieName, nearMusic, type HostMessage } from '../src/server/desktop.ts';
import { findGameRoot, loadConfig, saveConfig } from '../src/server/launcher.ts';
import { Storage, validSaveId, idOfFile, storageFolder } from '../src/server/storage.ts';

test('event lines and stdin JSON lines', {}, () => {
  assert.equal(eventLine('READY', { url: 'u' }), 'OAN_READY {"url":"u"}\n');
  const got: HostMessage[] = [];
  const feed = lineSplitter(m => got.push(m));
  feed('{"game":"C:\\\\x"}\n{"qu');
  feed('it":true}\nnot json\n[1]\n\n');
  assert.deepEqual(got, [{ game: 'C:\\x' }, { quit: true }]);
});

test('loopback gate helpers', {}, () => {
  assert.ok(hostAllowed('127.0.0.1:5000', 5000));
  assert.ok(hostAllowed('localhost:5000', 5000));
  assert.ok(!hostAllowed('127.0.0.1:5001', 5000));
  assert.ok(!hostAllowed('evil.example:5000', 5000));
  assert.ok(!hostAllowed(undefined, 5000));
  assert.equal(cookieName(5000), 'oan_5000');
  assert.equal(cookieValue('a=1; oan_5000=abc ; b=2', 'oan_5000'), 'abc');
  assert.equal(cookieValue('oan_50000=abc', 'oan_5000'), null);
  assert.equal(cookieValue(undefined, 'oan_5000'), null);
});

test('save ids', {}, () => {
  for (const ok of ['autosave', 'quicksave.enhanced', '3f2b9c1e-0d4a-4b7e-9a51-2c6e8f0b1d23']) assert.ok(validSaveId(ok), ok);
  for (const bad of ['', '..', 'a..b', '.hidden', 'a/b', 'a\\b', 'con', 'NUL.txt', 'com1', 'x.', 'a'.repeat(65)]) assert.ok(!validSaveId(bad), bad);
  assert.equal(idOfFile('autosave.ansave'), 'autosave');
  assert.ok(/^file-[0-9a-f]{8}$/.test(idOfFile('My Save.ansave')));
  assert.equal(idOfFile('My Save.ansave'), idOfFile('My Save.ansave'));
});

test('storage folder: per-user, or data/ next to the exe with a portable file', {}, () => {
  const exe = mkdtempSync(join(tmpdir(), 'oan-exe-'));
  try {
    assert.equal(storageFolder(exe, { XDG_CONFIG_HOME: '/cfg', HOME: '/home/x' }, 'linux'), join('/cfg', 'openaliennations'));
    writeFileSync(join(exe, 'portable'), '');
    assert.equal(storageFolder(exe, { XDG_CONFIG_HOME: '/cfg' }, 'linux'), join(exe, 'data'));
  } finally { rmSync(exe, { recursive: true, force: true }); }
});

test('settings and saves as files', {}, () => {
  const dir = mkdtempSync(join(tmpdir(), 'oan-store-'));
  try {
    const st = new Storage(dir);
    assert.deepEqual(st.getSettings(), {});
    assert.ok(st.putSettings({ 'an.name': 'Tester', n: 5 }));
    assert.ok(!st.putSettings([1]));
    assert.deepEqual(st.getSettings(), { 'an.name': 'Tester' });

    assert.deepEqual(st.list(), []);
    const save = (name: string, savedAt: number) => ({ id: 'x', name, savedAt, mission: { campaign: 'free', index: 2 }, player: 0, snapshot: { s: 1 }, edition: 'enhanced' });
    assert.ok(st.put('autosave.enhanced', save('Auto', 10)));
    assert.ok(st.put('b-1', save('Second', 20)));
    assert.ok(!st.put('../x', save('Bad', 1)));
    assert.deepEqual(st.list().map(s => [s.id, s.name, s.edition]), [['b-1', 'Second', 'enhanced'], ['autosave.enhanced', 'Auto', 'enhanced']]);
    assert.equal(st.get('b-1')?.name, 'Second');
    assert.equal(st.get('b-1')?.id, 'b-1');
    assert.deepEqual(st.get('b-1')?.snapshot, { s: 1 });
    assert.equal(st.get('missing'), null);

    // a browser export copied in by hand, with a name that is no valid id, and a broken file
    const exported = gzipSync(JSON.stringify({ magic: 'an-rebuild-save', save: save('Copied', 30) }));
    writeFileSync(join(dir, 'saves', 'My Save.ansave'), exported);
    writeFileSync(join(dir, 'saves', 'broken.ansave'), 'not gzip');
    const list = st.list();
    assert.deepEqual(list.map(s => s.name), ['Copied', 'Second', 'Auto']);
    const copied = list[0].id;
    assert.equal(st.get(copied)?.name, 'Copied');
    // overwriting it keeps the hand-copied file instead of adding a second one
    assert.ok(st.put(copied, save('Copied again', 40)));
    assert.equal(readdirSync(join(dir, 'saves')).filter(n => n.endsWith('.ansave')).length, 4);
    assert.equal(st.list()[0].name, 'Copied again');

    assert.ok(st.remove('b-1'));
    assert.ok(!st.remove('b-1'));
    assert.ok(!existsSync(join(dir, 'saves', 'b-1.ansave')));
    assert.deepEqual(st.list().map(s => s.name), ['Copied again', 'Auto']);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('music for the game next to the window: its own; else a configured folder; else searched once per game folder and remembered', {}, () => {
  const dir = mkdtempSync(join(tmpdir(), 'oan-music-'));
  try {
    const fakeGame = (name: string) => { const g = join(dir, name); mkdirSync(join(g, 'Data'), { recursive: true }); writeFileSync(join(g, 'Data', 'dv.gd'), ''); return findGameRoot(g)!; };
    const cfg = join(dir, 'cfg', 'config.json');
    // its own Bin/music: no config touched
    const own = fakeGame('own');
    mkdirSync(join(own, 'Bin', 'music'), { recursive: true });
    writeFileSync(join(own, 'Bin', 'music', 'Track02.ogg'), '');
    assert.equal(nearMusic(own, cfg), join(own, 'Bin', 'music'));
    assert.equal(existsSync(cfg), false);
    // none of its own: the search runs and is remembered for this folder
    const none = fakeGame('none');
    const first = nearMusic(none, cfg);
    assert.equal(loadConfig(cfg).musicSearched, none);
    assert.equal(nearMusic(none, cfg), first, 'the next start gives the same answer from the config');
    // a music folder in the config (an earlier setup or search) is used as it is
    const tracks = join(dir, 'tracks');
    mkdirSync(tracks);
    saveConfig({ music: tracks, musicSearched: none }, cfg);
    assert.equal(nearMusic(none, cfg), tracks);
    // another game folder is searched again
    saveConfig({ musicSearched: none }, cfg);
    const other = fakeGame('other');
    nearMusic(other, cfg);
    assert.equal(loadConfig(cfg).musicSearched, other);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the server in desktop mode: folder question, gate, storage, exit with the host', {}, async () => {
  const cfg = mkdtempSync(join(tmpdir(), 'oan-cfg-'));
  const game = mkdtempSync(join(tmpdir(), 'oan-game-'));
  mkdirSync(join(game, 'Data'));
  writeFileSync(join(game, 'Data', 'dv.gd'), '');
  const env = { ...process.env, XDG_CONFIG_HOME: cfg, APPDATA: cfg, HOME: cfg, AN_LANG: 'en' };
  const p = spawn(process.execPath, ['--experimental-strip-types', '--no-warnings', 'src/server/main.ts', '--desktop', '--near', join(cfg, 'nowhere')],
    { env, stdio: ['pipe', 'pipe', 'inherit'] }) as unknown as {
      stdout: { setEncoding(e: string): void; on(ev: 'data', cb: (d: string) => void): void };
      stdin: { write(s: string): void; end(): void };
      on(ev: 'exit', cb: (code: number | null) => void): void; kill(): void;
    };
  const events: { kind: string; data: Record<string, unknown> }[] = [];
  let buf = '';
  p.stdout.setEncoding('utf8');
  p.stdout.on('data', d => {
    buf += d;
    let i: number;
    while ((i = buf.indexOf('\n')) >= 0) {
      const m = /^OAN_(\w+) (.*)$/.exec(buf.slice(0, i));
      buf = buf.slice(i + 1);
      if (m) events.push({ kind: m[1], data: JSON.parse(m[2]) as Record<string, unknown> });
    }
  });
  const waitFor = async (kind: string, n = 1) => {
    for (let t = 0; t < 200; t++) {
      const found = events.filter(e => e.kind === kind);
      if (found.length >= n) return found[n - 1];
      await new Promise(r => setTimeout(r, 50));
    }
    throw new Error(`no OAN_${kind}`);
  };
  try {
    const need = await waitFor('NEED_GAME');
    assert.ok((need.data.texts as Record<string, string>).useFolder.includes('{0}'));
    p.stdin.write(JSON.stringify({ game: join(cfg, 'wrong') }) + '\n');
    assert.equal((await waitFor('NEED_GAME', 2)).data.invalid, join(cfg, 'wrong'));
    p.stdin.write(JSON.stringify({ game }) + '\n');
    const ready = await waitFor('READY');
    const url = new URL(ready.data.url as string);
    assert.equal(url.hostname, '127.0.0.1');
    const base = `http://127.0.0.1:${url.port}`;
    assert.equal((await fetch(`${base}/api/info`)).status, 403);
    assert.equal((await fetch(`${base}/launch?t=wrong`, { redirect: 'manual' })).status, 403);
    const launch = await fetch(ready.data.url as string, { redirect: 'manual' });
    assert.equal(launch.status, 302);
    assert.equal(launch.headers.get('location'), '/client/');
    const cookie = (launch.headers.get('set-cookie') ?? '').split(';')[0];
    assert.ok(cookie.startsWith(`oan_${url.port}=`));
    const H = { cookie };
    const info = await (await fetch(`${base}/api/info`, { headers: H })).json() as { desktop?: boolean; gameData: boolean; data?: unknown };
    assert.equal(info.desktop, true);
    assert.equal(info.gameData, true);
    // the fake game has no rule tables: no fingerprints, but the field is there
    assert.deepEqual(info.data, { base: null, addon: null });
    assert.equal((await fetch(`${base}/api/settings`, { method: 'PUT', headers: H, body: '{"k":"v"}' })).status, 204);
    assert.deepEqual(await (await fetch(`${base}/api/settings`, { headers: H })).json(), { k: 'v' });
    assert.equal((await fetch(`${base}/api/settings`, { method: 'PUT', headers: H, body: 'nope' })).status, 400);
    assert.equal((await fetch(`${base}/api/saves/s1`, { method: 'PUT', headers: H, body: JSON.stringify({ name: 'N', savedAt: 1, mission: { campaign: 'c', index: 0 } }) })).status, 204);
    assert.deepEqual((await (await fetch(`${base}/api/saves`, { headers: H })).json() as { id: string }[]).map(s => s.id), ['s1']);
    assert.equal((await fetch(`${base}/api/saves/s1`, { method: 'DELETE', headers: H })).status, 204);
    // the chosen folder was saved for the next start
    assert.ok(existsSync(join(cfg, 'openaliennations', 'config.json')));
    const exited = new Promise<number | null>(r => p.on('exit', r));
    p.stdin.end();
    assert.equal(await exited, 0);
  } finally {
    p.kill();
    rmSync(cfg, { recursive: true, force: true });
    rmSync(game, { recursive: true, force: true });
  }
});
