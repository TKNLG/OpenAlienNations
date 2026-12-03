// Side-panel page choice (docs/ui/side-panel.md 5.1): town page, selection page, type pages.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { PanelPages, defaultTypePage, pageFor, needsExplanations, f51, needWishes, type PageObj } from '../src/client/hud-pages.ts';
import type { Hud, HudHost } from '../src/client/hud.ts';
import type { Entity } from '../src/engine/world.ts';
import { parseOdb } from '../src/formats/odb.ts';
import { DATA } from './helpers/mission.ts';

const SCHOOL: PageObj = { kind: 1, type: 55 };
const MINE: PageObj = { kind: 1, type: 50 };
const HOUSE: PageObj = { kind: 1, type: 37 };
const LAB: PageObj = { kind: 1, type: 46 };
const WORKER: PageObj = { kind: 0, type: 1 };
const MERCHANT: PageObj = { kind: 0, type: 28 };
const SHIP: PageObj = { kind: 0, type: 67 };
const FISHING_BOAT: PageObj = { kind: 0, type: 64 };

/** the shipped defaults (5.1 table) */
const DEFAULTS: Record<number, number> = { 39: 4, 43: 4, 55: 4, 56: 4, 63: 4, 44: 13, 50: 13, 61: 13, 46: 2, 48: 9, 62: 9 };
const pages = () => new PanelPages(t => DEFAULTS[t] ?? 0);

test('panel pages: a new game is in per-type mode (selection page 2): each object opens its type page', {}, () => {
  const p = pages();
  assert.equal(p.current([]), 8, 'nothing selected: the build menu');
  assert.equal(p.current([SCHOOL]), 4, 'the first click on a school opens training');
  assert.equal(p.current([MINE]), 13);
  assert.equal(p.current([LAB]), 2);
  assert.equal(p.current([HOUSE]), 0);
  assert.equal(p.current([WORKER]), 0);
  assert.equal(p.current([SHIP]), 0, 'a transport ship has no passengers default');
  assert.equal(p.current([SCHOOL, WORKER]), 0, 'a group: info');
});

test('panel pages: training on a school, deselect, then a unit / another type falls back to info', {}, () => {
  const p = pages();
  p.request(0, [SCHOOL]);                       // INFO on the school
  assert.equal(p.current([SCHOOL]), 0);
  p.request(4, [SCHOOL]);                       // its training page
  assert.equal(p.current([SCHOOL]), 4);
  p.selected([]);                               // click on empty terrain
  assert.equal(p.current([]), 8, 'deselected: the town page');
  p.selected([WORKER]);
  assert.equal(p.current([WORKER]), 0, 'a unit has no training page: its type page, info');
  assert.equal(p.current([HOUSE]), 0, 'a house: info');
  assert.equal(p.current([MINE]), 13, 'a mine: its own type page');
  assert.equal(p.current([{ kind: 1, type: 55 }]), 4, 'another school reopens training');
});

test('panel pages: INFO makes every selection open info, but keeps the type pages', {}, () => {
  const p = pages();
  p.request(13, [MINE]);
  p.request(0, [MINE]);
  assert.equal(p.current([SCHOOL]), 0);
  assert.equal(p.current([MINE]), 0);
  p.request(4, [SCHOOL]);                      // back to per-type mode
  assert.equal(p.current([MINE]), 13, 'the mine\'s type page was never cleared');
});

test('panel pages: inhabitants (6) is shared by all buildings; units use their type page', {}, () => {
  const p = pages();
  p.request(6, [HOUSE]);
  assert.equal(p.current([SCHOOL]), 6);
  assert.equal(p.current([MINE]), 6);
  assert.equal(p.current([WORKER]), 0);
  assert.equal(p.current([SHIP]), 6, 'Gold: a transport ship keeps page 6 (its passengers)');
  assert.equal(p.current([FISHING_BOAT]), 0);
  // 6 is never stored as a type page
  p.request(2, [LAB]);
  assert.equal(p.current([HOUSE]), 0);
});

test('panel pages: a unit type remembers its page (trade route)', {}, () => {
  const p = pages();
  p.request(11, [MERCHANT]);
  assert.equal(p.current([WORKER]), 0);
  assert.equal(p.current([MERCHANT]), 11);
  p.request(6, [SHIP]);
  assert.equal(p.current([SHIP]), 6);
  assert.equal(p.current([MERCHANT]), 11, 'selection page 6: units other than the ship show their type page');
});

test('panel pages: the build menu with a selection gives way to info when the selection changes', {}, () => {
  const p = pages();
  p.request(8, [SCHOOL]);
  assert.equal(p.current([SCHOOL]), 8);
  assert.equal(p.current([SCHOOL, WORKER]), 8, 'a group keeps the build menu');
  p.selected([]);
  assert.equal(p.current([]), 8);
  p.selected([MINE]);
  assert.equal(p.current([MINE]), 0, 'selection page 8 -> 0');
  assert.equal(p.current([SCHOOL]), 0);
  // the type pages are untouched
  p.request(4, [SCHOOL]);
  assert.equal(p.current([MINE]), 13);
  // a group: selection page := n, no type page
  p.request(1, [SCHOOL, MINE]);
  assert.equal(p.current([SCHOOL]), 4);
});

test('panel pages: the town page is separate from the selection pages', {}, () => {
  const p = pages();
  p.request(7, []);
  p.request(4, [SCHOOL]);
  assert.equal(p.current([]), 7);
  p.selected([]);
  assert.equal(p.current([]), 7);
});

test('panel pages: type page defaults from the record (product, class 5, flag 0x20, lab, market)', {}, () => {
  assert.equal(defaultTypePage(44, { product: 6, cls: 4, flags: 0 }), 13);
  assert.equal(defaultTypePage(55, { product: -1, cls: 5, flags: 0 }), 4);
  assert.equal(defaultTypePage(62, { product: -1, cls: 4, flags: 0x21 }), 9);
  assert.equal(defaultTypePage(48, { product: -1, cls: 4, flags: 1 }), 9, 'base market without flag 0x20');
  assert.equal(defaultTypePage(46, { product: -1, cls: 0, flags: 2 }), 2);
  assert.equal(defaultTypePage(40, { product: -1, cls: 4, flags: 1 }), 0);
  assert.equal(defaultTypePage(55, undefined), 0, 'no record of the own race');
  assert.equal(defaultTypePage(20, { product: 3, cls: 5, flags: 0 }), 0, 'types below 37 stay 0');
});

test('panel pages: shipped base data gives the documented defaults', { skip: !existsSync(`${DATA}/dv.odb`) && 'AN_DATA not set' }, () => {
  const rules = parseOdb(readFileSync(`${DATA}/dv.odb`));
  for (let race = 0; race < 3; race++) {
    for (let t = 37; t <= 61; t++) {
      const r = rules.get(((race << 16) | t) >>> 0);
      assert.equal(defaultTypePage(t, r), DEFAULTS[t] ?? 0, `race ${race} type ${t}`);
    }
  }
});

test('panel pages: a building page needs the building active (state 2): an unstaffed laboratory shows its info page (5.1 "Validation")', {}, () => {
  const lab = (complete: boolean, active: boolean, owner = 1) =>
    ({ kind: 1, oid: ((1 << 16) | 46) >>> 0, owner, complete, active }) as unknown as Entity;
  const host = { world: { economy: { town: () => undefined } }, currentTown: -1, player: 1 } as unknown as HudHost;
  const hud = (page: number) => ({ currentPage: () => page }) as unknown as Hud;
  assert.equal(pageFor(hud(2), host, [lab(true, true)]), 2, 'active: the research page');
  assert.equal(pageFor(hud(2), host, [lab(true, false)]), 0, 'waiting for its scholar: info');
  assert.equal(pageFor(hud(2), host, [lab(false, false)]), 0, 'a construction site: info');
  assert.equal(pageFor(hud(6), host, [lab(true, false)]), 6, 'the inhabitants page needs no state');
  assert.equal(pageFor(hud(2), host, [lab(true, true, 0)]), 0, 'a foreign laboratory: info');
});

test('needs page (side-panel.md class 8, economy.md 5.7): Classic copies the original\'s swapped explanations, T217 never', {}, () => {
  const ids = (h: number, food = 100) => needsExplanations(h, food, 'classic');
  assert.deepEqual(ids(100), [209, 212, 215]);
  assert.deepEqual(ids(80), [209, 212, 215]);
  assert.deepEqual(ids(79), [211, 212, 215], '50..79: T211');
  assert.deepEqual(ids(50), [211, 212, 215]);
  assert.deepEqual(ids(49), [210, 214, 215], 'h < 50: T210; 30..49: T214');
  assert.deepEqual(ids(30), [210, 214, 215]);
  assert.deepEqual(ids(29), [210, 213, 215], 'h < 30: T213');
  assert.deepEqual(ids(0), [210, 213, 215]);
  assert.equal(ids(100, 99)[2], 216);
  assert.equal(ids(100, 50)[2], 216);
  assert.equal(ids(100, 49)[2], 216, 'below 100 is always T216');
  assert.equal(ids(100, 0)[2], 216);
  assert.deepEqual(needsExplanations(60, 20, undefined), [211, 212, 216], 'no edition: Classic');
});

test('needs page: the Enhanced Edition shows the explanations in their meaningful order (enhanced-edition.md D1)', {}, () => {
  const ids = (h: number, food = 100) => needsExplanations(h, food, 'enhanced');
  assert.deepEqual(ids(80), [209, 212, 215]);
  assert.deepEqual(ids(79), [210, 212, 215], '50..79: T210 "wächst langsamer"');
  assert.deepEqual(ids(50), [210, 212, 215]);
  assert.deepEqual(ids(49), [211, 213, 215], 'h < 50: T211; 30..49: T213');
  assert.deepEqual(ids(30), [211, 213, 215]);
  assert.deepEqual(ids(29), [211, 214, 215], 'h < 30: T214');
  assert.equal(ids(100, 100)[2], 215);
  assert.equal(ids(100, 99)[2], 216);
  assert.equal(ids(100, 50)[2], 216);
  assert.equal(ids(100, 49)[2], 217, 'food% < 50: T217');
  assert.equal(ids(100, 0)[2], 217);
});

test('needs page: the values are C\'s `%5.1f`, padded with spaces to 5 characters', {}, () => {
  assert.equal(f51(Math.fround(4 * Math.fround(0.2))), '  0.8', '4 inhabitants eat 0.8 per round');
  assert.equal(f51(0), '  0.0');
  assert.equal(f51(Math.fround(19 * Math.fround(0.2))), '  3.8');
  assert.equal(f51(12.5), ' 12.5');
  assert.equal(f51(123.4), '123.4');
  assert.equal(f51(12345.6), '12345.6', 'a wider value keeps its digits');
});

test('needs page: at most four wishes, the open set in ascending key order, luxuries (good 6..8) first (economy.md 5.7)', {}, () => {
  const NEWS = 51, POLICE = 54, CULTURE = 57, TAVERN = 58, TEMPLE = 59, CAKE = 1006, BRANDY = 1007, CIGARILLOS = 1008;
  // `Town.open` keeps the luxuries last (1000 + good); the panel draws them first
  assert.deepEqual(needWishes([NEWS, TAVERN, BRANDY]), [BRANDY, NEWS, TAVERN]);
  // the spec's example: own luxury, news, tavern and temple open: all four shown
  assert.deepEqual(needWishes([NEWS, TAVERN, TEMPLE, CAKE]), [CAKE, NEWS, TAVERN, TEMPLE]);
  // a foreign luxury more: the temple drops out (it still counts for happiness)
  assert.deepEqual(needWishes([NEWS, TAVERN, TEMPLE, CAKE, CIGARILLOS]), [CAKE, CIGARILLOS, NEWS, TAVERN]);
  // every need open: three luxuries and the news stand
  const all = [NEWS, POLICE, CULTURE, TAVERN, TEMPLE, CAKE, BRANDY, CIGARILLOS];
  assert.deepEqual(needWishes(all), [CAKE, BRANDY, CIGARILLOS, NEWS]);
  assert.deepEqual(all, [NEWS, POLICE, CULTURE, TAVERN, TEMPLE, CAKE, BRANDY, CIGARILLOS], 'the stored list is not touched');
  assert.deepEqual(needWishes([POLICE, CULTURE, TAVERN, TEMPLE, NEWS]), [NEWS, POLICE, CULTURE, TAVERN], 'buildings by type id');
  assert.deepEqual(needWishes([]), [], 'nothing open: no icon (FESTABHALTEN and T136)');
});
