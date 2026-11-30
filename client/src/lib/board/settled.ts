// The settled shape, for drawing: where no stone can ever take land from its owner.
//
// Ported from js-app/src/geometry/settled-contour.js, which locates it analytically
// (spec/LEMMAS.md A15-A17). A15 removes the Voronoi partition: the settled set is the
// union over stones of R_s = { x : |x - s| <= dist(x, L) }, L the legal set. A16 makes
// each R_s star-shaped about its stone with a single-valued radial boundary, so a
// two-dimensional level set becomes one scalar equation per direction, and A17 solves
// it in closed form as a minimum over the A6 candidate families. Nothing samples a
// field and nothing iterates to a root.
//
// Presentation only: captures are Rust's verdict. The legal set's corners come from
// Rust (`Analysis.legalVertices`); the point test below is the legal set's definition.
// This is the `vgo` ruleset's shape; `official` needs its own and is not built yet.

import type { Analysis, Point, Position } from "./rules";

// Chord deviation in board units: a quarter pixel on a 720 px board. The engine's
// renderer used 2e-5, a hundredth of a pixel, which made every board half a megabyte.
const TOLERANCE = 3.5e-4;
const BASE_RAYS = 16;
const MAX_DEPTH = 9;
const EXIT_MARGIN = 0.02; // keeps an unbounded direction outside the board
const EDGE_EPSILON = 1e-10;
const COORDINATE_EPSILON = 1e-7;

export type Loop = readonly (readonly [number, number])[];

const BOARD_LOOP: Loop = [
  [-EXIT_MARGIN, -EXIT_MARGIN], [1 + EXIT_MARGIN, -EXIT_MARGIN],
  [1 + EXIT_MARGIN, 1 + EXIT_MARGIN], [-EXIT_MARGIN, 1 + EXIT_MARGIN],
];

/**
 * Whether a stone centre fits at (x, y): inside the inset square and clear of every stone.
 *
 * Stones are bucketed on a grid of cells one diameter wide. A stone that blocks (x, y) is nearer
 * than a diameter on each axis, so it sits in (x, y)'s cell or a neighbouring one; the rest cannot
 * block and are never visited. The predicate is unchanged, only the stones it reads are fewer.
 */
function stoneGrid(position: Position): (x: number, y: number) => boolean {
  const r = position.radius, stones = position.stones;
  const size = 2 * r, cells = Math.max(1, Math.ceil(1 / size));
  const cellOf = (v: number) => Math.min(cells - 1, Math.max(0, Math.floor(v / size)));
  // Compressed buckets: starts[c] .. starts[c + 1] index `members` for cell c.
  const starts = new Int32Array(cells * cells + 1);
  for (const stone of stones) starts[cellOf(stone.y) * cells + cellOf(stone.x) + 1]!++;
  for (let c = 0; c < cells * cells; c++) starts[c + 1]! += starts[c]!;
  const fill = starts.slice(0, -1), xs = new Float64Array(stones.length), ys = new Float64Array(stones.length);
  for (const stone of stones) {
    const k = fill[cellOf(stone.y) * cells + cellOf(stone.x)]!++;
    xs[k] = stone.x; ys[k] = stone.y;
  }
  const minimum = 2 * r - COORDINATE_EPSILON;
  const minimumSquared = minimum * minimum;
  return (x, y) => {
    if (x < r - COORDINATE_EPSILON || x > 1 - r + COORDINATE_EPSILON || y < r - COORDINATE_EPSILON || y > 1 - r + COORDINATE_EPSILON) return false;
    const cx = cellOf(x), cy = cellOf(y);
    for (let gy = Math.max(0, cy - 1); gy <= Math.min(cells - 1, cy + 1); gy++) {
      for (let gx = Math.max(0, cx - 1); gx <= Math.min(cells - 1, cx + 1); gx++) {
        const c = gy * cells + gx;
        for (let k = starts[c]!; k < starts[c + 1]!; k++) {
          const dx = x - xs[k]!, dy = y - ys[k]!;
          if (dx * dx + dy * dy < minimumSquared) return false;
        }
      }
    }
    return true;
  };
}

/**
 * The stones whose ring of radius 2r still has a spot where a stone fits. The A17 candidate a stone
 * offers is a foot on that ring, admitted only if it fits, so a stone whose ring is blocked all the
 * way round never lowers a radius and can be left out of the search with no change to the result.
 *
 * Exact up to rounding, and cautious about it: a ring is only called blocked when the blocked arcs,
 * each trimmed by MARGIN radians, still cover it. Any doubt keeps the stone in the search.
 */
const MARGIN = 1e-7;
function openStones(position: Position): Int32Array {
  const r = position.radius, stones = position.stones, ring = 2 * r;
  const minimum = 2 * r - COORDINATE_EPSILON;
  const open: number[] = [];
  const arcs: [number, number][] = [];
  // Arcs where cos(theta - centre) > c, trimmed; false when the whole ring is blocked.
  const block = (centre: number, c: number): boolean => {
    if (c >= 1) return true;
    if (c <= -1) return false;
    const half = Math.acos(c) - MARGIN;
    if (half > 0) arcs.push([centre - half, centre + half]);
    return true;
  };
  for (let a = 0; a < stones.length; a++) {
    const ax = stones[a]!.x, ay = stones[a]!.y;
    arcs.length = 0;
    let whole = false;
    // The inset square: x >= r - eps fails where cos(theta) < (r - eps - ax) / ring, and so on.
    whole ||= !block(Math.PI, -(r - COORDINATE_EPSILON - ax) / ring);
    whole ||= !block(0, (1 - r + COORDINATE_EPSILON - ax) / ring);
    whole ||= !block(1.5 * Math.PI, -(r - COORDINATE_EPSILON - ay) / ring);
    whole ||= !block(0.5 * Math.PI, (1 - r + COORDINATE_EPSILON - ay) / ring);
    for (let b = 0; b < stones.length && !whole; b++) {
      if (b === a) continue;
      const dx = stones[b]!.x - ax, dy = stones[b]!.y - ay, d = Math.hypot(dx, dy);
      if (d >= ring + minimum || d === 0) continue;
      // |p - b| < minimum on the ring where cos(theta - phi) > (ring^2 + d^2 - minimum^2) / (2 ring d).
      whole = !block(Math.atan2(dy, dx), (ring * ring + d * d - minimum * minimum) / (2 * ring * d));
    }
    if (!whole && !covered(arcs)) open.push(a);
  }
  return Int32Array.from(open);
}

/** Whether arcs (each shorter than a full turn) cover the whole circle. */
function covered(arcs: [number, number][]): boolean {
  if (!arcs.length) return false;
  const turn = 2 * Math.PI;
  const spans: [number, number][] = [];
  for (const [lo, hi] of arcs) {
    const start = ((lo % turn) + turn) % turn, end = start + (hi - lo);
    spans.push([start, Math.min(end, turn)]);
    if (end > turn) spans.push([0, end - turn]);
  }
  spans.sort((p, q) => p[0] - q[0]);
  let reach = 0;
  for (const [lo, hi] of spans) {
    if (lo > reach) return false;
    reach = Math.max(reach, hi);
  }
  return reach >= turn;
}

/**
 * Closed loops whose union (nonzero fill) is the settled region. `legalSetEmpty` must
 * come from the rules: when no stone fits anywhere, every point is settled.
 */
export function settledLoops(position: Position, analysis: Analysis, legalSetEmpty: boolean, tolerance = TOLERANCE): Loop[] {
  if (position.ruleset !== "vgo") throw new Error(`no settled shape for the ${position.ruleset} ruleset yet`);
  const stones = position.stones, count = stones.length;
  if (!count) return [];
  if (legalSetEmpty) return [BOARD_LOOP];

  const r = position.radius;
  const diameter = 2 * r;
  const diameterSquared = diameter * diameter;
  const vertices: readonly Point[] = analysis.legalVertices;
  const fits = stoneGrid(position);

  const stoneX = new Float64Array(count), stoneY = new Float64Array(count);
  stones.forEach((stone, i) => { stoneX[i] = stone.x; stoneY[i] = stone.y; });

  // Per-stone candidate orderings. t_c >= |c - s| / 2 by the triangle inequality (A17),
  // so an ordering by distance permits an exact early stop.
  const open = openStones(position), openCount = open.length;
  const stoneOrder = new Int32Array(openCount), stoneFloor = new Float64Array(openCount);
  const stoneKey = new Float64Array(count), vertexKey = new Float64Array(vertices.length);
  const vertexTotal = vertices.length;
  const vertexOrder = new Int32Array(vertexTotal), vertexFloor = new Float64Array(vertexTotal);

  let originX = 0, originY = 0, capDistance = 0;

  function radius(ux: number, uy: number): number {
    let best = capDistance;

    for (let index = 0; index < openCount; index++) {
      if (stoneFloor[index]! >= best) break;
      const a = stoneOrder[index]!;
      const wx = originX - stoneX[a]!, wy = originY - stoneY[a]!;
      const along = ux * wx + uy * wy;
      const numerator = diameterSquared - (wx * wx + wy * wy);
      for (let branch = 0; branch < 2; branch++) {
        const denominator = 2 * (branch ? along - diameter : along + diameter);
        if (denominator === 0) continue;
        const t = numerator / denominator;
        if (!(t > 0) || t >= best) continue;
        const px = originX + t * ux - stoneX[a]!, py = originY + t * uy - stoneY[a]!;
        const span = Math.hypot(px, py);
        if (span < EDGE_EPSILON) continue;
        if (Math.abs(Math.abs(span - diameter) - t) > EDGE_EPSILON) continue;
        const footX = stoneX[a]! + diameter * px / span;
        const footY = stoneY[a]! + diameter * py / span;
        if (!fits(footX, footY)) continue;
        best = t;
      }
    }

    for (let side = 0; side < 4; side++) {
      const vertical = side < 2;
      const line = side % 2 ? 1 - r : r;
      const component = vertical ? ux : uy;
      const offset = line - (vertical ? originX : originY);
      for (let branch = 0; branch < 2; branch++) {
        const denominator = branch ? component - 1 : component + 1;
        if (denominator === 0) continue;
        const t = offset / denominator;
        if (!(t > 0) || t >= best) continue;
        const reachedX = originX + t * ux, reachedY = originY + t * uy;
        const footX = vertical ? line : reachedX;
        const footY = vertical ? reachedY : line;
        if (Math.abs(Math.hypot(footX - reachedX, footY - reachedY) - t) > EDGE_EPSILON) continue;
        if (!fits(footX, footY)) continue;
        best = t;
      }
    }

    for (let index = 0; index < vertexTotal; index++) {
      if (vertexFloor[index]! >= best) break;
      const vertex = vertices[vertexOrder[index]!]!;
      const gx = vertex.x - originX, gy = vertex.y - originY;
      const along = ux * gx + uy * gy;
      if (!(along > 0)) continue;
      const t = (gx * gx + gy * gy) / (2 * along);
      if (t < best) best = t;
    }
    return best;
  }

  // A16: a convex board is left once, so truncating here loses nothing inside it.
  function exitDistance(ux: number, uy: number): number {
    let t = Infinity;
    if (ux > 0) t = Math.min(t, (1 - originX) / ux);
    else if (ux < 0) t = Math.min(t, -originX / ux);
    if (uy > 0) t = Math.min(t, (1 - originY) / uy);
    else if (uy < 0) t = Math.min(t, -originY / uy);
    return t + EXIT_MARGIN;
  }

  const point = (t: number, ux: number, uy: number): [number, number] => [originX + t * ux, originY + t * uy];

  // Subdivide until the chord sits within tolerance of the true curve, so points
  // concentrate where the boundary bends or runs off the board.
  function flatten(loop: [number, number][], angleA: number, tA: number, ax: number, ay: number,
    angleB: number, tB: number, bx: number, by: number, depth: number): void {
    const middle = 0.5 * (angleA + angleB);
    const ux = Math.cos(middle), uy = Math.sin(middle);
    capDistance = exitDistance(ux, uy);
    const tMiddle = radius(ux, uy);
    const chordX = originX + 0.5 * (tA * ax + tB * bx);
    const chordY = originY + 0.5 * (tA * ay + tB * by);
    const deviation = Math.hypot(originX + tMiddle * ux - chordX, originY + tMiddle * uy - chordY);
    if (depth >= MAX_DEPTH || deviation <= tolerance) {
      loop.push(point(tMiddle, ux, uy), point(tB, bx, by));
      return;
    }
    flatten(loop, angleA, tA, ax, ay, middle, tMiddle, ux, uy, depth + 1);
    flatten(loop, middle, tMiddle, ux, uy, angleB, tB, bx, by, depth + 1);
  }

  const loops: Loop[] = [];
  const angles = new Float64Array(BASE_RAYS + 1), radii = new Float64Array(BASE_RAYS + 1);
  const dirX = new Float64Array(BASE_RAYS + 1), dirY = new Float64Array(BASE_RAYS + 1);

  for (let own = 0; own < count; own++) {
    originX = stoneX[own]!; originY = stoneY[own]!;

    // Distances computed once per origin; the sort compares them (stable, as before).
    for (let a = 0; a < count; a++) stoneKey[a] = Math.hypot(stoneX[a]! - originX, stoneY[a]! - originY);
    vertices.forEach((v, k) => { vertexKey[k] = Math.hypot(v.x - originX, v.y - originY); });
    const sortedStones = Array.from(open).sort((a, b) => stoneKey[a]! - stoneKey[b]!);
    sortedStones.forEach((a, k) => {
      stoneOrder[k] = a;
      stoneFloor[k] = Math.max(0, stoneKey[a]! - diameter) / 2;
    });
    const sortedVertices = Array.from({ length: vertexTotal }, (_, k) => k).sort((a, b) => vertexKey[a]! - vertexKey[b]!);
    sortedVertices.forEach((v, k) => {
      vertexOrder[k] = v;
      vertexFloor[k] = vertexKey[v]! / 2;
    });

    for (let k = 0; k <= BASE_RAYS; k++) {
      const angle = 2 * Math.PI * k / BASE_RAYS;
      const ux = Math.cos(angle), uy = Math.sin(angle);
      angles[k] = angle; dirX[k] = ux; dirY[k] = uy;
      capDistance = exitDistance(ux, uy);
      radii[k] = radius(ux, uy);
    }

    const loop: [number, number][] = [point(radii[0]!, dirX[0]!, dirY[0]!)];
    for (let k = 0; k < BASE_RAYS; k++) {
      flatten(loop, angles[k]!, radii[k]!, dirX[k]!, dirY[k]!, angles[k + 1]!, radii[k + 1]!, dirX[k + 1]!, dirY[k + 1]!, 0);
    }
    loop.pop(); // the closing point repeats the first
    loops.push(loop);
  }
  return loops;
}
