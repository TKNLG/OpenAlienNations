// The page's side of direct and LAN play (src/client/net.ts; docs/architecture/desktop-client.md
// 5.4a, 5.9): the `?to=` targets the address screen and the LAN list build, the data check that
// fades sessions, and the LAN list's order and filters.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dataBlock, hostTarget, lanSessions, normalizeTarget } from '../src/client/net.ts';
import { BUILD_VERSION, PROTOCOL_VERSION } from '../src/net/version.ts';
import type { GameSetup, LanHost, RoomInfo } from '../src/net/protocol.ts';

test('hostTarget: IPv6 addresses in brackets', {}, () => {
  assert.equal(hostTarget('192.168.1.20', 41999), '192.168.1.20:41999');
  assert.equal(hostTarget('fd00::5', 42000), '[fd00::5]:42000');
});

test('normalizeTarget: the forms the backend accepts', {}, () => {
  assert.equal(normalizeTarget('192.168.1.20'), '192.168.1.20');
  assert.equal(normalizeTarget('  192.168.1.20:42000 '), '192.168.1.20:42000');
  assert.equal(normalizeTarget('spiele-pc'), 'spiele-pc');
  assert.equal(normalizeTarget('spiele-pc.local:41999'), 'spiele-pc.local:41999');
  assert.equal(normalizeTarget('[fd00::5]'), '[fd00::5]');
  assert.equal(normalizeTarget('[fd00::5]:41999'), '[fd00::5]:41999');
  assert.equal(normalizeTarget('fd00::5'), '[fd00::5]'); // a bare IPv6 address gets its brackets
  assert.equal(normalizeTarget('2001:db8::1:2'), '[2001:db8::1:2]');
  for (const bad of ['', '   ', 'http://host', 'host/ws', 'two words', 'host:0', 'host:70000', 'host:', '[fd00::5', '[host]', 'a_b', '-host', 'host:12:13', '[fd00::5]:0'])
    assert.equal(normalizeTarget(bad), null, bad);
});

const setup = (o: Partial<GameSetup> = {}): GameSetup => ({ mode: 'random', seed: 1, ...o });
const room = (id: string, o: Partial<RoomInfo> = {}): RoomInfo => ({
  id, name: `Sitzung ${id}`, host: 'Anna', players: [{ slot: 0, name: 'Anna', race: -1 }], maxPlayers: 2,
  started: false, locked: false, computer: [false, false, false], setup: setup(), ...o,
});
const host = (address: string, rooms: RoomInfo[], o: Partial<LanHost> = {}): LanHost =>
  ({ address, port: 41999, version: BUILD_VERSION, proto: PROTOCOL_VERSION, rooms, ...o });

test('dataBlock: the session mode\'s fingerprint against the page\'s, as the host checks on join', {}, () => {
  const mine = { base: 'b1', addon: 'a1' };
  assert.equal(dataBlock(room('1', { data: 'b1' }), mine), null);
  assert.equal(dataBlock(room('1', { data: 'b2' }), mine), 'data');
  assert.equal(dataBlock(room('1', { data: 'a1', setup: setup({ addon: true }) }), mine), null);
  assert.equal(dataBlock(room('1', { data: 'a2', setup: setup({ addon: true }) }), mine), 'data');
  assert.equal(dataBlock(room('1', { data: 'a1', setup: setup({ addon: true }) }), { base: 'b1', addon: null }), 'addon');
  // a session without a fingerprint, and a page that knows none, match
  assert.equal(dataBlock(room('1'), mine), null);
  assert.equal(dataBlock(room('1', { data: null }), mine), null);
  assert.equal(dataBlock(room('1', { data: 'b2' }), null), null);
});

test('lanSessions: joinable sessions first, started and other-edition sessions hidden', {}, () => {
  const mine = { base: 'b1', addon: null };
  const hosts = [
    host('192.168.1.30', [room('old')], { version: '0.0.1' }),
    host('192.168.1.31', [room('proto')], { proto: PROTOCOL_VERSION + 1 }),
    host('192.168.1.20', [
      room('ok', { data: 'b1' }),
      room('locked', { locked: true }),
      room('other-data', { data: 'b9' }),
      room('addon', { data: 'a1', setup: setup({ addon: true }) }),
      room('started', { started: true }),
      room('enhanced', { setup: setup({ edition: 'enhanced' }) }),
    ]),
    host('fd00::7', [room('v6')]),
  ];
  const list = lanSessions(hosts, 'classic', mine);
  assert.deepEqual(list.map(s => [s.room.id, s.blocked]), [
    ['ok', null], ['locked', null], ['v6', null],
    ['old', 'version'], ['proto', 'version'], ['other-data', 'data'], ['addon', 'addon'],
  ]);
  assert.equal(list[2].host.address, 'fd00::7');
  assert.deepEqual(lanSessions(hosts, 'enhanced', mine).map(s => s.room.id), ['enhanced']);
  assert.deepEqual(lanSessions([host('10.0.0.2', undefined as unknown as RoomInfo[])], 'classic', mine), []);
});
