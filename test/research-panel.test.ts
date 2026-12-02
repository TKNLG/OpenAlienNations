// The research page (docs/ui/side-panel.md 5.4 class 4) and the nation's "started" marks
// (docs/game/economy.md 4.4.1): which inventions the list offers, the price it shows, the
// dialog's sticky buttons, rebuild flag and program-wide selection, the stop quirk; in the
// simulation the marks, the panel's orders, the finished-invention case and old saves.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { ResearchDialog, researchRows, researchPrice, researchLine, type ResearchSelection } from '../src/client/research-panel.ts';
import { World, SNAPSHOT_VERSION } from '../src/engine/world.ts';
import { loadMission, DATA } from './helpers/mission.ts';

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
