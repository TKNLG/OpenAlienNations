// The research page's dialog (display class 4). Spec: docs/ui/side-panel.md 5.4 "Class 4:
// research". Pure state, no drawing: hud-pages.ts `researchPage` feeds it and draws it.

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

/** the price a row shows: 4 x cost, with an active library 4 x cost x 2/3, truncated (a display quirk) */
export function researchPrice(cost: number, library: boolean): number {
  const v = cost * 4;
  return library ? Math.trunc(v * (2 / 3)) : v;
}

/** the current line: T22 without a project, the name and percent below 100 %, T21 from 100 % on */
export function researchLine(d: ResearchPageData): 'none' | 'running' | 'finished' {
  return d.project < 0 ? 'none' : d.percent < 100 ? 'running' : 'finished';
}

/**
 * One dialog object, built when the research page appears after any other page and kept while
 * research pages follow (also for other laboratories). Its buttons' enabled states persist; an
 * update runs only when the page data differs from the data of the last update.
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
  private dirty = true;
  private last: ResearchPageData | null = null;

  /**
   * The page data of this redraw; the update (steps 1 to 4 of the spec) runs when it differs from
   * the last update's data. `rebuild` lists the rows (`researchRows`) when they are rebuilt.
   * Returns true when an update ran.
   */
  feed(d: ResearchPageData, sel: ResearchSelection, rebuild: () => number[]): boolean {
    const l = this.last;
    if (l && l.project === d.project && l.percent === d.percent && l.library === d.library) return false;
    this.last = { ...d };
    if (d.project < 0 || d.percent >= 100) this.stopEnabled = false;
    this.startEnabled = false;
    if (d.project >= 0 && sel.value < 0 && d.percent !== 100) sel.value = d.project;
    if (this.dirty || d.project < 0) {
      this.dirty = false;
      this.rows = rebuild();
      this.marked = -1;
      this.rebuilt = true;
    }
    if (sel.value >= 0 && this.rows.includes(sel.value)) { this.marked = sel.value; this.choose(sel.value, sel); }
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
