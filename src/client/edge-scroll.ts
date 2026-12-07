// Edge scrolling when the mouse leaves the full-screen window (docs/ui/side-panel.md 4.2a "Our
// build"). The original runs full screen with the cursor confined to the screen, so pushing the
// mouse against an edge keeps scrolling. A browser in full screen on one of several monitors lets
// the pointer leave, and the window then gets no more pointer positions. We keep the cursor pinned
// where it left: the point on the window's border where the pointer's path crossed it, so the
// usual edge rule goes on scrolling that way until the pointer comes back or the window loses
// focus. Pure functions, display only.

export interface Pt { x: number; y: number }

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * Where the pointer left a W x H window, as a point on its outermost pixel rows and columns
 * (x in 0 or W - 1, or y in 0 or H - 1; both in a corner). `last`: the last position seen inside;
 * `prev`: the one before it (null if none), giving the direction of the movement; `leave`: the
 * position the leave event reported (null if none; it may lie outside the window).
 *
 * In this order: a leave position on or beyond the border is used as it is (clamped into the
 * window); else the movement from `prev` to `last` is followed until it meets the border; else
 * (no movement known) the border nearest to `last` is taken.
 */
export function exitPoint(last: Pt, prev: Pt | null, leave: Pt | null, W: number, H: number): Pt {
  const mx = W - 1, my = H - 1;
  if (leave && (leave.x <= 0 || leave.x >= mx || leave.y <= 0 || leave.y >= my)) {
    return { x: clamp(leave.x, 0, mx), y: clamp(leave.y, 0, my) };
  }
  // the direction: from the last position to the leave position, else from the earlier one to the last
  const moved = !!leave && (leave.x !== last.x || leave.y !== last.y);
  const from = moved ? leave! : last, back = moved ? last : prev;
  if (back) {
    const dx = from.x - back.x, dy = from.y - back.y;
    if (dx || dy) {
      // the smallest t >= 0 at which from + t * (dx, dy) reaches a border line
      let t = Infinity;
      if (dx < 0) t = Math.min(t, (0 - from.x) / dx);
      if (dx > 0) t = Math.min(t, (mx - from.x) / dx);
      if (dy < 0) t = Math.min(t, (0 - from.y) / dy);
      if (dy > 0) t = Math.min(t, (my - from.y) / dy);
      t = Math.max(0, t);
      return snap({ x: from.x + t * dx, y: from.y + t * dy }, mx, my);
    }
  }
  // no direction: the nearest border
  const p = { x: clamp(from.x, 0, mx), y: clamp(from.y, 0, my) };
  const d = [p.x, mx - p.x, p.y, my - p.y], k = d.indexOf(Math.min(...d));
  if (k === 0) p.x = 0; else if (k === 1) p.x = mx; else if (k === 2) p.y = 0; else p.y = my;
  return p;
}

/** a point that reached the border, rounded onto it (floating error must not leave it 1 px short) */
function snap(p: Pt, mx: number, my: number): Pt {
  const x = clamp(p.x, 0, mx), y = clamp(p.y, 0, my);
  const on = (v: number, m: number) => (v < 0.5 ? 0 : v > m - 0.5 ? m : v);
  return { x: on(x, mx), y: on(y, my) };
}
