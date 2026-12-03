// The research page's dialog (display class 4). Spec: docs/ui/side-panel.md 5.4 "Class 4:
// research". Pure state, no drawing: hud-pages.ts `researchPage` feeds it and draws it. The
// Enhanced Edition's fixes (docs/game/enhanced-edition.md D2): a fresh dialog for every change of
// the shown laboratory's town (`researchDialogFor`), a list that follows the nation's state
// (`ResearchDialog` built with `enhanced`), the real price (`researchPrice`).

import type { Edition } from '../engine/world.ts';

/** the page data of the shown laboratory's town */
export interface ResearchPageData {
  /** the town's project, -1 none */
  project: number;
  /** trunc(progress x 100 / cost) of the project, 0 without one */
  percent: number;
  /** the town's first library is active */
  library: boolean;
}

/** the panel's selection S: one value for the whole program (survives pages, laboratories, towns) */
export interface ResearchSelection { value: number }

/**
 * The inventions the list offers, in index order: not started, not finished, and every
 * prerequisite finished (a prerequisite that is only started does not count; one outside the
 * table fails).
 */
export function researchRows(costs: readonly number[], progress: readonly number[], started: readonly number[] | undefined,
  prerequisites: readonly (readonly number[])[]): number[] {
  const done = (i: number) => costs[i] !== undefined && progress[i] >= costs[i];
  const rows: number[] = [];
  for (let i = 0; i < costs.length; i++) {
    if (started?.includes(i) || done(i)) continue;
    if ((prerequisites[i] ?? []).every(done)) rows.push(i);
  }
  return rows;
}

/**
 * The price a row shows: 4 x cost, with an active library 4 x cost x 2/3, truncated (a display
 * quirk). The Enhanced Edition shows the real price, 4 x cost, either way (enhanced-edition.md D2
 * fix 5).
 */
export function researchPrice(cost: number, library: boolean, edition?: Edition): number {
  const v = cost * 4;
  return library && edition !== 'enhanced' ? Math.trunc(v * (2 / 3)) : v;
}

/** the current line: T22 without a project, the name and percent below 100 %, T21 from 100 % on */
export function researchLine(d: ResearchPageData): 'none' | 'running' | 'finished' {
  return d.project < 0 ? 'none' : d.percent < 100 ? 'running' : 'finished';
}

/**
 * The dialog object for a research page of `town`: the kept one, or a new one when there is none
 * (the research page appears after another page). The Enhanced Edition starts afresh whenever
 * `town` differs from `lastTown`, the town of the previous research page, also across other pages
 * in between (enhanced-edition.md D2 fix 1): a new dialog and S := -1, as if the page had just been
 * opened, so the update makes S the town's project (or none) and a selection made in one town
 * never acts on another. The caller then stores `town` as the last town.
 */
export function researchDialogFor(kept: ResearchDialog | null, town: number, lastTown: number, sel: ResearchSelection,
  edition?: Edition): ResearchDialog {
  const enhanced = edition === 'enhanced';
  if (enhanced && town !== lastTown) { sel.value = -1; return new ResearchDialog(true); }
  return kept ?? new ResearchDialog(enhanced);
}

/**
 * One dialog object, built when the research page appears after any other page and kept while
 * research pages follow (also for other laboratories). Its buttons' enabled states persist; an
 * update runs only when the page data differs from the data of the last update.
 *
 * Built with `enhanced` (enhanced-edition.md D2 fix 4), the list follows the nation's state: every
 * update takes the current rows, and between updates the rows are compared at every feed and
 * replaced when the nation's marks or finished inventions changed them. The chosen row stays
 * marked while it is listed; a start order whose invention has left the list is withdrawn (start
 * disabled), so nothing started or finished elsewhere can be ordered. The scroll position resets
 * only where the original rebuilds (`rebuilt`). Every update also enables stop while the town's
 * project runs below 100 % (D2 fix 1), so stop never sticks disabled on a running project.
 */
export class ResearchDialog {
  /** the list's rows (invention indices) as of the last rebuild */
  rows: number[] = [];
  /** the row marked in the list box, -1 none */
  marked = -1;
  /** the invention whose description is shown, -1 none (kept until another is chosen) */
  shown = -1;
  startEnabled = true;
  stopEnabled = true;
  /** the invention the start button orders (set by a choice) */
  startOrder = -1;
  /** a rebuild just happened (the list box is new: its scroll position starts at the top) */
  rebuilt = false;
  /** Enhanced Edition: the list follows the nation's state (enhanced-edition.md D2 fix 4) */
  readonly enhanced: boolean;
  private dirty = true;
  private last: ResearchPageData | null = null;

  constructor(enhanced = false) { this.enhanced = enhanced; }

  /**
   * The page data of this redraw; the update (steps 1 to 4 of the spec) runs when it differs from
   * the last update's data. `rebuild` lists the rows (`researchRows`) when they are rebuilt.
   * Returns true when an update ran (Enhanced: or the rows changed).
   */
  feed(d: ResearchPageData, sel: ResearchSelection, rebuild: () => number[]): boolean {
    const l = this.last;
    if (l && l.project === d.project && l.percent === d.percent && l.library === d.library) return this.enhanced && this.follow(rebuild(), sel);
    this.last = { ...d };
    if (d.project < 0 || d.percent >= 100) this.stopEnabled = false;
    // Enhanced (enhanced-edition.md D2 fix 1): stop is enabled at every update while the project
    // runs below 100 % (the original only ever disables it here)
    else if (this.enhanced) this.stopEnabled = true;
    this.startEnabled = false;
    if (d.project >= 0 && sel.value < 0 && d.percent !== 100) sel.value = d.project;
    if (this.dirty || d.project < 0) {
      this.dirty = false;
      this.rows = rebuild();
      this.marked = -1;
      this.rebuilt = true;
    } else if (this.enhanced) {
      // the current rows at every update, without the original's rebuild (scroll position kept)
      this.rows = rebuild();
      this.marked = -1;
    }
    if (sel.value >= 0 && this.rows.includes(sel.value)) { this.marked = sel.value; this.choose(sel.value, sel); }
    return true;
  }

  /** Enhanced, between updates: take the current rows when they differ from the shown ones */
  private follow(rows: number[], sel: ResearchSelection): boolean {
    if (rows.length === this.rows.length && rows.every((r, i) => r === this.rows[i])) return false;
    this.rows = rows;
    if (sel.value >= 0 && rows.includes(sel.value)) { this.marked = sel.value; this.choose(sel.value, sel); }
    else {
      this.marked = -1;
      if (this.startEnabled && !rows.includes(this.startOrder)) this.startEnabled = false;
    }
    return true;
  }

  /** a row is chosen (a click, or the update's step 4) */
  choose(i: number, sel: ResearchSelection): void {
    sel.value = i;
    this.marked = i;
    if (!this.stopEnabled) { this.startOrder = i; this.startEnabled = true; }
    this.shown = i;
  }

  /** the start button: the invention to order (its mark is set by the order), or null when disabled */
  start(): number | null {
    if (!this.startEnabled) return null;
    this.stopEnabled = true;
    this.startEnabled = false;
    this.dirty = true;
    return this.startOrder;
  }

  /** the stop button: the selection whose mark the stop order clears too (-1 none), or null when disabled */
  stop(sel: ResearchSelection): number | null {
    if (!this.stopEnabled) return null;
    const s = sel.value;
    this.startEnabled = true;
    this.stopEnabled = false;
    sel.value = -1;
    this.dirty = true;
    return s;
  }
}
