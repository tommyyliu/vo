// Test a proposed direct connection without playing out possible cuts.
// Distances are in board units. See DESIGN.md for the geometry.

import type { Point, Position } from "./rules";

const EPS = 1e-10;
const MARGIN = 1e-5;
// Pull the cutting limit in by one pixel per 60px stone, independent of zoom.
const reachInset = (radius: number) => 2 * radius / 60;
export const guaranteedReach = (radius: number) => Math.SQRT2 * 2 * radius - MARGIN - reachInset(radius);
export const squared = (a: Point, b: Point) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;

/** Intersections of a circle with the centre inset and stone exclusion
 * circles. For a new stone these are the only new legal-set vertices. */
export function intersections(
  center: Point, size: number, radius: number, stones: readonly Point[],
  visit: (x: number, y: number) => void,
) {
  const diameter = 2 * radius;
  for (const wall of [radius, 1 - radius]) {
    if (Math.abs(wall - center.x) <= size) {
      const dy = Math.sqrt(size ** 2 - (wall - center.x) ** 2);
      visit(wall, center.y + dy);
      visit(wall, center.y - dy);
    }
    if (Math.abs(wall - center.y) <= size) {
      const dx = Math.sqrt(size ** 2 - (wall - center.y) ** 2);
      visit(center.x + dx, wall);
      visit(center.x - dx, wall);
    }
  }
  for (const stone of stones) {
    const d2 = squared(stone, center);
    if (d2 === 0 || d2 > (size + diameter + EPS) ** 2) continue;
    const d = Math.sqrt(d2);
    const ux = (stone.x - center.x) / d, uy = (stone.y - center.y) / d;
    const along = (size ** 2 - diameter ** 2 + d2) / (2 * d);
    const height = Math.sqrt(Math.max(0, size ** 2 - along ** 2));
    const x = center.x + along * ux, y = center.y + along * uy;
    visit(x - height * uy, y + height * ux);
    visit(x + height * uy, y - height * ux);
  }
}

/** Local geometry for placing one more stone beside anchor. */
export function connectionRegion(position: Position, anchor: Point) {
  const { radius } = position;
  const diameter = 2 * radius, guaranteed = guaranteedReach(radius);
  // A board point is at most sqrt(2) radii from its projection onto the
  // centre inset. If every stone is farther than maxRadius, that projection
  // is itself a legal cut. A witness and its possible cutters are thus local.
  const maxRadius = diameter + Math.SQRT2 * radius;
  const limit = 2 * maxRadius;
  const stones = position.stones.filter((s) => squared(anchor, s) <= (limit + diameter + EPS) ** 2);
  const minSquare = (diameter - EPS) ** 2;

  // Give hypothetical cutters extra room at both stones and walls. Keep
  // the player's own placement at the nominal size.
  const cutRadius = radius - MARGIN / 2;
  const cutDiameter = 2 * cutRadius;
  const cutSquare = (cutDiameter - EPS) ** 2;
  function fits(x: number, y: number, cutter = false): boolean {
    const inset = (cutter ? cutRadius : radius) - EPS;
    const min = cutter ? cutSquare : minSquare;
    if (x < inset || x > 1 - inset || y < inset || y > 1 - inset) return false;
    for (const s of stones) if ((x - s.x) ** 2 + (y - s.y) ** 2 < min) return false;
    return true;
  }

  // A narrow pocket may have no vertices at the nominal diameter. Build
  // the relaxed vertices once per selection, including the inset corners.
  const vertices: Point[] = [];
  function addVertex(x: number, y: number) {
    if (squared(anchor, { x, y }) <= (limit + EPS) ** 2 && fits(x, y, true)) vertices.push({ x, y });
  }
  const walls = [cutRadius, 1 - cutRadius];
  for (const x of walls) for (const y of walls) addVertex(x, y);
  stones.forEach((s, i) => intersections(s, cutDiameter, cutRadius, stones.slice(i + 1), addVertex));

  function protectedAt(p: Point, separation: number): boolean {
    if (separation > limit) return false;
    const separation2 = separation ** 2;
    // Parameterise the common bisector as m + t*u. Each competing centre
    // needs to be strictly farther away than the pair. Subtracting squared
    // distances cancels t², leaving one linear bound on t per centre.
    const mx = (anchor.x + p.x) / 2, my = (anchor.y + p.y) / 2;
    const ux = (anchor.y - p.y) / separation, uy = (p.x - anchor.x) / separation;
    let hi = Math.sqrt(maxRadius ** 2 - separation2 / 4), lo = -hi;
    function clip(slope: number, bound: number) {
      if (slope > 0) hi = Math.min(hi, bound / slope);
      else if (slope < 0) lo = Math.max(lo, bound / slope);
      else if (bound < 0) hi = -Infinity;
    }
    clip(ux, 1 - mx);
    clip(-ux, mx);
    clip(uy, 1 - my);
    clip(-uy, my);
    const minimum = separation2 / 4 + 1.5 * diameter * MARGIN;
    function compete(x: number, y: number) {
      const dx = x - mx, dy = y - my;
      clip(2 * (dx * ux + dy * uy), dx * dx + dy * dy - minimum);
    }
    for (const s of stones) {
      if (s !== anchor) compete(s.x, s.y);
      if (hi <= lo) return false;
    }
    for (const v of vertices) {
      if (squared(v, p) >= cutSquare) compete(v.x, v.y);
      if (hi <= lo) return false;
    }
    intersections(p, cutDiameter, cutRadius, stones, (x, y) => {
      if (hi > lo && fits(x, y, true)) compete(x, y);
    });

    // The only remaining possible closest cutter is the projection onto
    // the inset (including the point itself). A radial foot on a smooth
    // exclusion arc would overlap at least one of the pair (DESIGN.md).
    // A legal projection excludes this midpoint and at least half the
    // remaining interval. Reject numerical ties rather than invent an edge.
    const inset = (v: number) => Math.max(cutRadius, Math.min(1 - cutRadius, v));
    while (hi - lo > EPS) {
      const t = (lo + hi) / 2;
      const x = inset(mx + t * ux), y = inset(my + t * uy);
      if (!fits(x, y, true) || (x - p.x) ** 2 + (y - p.y) ** 2 < cutSquare) return true;
      compete(x, y);
    }
    return false;
  }

  function accepts(p: Point): boolean {
    const d2 = squared(p, anchor);
    if (d2 > limit ** 2 || !fits(p.x, p.y)) return false;
    if (d2 <= (guaranteed + EPS) ** 2) return true;

    // Reserve the same radial inset on board-dependent extensions. Only
    // the actual placement has to fit against stones and walls. Test its
    // protection separately since a blocker can create disconnected pockets.
    const d = Math.sqrt(d2), inset = reachInset(radius);
    const beyond = {
      x: p.x + (p.x - anchor.x) * (inset / d),
      y: p.y + (p.y - anchor.y) * (inset / d),
    };
    return protectedAt(beyond, d + inset) && protectedAt(p, d);
  }
  return { accepts, limit, guaranteed, stones };
}
