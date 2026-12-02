// The ring walk of the populators' site searches, area searches and cluster placer
// (docs/formats/world-populate.md 2.3): square rings outward around a start cell. Ring h
// (h = 1, 2, ...) starts at its corner (cx+h, cy-h), takes 2h steps each in +y, -x, -y and +x,
// which ends on that corner again (it is visited twice), then one diagonal step leads to the
// corner of ring h + 1. Coordinates wrap after every step.

const DIRS: readonly (readonly [number, number])[] = [[0, 1], [-1, 0], [0, -1], [1, 0]];

/**
 * Walk the rings around (cx, cy), the centre first when `withCentre`, until `visit` returns true.
 * `mask` is the map size - 1 (cells are wrapped with it); `h` is the ring (0 for the centre).
 */
export function ringWalk(cx: number, cy: number, mask: number, withCentre: boolean,
  visit: (x: number, y: number, h: number) => boolean): void {
  if (withCentre && visit(cx & mask, cy & mask, 0)) return;
  for (let h = 1; ; h++) {
    let x = cx + h, y = cy - h;
    if (visit(x & mask, y & mask, h)) return;
    for (const [dx, dy] of DIRS)
      for (let k = 0; k < 2 * h; k++) {
        x += dx; y += dy;
        if (visit(x & mask, y & mask, h)) return;
      }
  }
}

/**
 * Site search (`00449c00`) and area search (`00449840`) with radius `R` and ring scale `s`
 * (2.3): the centre, then the rings in walk order; the first cell that fits is the result. The
 * search ends as soon as the ring counter h x s has reached R, after a failed test and after a
 * passed one. So the rings with h x s < R are walked completely, and the corner of the first
 * ring with h x s >= R is still tested (`fits` runs) but its result is thrown away: that corner
 * is never returned.
 *
 * `cornerWins` is our build's rule before December 2026 (that corner was returned when it fit),
 * kept only to rebuild the terrain of saves made with it (world/free-play.ts).
 */
export function ringSearch(cx: number, cy: number, R: number, s: number, mask: number,
  fits: (x: number, y: number) => boolean, cornerWins = false): [number, number] | null {
  let found: [number, number] | null = null;
  ringWalk(cx, cy, mask, true, (x, y, h) => {
    const ok = fits(x, y);
    if (h > 0 && h * s >= R) { if (ok && cornerWins) found = [x, y]; return true; }
    if (ok) found = [x, y];
    return ok;
  });
  return found;
}
