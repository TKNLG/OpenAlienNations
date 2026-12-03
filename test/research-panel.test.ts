// The research page (docs/ui/side-panel.md 5.4 class 4) and the nation's "started" marks
// (docs/game/economy.md 4.4.1): which inventions the list offers, the price it shows, the
// dialog's sticky buttons, rebuild flag and program-wide selection, the stop quirk; in the
// simulation the marks, the panel's orders, the finished-invention case and old saves. The
// Enhanced Edition's fixes (docs/game/enhanced-edition.md D2), each next to the same scenario in
// Classic: the stop quirk, the toggle stall, orphaned marks, the stale list, the library price.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { ResearchDialog, researchDialogFor, researchRows, researchPrice, researchLine, type ResearchPageData, type ResearchSelection } from '../src/client/research-panel.ts';
import { World, SNAPSHOT_VERSION, SUB, type Edition } from '../src/engine/world.ts';
import { T } from '../src/engine/economy.ts';
import { parseMdb, parseDvm } from '../src/formats/mission.ts';
import { parseOs } from '../src/formats/os.ts';
import { parseOdb } from '../src/formats/odb.ts';
import { generateTerrain, CLASS_TILESET } from '../src/world/terrain.ts';
import { loadMission, setupOf, DATA } from './helpers/mission.ts';

const skip = !existsSync(`${DATA}/dv.odb`) && 'AN_DATA not set';

// ---------------------------------------------------------------- the list and the price

test('research list: not started, not finished, every prerequisite finished; in index order', {}, () => {
  //            0   1   2   3   4   5
  const costs = [15, 10, 12, 20, 40, 60];
  const pre = [[], [], [], [], [0], [0, 3]];
  assert.deepEqual(researchRows(costs, [0, 0, 0, 0, 0, 0], [], pre), [0, 1, 2, 3], 'needs 0 first');
  assert.deepEqual(researchRows(costs, [15, 0, 0, 0, 0, 0], [], pre), [1, 2, 3, 4], 'finished: gone; 4 opens');
  assert.deepEqual(researchRows(costs, [15, 0, 0, 5, 0, 0], [3], pre), [1, 2, 4], 'started (any town of the nation): hidden');
  assert.deepEqual(researchRows(costs, [15, 0, 0, 5, 0, 0], [3], pre).includes(5), false, 'a prerequisite only started does not count');
  assert.deepEqual(researchRows(costs, [15, 0, 0, 20, 0, 0], [3], pre), [1, 2, 4, 5], 'a finished invention keeps its mark: no matter');
  assert.deepEqual(researchRows(costs, [0, 0, 0, 0, 0, 0], undefined, [[], [9], [], [], [], []]), [0, 2, 3, 4, 5], 'a prerequisite outside the table fails');
});

test('research list price: 4 x cost, with an active library 4 x cost x 2/3 truncated (display quirk)', {}, () => {
  assert.equal(researchPrice(15, false), 60);
  assert.equal(researchPrice(15, true), 40);
  assert.equal(researchPrice(10, true), 26);
  assert.equal(researchPrice(12, true), 32);
  assert.equal(researchPrice(200, false), 800);
  assert.equal(researchPrice(200, true), 533);
});

test('research current line: T22 without a project, the name below 100 %, T21 "Forschung beendet" from 100 % on', {}, () => {
  assert.equal(researchLine({ project: -1, percent: 0, library: false }), 'none');
  assert.equal(researchLine({ project: 4, percent: 99, library: false }), 'running');
  assert.equal(researchLine({ project: 4, percent: 100, library: false }), 'finished');
});

// ---------------------------------------------------------------- the dialog

/** a tiny nation: marks and the list builder over them */
function nation() {
  const costs = [15, 10, 12, 20];
  const progress = [0, 0, 0, 0];
  const started: number[] = [];
  const rows = () => researchRows(costs, progress, started, [[], [], [], []]);
  return { costs, progress, started, rows };
}

test('research dialog: choose, start, the update after the order, stop (side-panel.md 5.4 class 4)', {}, () => {
  const n = nation();
  const sel: ResearchSelection = { value: -1 };
  const d = new ResearchDialog();
  assert.equal(d.startEnabled && d.stopEnabled, true, 'both created enabled');
  d.feed({ project: -1, percent: 0, library: false }, sel, n.rows);
  assert.equal(d.startEnabled, false); assert.equal(d.stopEnabled, false, 'no project: stop disabled');
  assert.deepEqual(d.rows, [0, 1, 2, 3]);
  assert.equal(d.marked, -1);
  d.choose(2, sel);
  assert.equal(sel.value, 2); assert.equal(d.startEnabled, true, 'a choice enables start while stop is disabled');
  assert.equal(d.shown, 2);
  assert.equal(d.start(), 2, 'the start orders the selection');
  assert.equal(d.startEnabled, false); assert.equal(d.stopEnabled, true);
  // the simulation marks it and sets the project: the next update rebuilds (rebuild flag)
  n.started.push(2);
  assert.equal(d.feed({ project: 2, percent: 0, library: false }, sel, n.rows), true);
  assert.deepEqual(d.rows, [0, 1, 3], 'the own project is not offered');
  assert.equal(d.marked, -1, 'S names the project, which is no row');
  assert.equal(d.stopEnabled, true); assert.equal(d.startEnabled, false);
  assert.equal(d.shown, 2, 'its description stays');
  // progress updates do not rebuild the list, whatever changed meanwhile
  n.progress[0] = 15;
  d.feed({ project: 2, percent: 30, library: false }, sel, n.rows);
  assert.deepEqual(d.rows, [0, 1, 3], 'stale: 0 finished elsewhere is still listed');
  assert.equal(d.feed({ project: 2, percent: 30, library: false }, sel, n.rows), false, 'same data: no update');
  // choosing another row while it runs only shows it
  d.choose(1, sel);
  assert.equal(d.startEnabled, false, 'start stays disabled while a project runs');
  assert.equal(d.shown, 1);
  // stop: the order carries S (here 1, not the project)
  assert.equal(d.stop(sel), 1);
  assert.equal(sel.value, -1); assert.equal(d.startEnabled, true); assert.equal(d.stopEnabled, false);
  n.started.splice(n.started.indexOf(2), 1);
  d.feed({ project: -1, percent: 0, library: false }, sel, n.rows);
  assert.deepEqual(d.rows, [1, 2, 3], 'rebuilt: the stopped invention is offered again');
  assert.equal(d.marked, -1); assert.equal(d.startEnabled, false, 'start waits for a choice');
  assert.equal(d.shown, 1, 'the last description stays shown');
});

test('research dialog: opened with a project running; a finished project; "Forschung beendet"', {}, () => {
  const n = nation();
  n.started.push(1);
  const sel: ResearchSelection = { value: -1 };
  const d = new ResearchDialog();
  d.feed({ project: 1, percent: 40, library: false }, sel, n.rows);
  assert.equal(sel.value, 1, 'S becomes the running project');
  assert.equal(d.stopEnabled, true, 'stop stays enabled');
  assert.equal(d.startEnabled, false);
  // it finishes: no project, the finished one leaves the list, S still names it
  n.progress[1] = 10;
  d.feed({ project: -1, percent: 0, library: false }, sel, n.rows);
  assert.deepEqual(d.rows, [0, 2, 3]);
  assert.equal(d.marked, -1); assert.equal(d.startEnabled, false); assert.equal(d.stopEnabled, false);
  // a project at 100 %: stop disabled, a row can be chosen and started
  const e = new ResearchDialog();
  const s2: ResearchSelection = { value: -1 };
  e.feed({ project: 3, percent: 100, library: false }, s2, n.rows);
  assert.equal(s2.value, -1, 'S is not taken from a project at exactly 100 %');
  assert.equal(e.stopEnabled, false);
  e.choose(0, s2);
  assert.equal(e.startEnabled, true);
});

test('research dialog: the stop quirk (S is program-wide, the dialog and its buttons outlive a change of laboratory)', {}, () => {
  const n = nation();
  const sel: ResearchSelection = { value: -1 };
  // town A researches 0 (started from A's panel: S = 0)
  let d = new ResearchDialog();
  d.feed({ project: -1, percent: 0, library: false }, sel, n.rows);
  d.choose(0, sel); d.start(); n.started.push(0);
  d.feed({ project: 0, percent: 10, library: false }, sel, n.rows);
  // the player selects town B's laboratory (B researches 3): the same dialog object gets B's data
  n.started.push(3);
  d.feed({ project: 3, percent: 50, library: false }, sel, n.rows);
  assert.equal(sel.value, 0, 'S keeps A\'s invention');
  const s = d.stop(sel);
  assert.equal(s, 0, 'the stop order clears the mark of S = A\'s project, the simulation the mark of B\'s');
  n.started.splice(n.started.indexOf(0), 1); n.started.splice(n.started.indexOf(3), 1);
  d.feed({ project: -1, percent: 0, library: false }, sel, n.rows);
  assert.deepEqual(d.rows, [0, 1, 2, 3], 'A\'s running project is offered again');
  // back to A's laboratory: stop stays disabled (sticky), A's own project is chosen and startable
  d.feed({ project: 0, percent: 10, library: false }, sel, n.rows);
  assert.equal(sel.value, 0);
  assert.equal(d.stopEnabled, false, 'sticky');
  assert.equal(d.startEnabled, true, 'start enabled on A\'s own project (the toggle case follows)');
  // a new dialog object (another page in between) starts with both buttons enabled again
  d = new ResearchDialog();
  d.feed({ project: 0, percent: 10, library: false }, sel, n.rows);
  assert.equal(d.stopEnabled, true);
});

// ---------------------------------------------------------------- the simulation

function townOf(w: World, race: number) {
  return w.economy.towns.find(t => t.race === race && t.alive)!;
}

test('marks: a selection marks the invention for the nation, the stop clears the project and the panel selection; old saves', { skip }, () => {
  const { world: w, mission: m } = loadMission('Pimmons.mdb', 0, DATA, false);
  const me = m.humanRace, eco = w.economy, p = eco.players[me]!, t = townOf(w, me);
  const open = p.costs.map((_, i) => i).filter(i => !eco.researched(p, i));
  const [a, b] = open;
  const research = (invention: number, selected?: number) => {
    w.schedule({ type: 'research', player: me, town: t.id, invention, ...(selected !== undefined ? { selected } : {}) }); w.step();
  };
  research(a);
  assert.equal(t.research, a);
  assert.deepEqual(p.started, [a]);
  // the stop quirk in the simulation: the panel's selection b (not the project) is cleared too
  eco.markStarted(p, b, true);
  research(-1, b);
  assert.equal(t.research, -1);
  assert.deepEqual(p.started, [], 'both marks cleared');
  // the toggle case: the panel's start marks its invention even when the town order only cancels
  research(a);
  eco.markStarted(p, a, false);   // as if cleared through another town's stop
  research(a);
  assert.equal(t.research, a, 'the project stays (toggle quirk)');
  assert.equal(t.researchJob, 0, 'no job runs');
  assert.deepEqual(p.started, [a], 'the panel marked it again');
  // the hash covers the marks
  const h = w.hash();
  eco.markStarted(p, b, true);
  assert.notEqual(w.hash(), h);
  eco.markStarted(p, b, false);
  assert.equal(w.hash(), h);
  // a version-29 save (no marks) gets the projects of the living towns
  const old = w.snapshot();
  assert.equal(old.v, SNAPSHOT_VERSION);
  assert.equal(SNAPSHOT_VERSION, 30);
  old.v = 29;
  for (const q of old.economy.players) if (q) delete q.started;
  const tr = w.terrain;
  const r = World.restore({ ...tr, height: tr.height.slice(), cls: tr.cls.slice(), tile: tr.tile.slice() }, old, w.rules, w.weapons);
  assert.deepEqual(r.economy.players[me]!.started, [a]);
  assert.equal(r.hash(), w.hash());
  // and a current save keeps them as they are
  eco.markStarted(p, b, true);
  const cur = World.restore({ ...tr, height: tr.height.slice(), cls: tr.cls.slice(), tile: tr.tile.slice() }, w.snapshot(), w.rules, w.weapons);
  assert.deepEqual(cur.economy.players[me]!.started, [a, b].sort((x, y) => x - y));
});

test('a finished invention can be ordered (a stale list): the first step finishes it again', { skip }, () => {
  const { world: w, mission: m } = loadMission('Pimmons.mdb', 2, DATA, false);
  const me = m.humanRace, eco = w.economy, p = eco.players[me]!, t = townOf(w, me);
  const done = p.costs.findIndex((c, i) => c > 0 && !eco.researched(p, i));
  p.progress[done] = p.costs[done];   // finished meanwhile by another town
  assert.ok(eco.researched(p, done));
  t.researchPct = 50;
  w.schedule({ type: 'research', player: me, town: t.id, invention: done }); w.step();
  assert.equal(t.research, done, 'accepted');
  assert.ok(t.researchJob, 'a research job runs');
  // the first step that can run (money, an active first laboratory) finishes it again
  const lab = w.entities.find(e => e.kind === 1 && e.town === t.id && (e.oid & 0xffff) === 46);
  if (!lab) return;   // no laboratory in this mission: the job runs without a step
  lab.active = true; p.money = 100000; t.researchSpent = 40;
  const acc = t.researchAcc;
  for (let i = 0; i < 31 && t.research === done; i++) w.step();
  assert.equal(t.research, -1, 'finished again by one step');
  assert.ok(t.researchAcc > acc, 'that step is charged');
});

// ---------------------------------------------------------------- the Enhanced Edition (enhanced-edition.md D2)

const EDITIONS = ['classic', 'enhanced'] as const;
const page = (project: number, percent: number, library = false): ResearchPageData => ({ project, percent, library });

test('D2 fix 5: the rows show 4 x cost in the Enhanced Edition, library or not; Classic keeps the 2/3 quirk', {}, () => {
  assert.equal(researchPrice(15, false, 'enhanced'), 60);
  assert.equal(researchPrice(15, true, 'enhanced'), 60);
  assert.equal(researchPrice(10, true, 'enhanced'), 40);
  assert.equal(researchPrice(200, true, 'enhanced'), 800);
  assert.equal(researchPrice(15, true, 'classic'), 40, 'Classic: 4 x cost x 2/3 with a library');
  assert.equal(researchPrice(10, true, 'classic'), 26);
  assert.equal(researchPrice(15, false, 'classic'), 60);
});

test('D2 fix 1 (panel): a change of the shown laboratory\'s town starts the dialog afresh in the Enhanced Edition; Classic keeps S and the sticky buttons', {}, () => {
  const A = 4, B = 7;
  for (const edition of EDITIONS) {
    const n = nation();
    const sel: ResearchSelection = { value: -1 };
    let kept: ResearchDialog | null = null, last = -1;
    const show = (town: number, d: ResearchPageData) => {
      const dlg = kept = researchDialogFor(kept, town, last, sel, edition);
      last = town;
      dlg.feed(d, sel, n.rows);
      return dlg;
    };
    // town A starts 0 from its panel (S = 0)
    const a = show(A, page(-1, 0));
    a.choose(0, sel); assert.equal(a.start(), 0); n.started.push(0);
    assert.equal(show(A, page(0, 10)), a, 'the same town keeps its dialog');
    // the player selects town B's laboratory; B researches 3
    n.started.push(3);
    const b = show(B, page(3, 50));
    if (edition === 'classic') {
      assert.equal(b, a, `${edition}: the dialog object stays`);
      assert.equal(sel.value, 0, `${edition}: S keeps A's invention`);
      assert.equal(b.stop(sel), 0, `${edition}: the stop order carries A's project (the quirk)`);
      n.started.splice(n.started.indexOf(0), 1);   // the simulation clears S's mark too
    } else {
      assert.notEqual(b, a, `${edition}: a new dialog`);
      assert.equal(sel.value, 3, `${edition}: S becomes B's project`);
      assert.equal(b.stopEnabled, true); assert.equal(b.startEnabled, false);
      assert.equal(b.stop(sel), 3, `${edition}: the stop order carries B's own project`);
    }
    n.started.splice(n.started.indexOf(3), 1);
    show(B, page(-1, 0));
    assert.deepEqual(b.rows, edition === 'classic' ? [0, 1, 2, 3] : [1, 2, 3], `${edition}: A's running project is offered only in Classic`);
    // back to A's laboratory
    const a2 = show(A, page(0, 10));
    if (edition === 'classic') {
      assert.equal(a2, b);
      assert.equal(a2.stopEnabled, false, `${edition}: stop sticky disabled`);
      assert.equal(a2.startEnabled, true, `${edition}: start enabled on A's own project (the toggle case)`);
    } else {
      assert.notEqual(a2, b);
      assert.equal(sel.value, 0, `${edition}: S = A's project`);
      assert.equal(a2.stopEnabled, true, `${edition}: A's running project can be stopped`);
      assert.equal(a2.startEnabled, false, `${edition}: no start while it runs`);
    }
    // also across another page: a choice in A (the dialog then dropped) does not follow into B
    const a3 = show(A, page(-1, 0)); n.started.splice(n.started.indexOf(0), 1);
    a3.choose(2, sel);
    kept = null;   // another page was drawn
    const b2 = show(B, page(-1, 0));
    if (edition === 'classic') {
      assert.equal(sel.value, 2); assert.equal(b2.marked, 2); assert.equal(b2.startEnabled, true, `${edition}: A's choice can start in B`);
    } else {
      assert.equal(sel.value, -1); assert.equal(b2.marked, -1); assert.equal(b2.startEnabled, false, `${edition}: nothing chosen in B`);
      assert.equal(b2.shown, -1, `${edition}: no description carried over`);
    }
  }
});

test('D2 fix 1 (panel): an update enables stop while the project runs below 100 % in the Enhanced Edition (A, B, A and the start-press/arrival window); Classic keeps it sticky', {}, () => {
  const A = 4, B = 7;
  for (const edition of EDITIONS) {
    const n = nation();
    const sel: ResearchSelection = { value: -1 };
    let kept: ResearchDialog | null = null, last = -1;
    const show = (town: number, d: ResearchPageData) => {
      const dlg = kept = researchDialogFor(kept, town, last, sel, edition);
      last = town;
      dlg.feed(d, sel, n.rows);
      return dlg;
    };
    // A (no project): choose 1 and press start; the order has not arrived yet (paused game)
    const a = show(A, page(-1, 0));
    a.choose(1, sel);
    assert.equal(a.start(), 1);
    assert.equal(a.stopEnabled, true);
    // meanwhile laboratory B (it researches 3), then back to A, still before the arrival
    n.started.push(3);
    show(B, page(3, 50));
    const a2 = show(A, page(-1, 0));
    assert.equal(a2.stopEnabled, false, `${edition}: no project yet, stop disabled`);
    // the order arrives: A researches 1
    n.started.push(1);
    show(A, page(1, 0));
    if (edition === 'classic') {
      assert.equal(a2.stopEnabled, false, `${edition}: stop sticks disabled on the running project`);
      assert.equal(a2.startEnabled, true, `${edition}: and start is enabled on it (the toggle case follows)`);
      assert.deepEqual(a2.rows, [0, 1, 2], `${edition}: no rebuild, the project still listed`);
    } else {
      assert.equal(a2.stopEnabled, true, `${edition}: the update enables stop`);
      assert.equal(a2.startEnabled, false, `${edition}: start stays disabled`);
      assert.equal(sel.value, 1);
      assert.deepEqual(a2.rows, [0, 2]);
      a2.choose(2, sel);
      assert.equal(a2.startEnabled, false, `${edition}: a choice while it runs only shows it`);
      assert.equal(a2.stop(sel), 2, `${edition}: stop works (the simulation ignores the selection, fix 1)`);
    }
    // the same window through another page in between (a new dialog object for the same town)
    const m = nation();
    const s2: ResearchSelection = { value: -1 };
    const c = researchDialogFor(null, A, -1, s2, edition);
    c.feed(page(-1, 0), s2, m.rows);
    c.choose(0, s2); c.start();
    const c2 = researchDialogFor(null, A, A, s2, edition);   // another page was drawn, then A again
    c2.feed(page(-1, 0), s2, m.rows);
    assert.equal(c2.stopEnabled, false);
    m.started.push(0);
    c2.feed(page(0, 0), s2, m.rows);
    assert.equal(c2.stopEnabled, edition === 'enhanced', `${edition}: stop ${edition === 'enhanced' ? 'enabled at the arrival' : 'sticks disabled'}`);
    assert.equal(c2.startEnabled, edition === 'classic', `${edition}: start ${edition === 'classic' ? 'enabled on the running project' : 'disabled'}`);
    // a project at 100 % ("Forschung beendet") keeps stop disabled in both editions
    c2.feed(page(0, 100), s2, m.rows);
    assert.equal(c2.stopEnabled, false, `${edition}: stop disabled from 100 % on`);
  }
});

test('D2 fix 4 (panel): the list follows the nation\'s marks and finished inventions in the Enhanced Edition; Classic stays stale', {}, () => {
  for (const edition of EDITIONS) {
    //                       0   1   2   3   4
    const costs = [15, 10, 12, 20, 30], progress = [0, 0, 0, 0, 0], started: number[] = [2];
    const rows = () => researchRows(costs, progress, started, [[], [], [], [], [0]]);
    const sel: ResearchSelection = { value: -1 };
    const d = researchDialogFor(null, 1, -1, sel, edition);
    d.feed(page(2, 20), sel, rows);
    assert.deepEqual(d.rows, [0, 1, 3]);
    d.rebuilt = false;
    d.choose(1, sel);   // only shows it while 2 runs
    // another town of the nation finishes 0 (4 opens) and starts 3; this town's data is unchanged
    progress[0] = 15; started.push(3);
    const ran = d.feed(page(2, 20), sel, rows);
    if (edition === 'classic') {
      assert.equal(ran, false, `${edition}: no update`);
      assert.deepEqual(d.rows, [0, 1, 3], `${edition}: 0 finished and 3 started elsewhere still listed, 4 missing`);
      d.feed(page(2, 30), sel, rows);
      assert.deepEqual(d.rows, [0, 1, 3], `${edition}: a progress update does not rebuild either`);
    } else {
      assert.equal(ran, true, `${edition}: the rows changed`);
      assert.deepEqual(d.rows, [1, 4], `${edition}: the current state`);
      assert.equal(d.marked, 1, `${edition}: the chosen row stays marked`);
      assert.equal(d.rebuilt, false, `${edition}: the scroll position is kept`);
      assert.equal(d.startEnabled, false, `${edition}: still no start while 2 runs`);
      assert.equal(d.feed(page(2, 20), sel, rows), false, `${edition}: nothing changed, nothing to do`);
      // 3 is stopped elsewhere: offered again, at its place; the progress update keeps the rows current
      started.splice(started.indexOf(3), 1);
      d.feed(page(2, 30), sel, rows);
      assert.deepEqual(d.rows, [1, 3, 4]);
      assert.equal(d.marked, 1);
    }
  }
});

test('D2 fix 4 (panel): a chosen invention started or finished elsewhere can no longer be ordered in the Enhanced Edition; Classic orders it', {}, () => {
  for (const edition of EDITIONS) {
    const n = nation();
    const sel: ResearchSelection = { value: -1 };
    const d = researchDialogFor(null, 1, -1, sel, edition);
    d.feed(page(-1, 0), sel, n.rows);
    d.choose(1, sel);
    assert.equal(d.startEnabled, true);
    n.progress[1] = 10;   // finished meanwhile by another town
    d.feed(page(-1, 0), sel, n.rows);
    if (edition === 'classic') {
      assert.equal(d.start(), 1, `${edition}: the finished invention is ordered (bought again)`);
    } else {
      assert.deepEqual(d.rows, [0, 2, 3]);
      assert.equal(d.marked, -1); assert.equal(d.startEnabled, false, `${edition}: start withdrawn`);
      assert.equal(d.start(), null);
      // a listed choice works as before; when another town starts it, the order is withdrawn too
      d.choose(2, sel);
      assert.equal(d.startEnabled, true);
      n.started.push(2);
      d.feed(page(-1, 0), sel, n.rows);
      assert.equal(d.startEnabled, false); assert.equal(d.start(), null);
      // and when that town stops it, the still chosen row is offered, marked and startable again
      n.started.splice(n.started.indexOf(2), 1);
      d.feed(page(-1, 0), sel, n.rows);
      assert.equal(d.marked, 2); assert.equal(d.startEnabled, true); assert.equal(d.start(), 2);
    }
  }
});

// ---------------------------------------------------------------- the Enhanced Edition in the simulation

/** Pimmons.mdb 4 in an edition: the human Pimmons (town 0, an active laboratory) and two computer nations; computer players passive */
function missionWorld(edition: Edition) {
  const m = parseMdb(readFileSync(`${DATA}/Pimmons.mdb`)).find(x => x.order === 4)!;
  const pick = CLASS_TILESET.map(name => parseOs(readFileSync(`${DATA}/${name}.os`)).pick);
  const w = new World(generateTerrain(m.seed, m.sizeBits, pick), parseDvm(readFileSync(`${DATA}/${m.mapFile.replace(/\\/g, '/')}`)),
    parseOdb(readFileSync(`${DATA}/dv.odb`)), { ...setupOf(m), ai: false, edition });
  assert.equal(w.edition, edition);
  return { w, me: m.humanRace };
}
const openInventions = (w: World, race: number) => {
  const p = w.economy.players[race]!;
  return p.costs.map((_, i) => i).filter(i => !w.economy.researched(p, i));
};

test('D2 fixes 1 and 2 (simulation): the stop clears only the project\'s mark, a start of the running project changes nothing; Classic keeps both quirks', { skip }, () => {
  for (const edition of EDITIONS) {
    const { w, me } = missionWorld(edition);
    const eco = w.economy, p = eco.players[me]!, t = townOf(w, me);
    const [a, b] = openInventions(w, me);
    const research = (invention: number, selected?: number) => {
      w.schedule({ type: 'research', player: me, town: t.id, invention, ...(selected !== undefined ? { selected } : {}) }); w.step();
    };
    research(a);
    assert.equal(t.research, a);
    assert.ok(eco.researchRunning(t));
    // the stop order carries the panel's selection b, another town's project
    eco.markStarted(p, b, true);
    research(-1, b);
    assert.equal(t.research, -1);
    assert.deepEqual(p.started, edition === 'classic' ? [] : [b], `${edition}: ${edition === 'classic' ? 'both marks cleared (the quirk)' : 'only the project\'s mark cleared'}`);
    eco.markStarted(p, b, false);
    // the toggle: a start for the running project
    research(a);
    const job = t.researchJob;
    assert.ok(eco.researchRunning(t));
    eco.markStarted(p, a, false);   // Classic: as if cleared through another town's stop
    const said = w.events.filter(e => e.mentor === 16).length;
    research(a);
    assert.equal(t.research, a, `${edition}: the project stays`);
    if (edition === 'classic') {
      assert.equal(t.researchJob, 0, `${edition}: the job is cancelled, nothing runs (the stall)`);
      assert.deepEqual(p.started, [a], `${edition}: the panel marked it`);
      assert.equal(w.events.filter(e => e.mentor === 16).length, said + 1, `${edition}: mentor#16 (no research money)`);
    } else {
      assert.equal(t.researchJob, job, `${edition}: the same job runs on`);
      assert.ok(eco.researchRunning(t));
      assert.deepEqual(p.started, [], `${edition}: the order changed nothing, not even a mark`);
      assert.equal(w.events.filter(e => e.mentor === 16).length, said, `${edition}: no advisor line`);
      // without a running job (stalled through the town order itself) the order starts it
      eco.markStarted(p, a, true);
      eco.selectResearch(t, a);
      assert.equal(eco.researchRunning(t), false);
      research(a);
      assert.ok(eco.researchRunning(t), `${edition}: started again`);
      assert.notEqual(t.researchJob, job);
    }
  }
});

test('D2 fix 3 (simulation): a destroyed town releases its project\'s mark in a person\'s nation unless another town researches it; Classic keeps it; computer nations keep theirs', { skip }, () => {
  for (const edition of EDITIONS) {
    const { w, me } = missionWorld(edition);
    const eco = w.economy, p = eco.players[me]!, t1 = townOf(w, me);
    const hall1 = w.get(t1.hall)!;
    const m = w.size - 1, hx = Math.floor(hall1.x / SUB), hy = Math.floor(hall1.y / SUB);
    const town = (dx: number, dy: number) =>
      eco.foundTown(me, 90 + dx, w.spawn({ cls: 1, group: me, type: T.TownHall, owner: -1, x: (hx + dx) & m, y: (hy + dy) & m, z: 0 }));
    const t2 = town(30, 0), t3 = town(0, 30);
    const [a, b] = openInventions(w, me);
    const research = (t: { id: number }, invention: number) => { w.schedule({ type: 'research', player: me, town: t.id, invention }); w.step(); };
    research(t2, a); research(t3, b);
    t1.research = b;   // two towns on one invention (in the original through the stop quirk)
    assert.equal(t2.research, a); assert.equal(t3.research, b);
    assert.deepEqual(p.started, [a, b].sort((x, y) => x - y));
    w.combat.destroyTown(t2);
    assert.equal(t2.alive, false);
    assert.equal(eco.isStarted(p, a), edition === 'classic', `${edition}: the lost town's project ${edition === 'classic' ? 'stays hidden (orphaned mark)' : 'is offered again'}`);
    w.combat.destroyTown(t3);
    assert.equal(eco.isStarted(p, b), true, `${edition}: town 1 still researches it`);
    // a computer nation keeps its marks in both editions
    const ct = w.economy.towns.find(t => t.alive && eco.players[t.race]?.computer)!;
    const cp = eco.players[ct.race]!;
    const ci = openInventions(w, ct.race)[0];
    eco.selectResearch(ct, ci);
    assert.ok(eco.isStarted(cp, ci));
    w.combat.destroyTown(ct);
    assert.equal(eco.isStarted(cp, ci), true, `${edition}: computer nation unchanged`);
  }
});
