import { connectionRegion, intersections, squared } from "./connection";
import type { BoardModel } from "./model";
import type { Board, Point, Stone } from "./rules";

export interface BoardPointer extends Point {
  readonly tether?: Tether;
}

export type Tether = NonNullable<ReturnType<typeof createTether>>;

type Segment = readonly [Point, Point];
type Sample = { p: Point; inside: boolean };
const mix = (a: Point, b: Point, t: number): Point => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

/** Trace the reachable region once, including disconnected pockets. March
 * across a local grid, bisecting each crossing from the allowed side. The
 * resulting chords guide snapping, but never decide whether a move is safe. */
function outline(anchor: Point, radius: number, limit: number, accepts: (p: Point) => boolean): Segment[] {
  const spacing = radius / 7;
  const steps = Math.ceil(limit / spacing) + 1;
  function axis(origin: number) {
    const values = new Set<number>();
    for (let k = -steps; k <= steps; k++) {
      const v = origin + k * spacing;
      // Include the exact wall so a reach along it isn't lost between rows.
      if (v < radius) values.add(radius - spacing).add(radius);
      else if (v > 1 - radius) values.add(1 - radius).add(1 - radius + spacing);
      else values.add(v);
    }
    return [...values];
  }
  const xs = axis(anchor.x), ys = axis(anchor.y);
  const segments: Segment[] = [];
  let above: Sample[] = [];
  let top: (Point | null)[] = [];
  function crossing(a: Sample, b: Sample) {
    if (a.inside === b.inside) return null;
    let yes = a.inside ? a.p : b.p, no = a.inside ? b.p : a.p;
    for (let k = 0; k < 12; k++) {
      const p = mix(yes, no, 0.5);
      if (accepts(p)) yes = p;
      else no = p;
    }
    return yes;
  }
  for (const y of ys) {
    const row = xs.map((x) => {
      const p = { x, y };
      return { p, inside: accepts(p) };
    });
    const bottom = row.map((v, i) => i ? crossing(row[i - 1]!, v) : null);
    if (above.length) {
      let left = crossing(above[0]!, row[0]!);
      for (let i = 1; i < row.length; i++) {
        const right = crossing(above[i]!, row[i]!);
        const edges = [top[i], right, bottom[i], left].filter((p): p is Point => !!p);
        // In a cell with two diagonally opposite allowed corners, trace each separately.
        if (edges.length === 4 && above[i - 1]!.inside) edges.push(edges.shift()!);
        for (let k = 0; k < edges.length; k += 2) segments.push([edges[k]!, edges[k + 1]!]);
        left = right;
      }
    }
    above = row;
    top = bottom;
  }
  return segments;
}

/** Cache the legal boundary and its board-dependent extensions for this selection. */
export function createTether(model: BoardModel, anchor: Stone) {
  const { radius, stones, toMove } = model.position;
  if (anchor.c !== toMove || !stones.includes(anchor)) return null;
  const diameter = 2 * radius;
  const region = connectionRegion(model.position, anchor);
  const { accepts, guaranteed, limit } = region;
  const boundary = outline(anchor, radius, limit, accepts);
  const corners = model.analysis.legalVertices.filter(accepts);
  intersections(anchor, guaranteed, radius, region.stones, (x, y) => {
    if (accepts({ x, y })) corners.push({ x, y });
  });

  function snap(pointer: Point, basic = false): Point | null {
    const allowed = (p: Point) => (!basic || squared(anchor, p) <= (guaranteed + 1e-10) ** 2) && accepts(p);
    if (allowed(pointer)) return { x: pointer.x, y: pointer.y };
    let best: Point | null = null, cost = Infinity;
    function consider(p: Point, known = false) {
      const d = squared(pointer, p);
      if (d < cost && (known || allowed(p))) {
        best = p;
        cost = d;
      }
    }
    function project(center: Point, r: number) {
      const distance = Math.sqrt(squared(pointer, center));
      consider(distance ? mix(center, pointer, r / distance) : { x: center.x + r, y: center.y });
    }
    // Keep exact projections onto the familiar circle, stones and walls.
    project(anchor, guaranteed);
    for (const s of region.stones) project(s, diameter);
    for (const wall of [radius, 1 - radius]) {
      consider({ x: wall, y: pointer.y });
      consider({ x: pointer.x, y: wall });
    }
    for (const p of corners) consider(p, !basic);
    if (!basic) {
      for (const [a, b] of boundary) {
        consider(a, true);
        consider(b, true);
        const dx = b.x - a.x, dy = b.y - a.y;
        if (!dx && !dy) continue;
        const t = ((pointer.x - a.x) * dx + (pointer.y - a.y) * dy) / (dx * dx + dy * dy);
        if (t > 0 && t < 1) consider(mix(a, b, t));
      }
    }
    return best;
  }

  function survives(after: Board, at: Point) {
    const { position, analysis } = after;
    const a = position.stones.findIndex((s) => squared(s, anchor) === 0);
    const b = position.stones.findIndex((s) => squared(s, at) === 0);
    if (a < 0 || b < 0 || !analysis.cells[a]!.edges.some((e) => e.across === b)) return false;
    if (!after.last?.removed.length || squared(anchor, at) <= guaranteed ** 2) return true;
    // A captured blocker can reopen a cut. Rebuild from the surviving
    // stones, omitting the played stone from its own competitors.
    const others = position.stones.filter((_, i) => i !== b);
    return connectionRegion({ ...position, stones: others }, position.stones[a]!).accepts(at);
  }

  const xy = (p: Point) => `${p.x.toFixed(5)} ${p.y.toFixed(5)}`;
  const path = boundary.map(([a, b]) => `M${xy(a)}L${xy(b)}`).join("");
  return { model, snap, path, survives };
}
