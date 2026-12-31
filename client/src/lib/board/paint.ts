// Paint: a board scene and a look in, SVG out, in board units (0 to 1). No DOM, so anything
// that wants a board drawn can share it. Widths are screen pixels at a reference stone size,
// scaled with the stones and converted with the board's on-screen size (`unit`).
// See DESIGN.md for the reasons behind the layer order, stroke scale and corner treatment.

import { side, type FrontStyle, type Look } from "./looks";
import type { AimMarks, BoardScene, Color, Point, Polyline, Stone } from "./scene";

export interface View {
  /** The board's size on screen, in CSS pixels. */
  readonly px: number;
  /** Starts the ids of the SVG elements the board defines. Ids are global to an HTML document, so each board on a page needs its own. */
  readonly id: string;
}

/** The stone radius, in screen px, at which a look's widths are drawn as given: radius 1/18 on a 720 px board. */
const REFERENCE_RADIUS_PX = 40;
/** The least a width shrinks to on small stones, as a share of the width given. */
const SMALLEST = 0.4;
const MAX_FRONT_PX = 4;
const RIGHT_ANGLE_GAP_PX = 2.5;

/**
 * Board units per width-pixel. Widths scale with the stones, so a line keeps its weight against them.
 * The front has its own cap so large stones can keep their full rims and marks.
 */
export function unit(view: View, radius: number): number {
  return Math.max(SMALLEST, Math.min(1, (radius * view.px) / REFERENCE_RADIUS_PX)) / view.px;
}

const f = (n: number) => String(+n.toFixed(5));

function pathData(lines: readonly Polyline[], closed: boolean): string {
  let d = "";
  for (const line of lines) {
    if (line.length < 2) continue;
    d += "M" + f(line[0]![0]) + " " + f(line[0]![1]);
    for (let k = 1; k < line.length; k++) d += "L" + f(line[k]![0]) + " " + f(line[k]![1]);
    if (closed) d += "Z";
  }
  return d;
}

type Vertex = Polyline[number];
type Bend = { p: Vertex; enter: Vertex; leave: Vertex };
const xy = (p: Vertex) => f(p[0]) + " " + f(p[1]);
const distance = (a: Vertex, b: Vertex) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const same = (a: Vertex, b: Vertex) => distance(a, b) < 1e-9;

function frontPathData(lines: readonly Polyline[], inset: number) {
  let d = "", wedges = "";
  const bends: Bend[] = [];
  for (const line of lines) {
    // Voronoi edges can collapse to a point; never divide by their length.
    const points = line.filter((p, k) => k === 0 || !same(p, line[k - 1]!));
    // A run that returns to a junction still has two open ends there.
    const closed = points.length > 2 && same(points[0]!, points[points.length - 1]!) &&
      !lines.some((other) => other !== line && other.length &&
        (same(points[0]!, other[0]!) || same(points[0]!, other[other.length - 1]!)));
    if (closed) points.pop();
    if (points.length < 3 || inset <= 0) {
      d += pathData([points], closed);
      continue;
    }
    const corners = points.map((p, k): Bend => {
      if (!closed && (k === 0 || k === points.length - 1)) return { p, enter: p, leave: p };
      const a = points[(k + points.length - 1) % points.length]!;
      const b = points[(k + 1) % points.length]!;
      const before = distance(a, p), after = distance(b, p);
      // Each corner uses at most half an edge so short segments cannot fold back.
      const cut = Math.min(inset, before / 2, after / 2);
      const enter: Vertex = [p[0] + (a[0] - p[0]) * cut / before, p[1] + (a[1] - p[1]) * cut / before];
      const leave: Vertex = [p[0] + (b[0] - p[0]) * cut / after, p[1] + (b[1] - p[1]) * cut / after];
      return { p, enter, leave };
    });
    d += "M" + xy(corners[0]!.leave);
    for (let k = 1; k < corners.length + Number(closed); k++) {
      const corner = corners[k % corners.length]!;
      const { p, enter, leave } = corner;
      d += "L" + xy(enter);
      if (closed || k < corners.length - 1) {
        bends.push(corner);
        const curve = "Q" + xy(p) + " " + xy(leave);
        d += curve;
        // Close the curve back along the old edges. Even-odd fill swaps ownership
        // inside just this wedge, including when the corner belongs to an island.
        wedges += "M" + xy(enter) + curve + "L" + xy(p) + "Z";
      }
    }
    if (closed) d += "Z";
  }
  return { d, wedges, bends };
}

function frontGeometry(scene: BoardScene, front: FrontStyle, view: View) {
  const width = Math.min(MAX_FRONT_PX / view.px, front.width * unit(view, scene.radius));
  // Two opposing right-angle quadratics retreat by inset / sqrt(2) in total.
  const inset = width > 0 ? Math.SQRT2 * (width + RIGHT_ANGLE_GAP_PX / view.px) : 0;
  return { width, ...frontPathData(scene.front, inset) };
}

/** Board, land in two tones per side. */
export function paintLand(scene: BoardScene, look: Look, view: View, geometry = frontGeometry(scene, look.front, view)): string {
  const id = `vo-${view.id}`;
  let out = `<rect width="1" height="1" fill="${look.board}"/>`;
  const settled = pathData(scene.settled, true);
  // The settled outline is written once and drawn for each side through its cells.
  if (settled) out += `<defs><path id="${id}-settled" d="${settled}" fill-rule="nonzero"/></defs>`;
  for (const c of ["B", "W"] as Color[]) {
    if (!scene.land[c].length) continue;
    const cells = pathData(scene.land[c], true) + geometry.wedges;
    out += `<path d="${cells}" fill-rule="evenodd" fill="${side(look, c).open}"/>`;
    if (settled) {
      out += `<clipPath id="${id}-${c}"><path d="${cells}" clip-rule="evenodd"/></clipPath>`;
      out += `<use href="#${id}-settled" fill="${side(look, c).settled}" clip-path="url(#${id}-${c})"/>`;
    }
  }
  return out;
}

export function paintFront(scene: BoardScene, front: FrontStyle, view: View, geometry = frontGeometry(scene, front, view)): string {
  const { d, width } = geometry;
  if (!d || width <= 0) return "";
  const line = (color: string, weight: number) =>
    `<path d="${d}" fill="none" stroke="${color}" stroke-width="${f(weight)}" stroke-linecap="round" stroke-linejoin="round"/>`;
  return line(front.color, width) + (front.core ? line(front.core.color, front.core.width * unit(view, scene.radius)) : "");
}

function stones(list: readonly Stone[], r: number, look: Look, view: View, opacity = 1): string {
  const w = look.rimWidth * unit(view, r), alpha = opacity < 1 ? ` opacity="${f(opacity)}"` : "";
  let out = "";
  for (const stone of list) {
    const colors = side(look, stone.c);
    // The rim sits inside the stone's edge, so the stone covers exactly its disc.
    out += `<circle cx="${f(stone.x)}" cy="${f(stone.y)}" r="${f(r - w / 2)}" fill="${colors.stone}" stroke="${colors.rim}" stroke-width="${f(w)}"${alpha}/>`;
  }
  return out;
}

export function paintStones(scene: BoardScene, look: Look, view: View): string {
  return stones(scene.stones, scene.radius, look, view);
}

export function paintBoard(scene: BoardScene, look: Look, view: View): string {
  const geometry = frontGeometry(scene, look.front, view);
  return paintLand(scene, look, view, geometry) + paintFront(scene, look.front, view, geometry) +
    paintStones(scene, look, view) + paintDead(scene, look, view);
}

/** Stones marked dead, faded and crossed as a move aimed shows what it would take, in a group of their own. */
export function paintDead(scene: BoardScene, look: Look, view: View): string {
  const dead = scene.dead ?? [];
  if (dead.length === 0) return "";
  let out = stones(dead, scene.radius, look, view, 0.45);
  for (const s of dead) out += cross(s, scene.radius, look, view);
  return `<g class="dead">${out}</g>`;
}

/** A ring on a stone, in that side's mark colour. Chosen over a dot and nothing. */
function ring(stone: Stone, r: number, look: Look, view: View): string {
  return `<circle cx="${f(stone.x)}" cy="${f(stone.y)}" r="${f(0.55 * r)}" fill="none" stroke="${side(look, stone.c).mark}" stroke-width="${f(2 * unit(view, r))}"/>`;
}

/** The ring on the stone just played. */
export function paintLastMove(scene: BoardScene, look: Look, view: View): string {
  return scene.last ? ring(scene.last, scene.radius, look, view) : "";
}

/**
 * The stones the last move removed, drawn whole, for the page to show over the board after it and
 * fade out. Chosen over a lingering dashed outline and vanishing at once. Draw it only when
 * arriving by playing or stepping onto the move; a position reached by a jump shows the board as it
 * stands.
 *
 * The page draws these in an SVG of their own laid over the board's, and fades that element. An
 * animated group inside the board's own SVG left Safari on iOS showing a stale square, the size of a
 * removed stone, cut into the stones beside it for good.
 */
export function paintRemoved(scene: BoardScene, look: Look, view: View): string {
  return stones(scene.removed, scene.radius, look, view);
}

// ---- Aiming ----

/** Split each quadratic at its midpoint. A newly added edge gets just its half
 * of the bend, even if the other half belongs to an unchanged edge. */
function movedPath(lines: readonly Polyline[], bends: readonly Bend[]) {
  const mid = (a: Vertex, b: Vertex): Vertex => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  function half(p: Vertex, toward: Vertex) {
    const bend = bends.find((b) => same(b.p, p));
    if (!bend) return null;
    const { enter, leave } = bend;
    const tangent = distance(enter, toward) < distance(leave, toward) ? enter : leave;
    return { tangent, control: mid(tangent, p), midpoint: mid(mid(enter, p), mid(leave, p)) };
  }
  let d = "";
  for (const line of lines) {
    for (let k = 1; k < line.length; k++) {
      const a = line[k - 1]!, b = line[k]!;
      const start = half(a, b), end = half(b, a);
      if (k === 1) d += "M" + xy(start?.midpoint ?? a);
      if (start) d += "Q" + xy(start.control) + " " + xy(start.tangent);
      d += "L" + xy(end?.tangent ?? b);
      if (end) d += "Q" + xy(end.control) + " " + xy(end.midpoint);
    }
  }
  return d;
}

/** An X on a stone, in that side's mark colour so it reads on either stone. */
function cross(stone: Stone, r: number, look: Look, view: View): string {
  const a = 0.38 * r, u = unit(view, r);
  const d = `M${f(stone.x - a)} ${f(stone.y - a)}L${f(stone.x + a)} ${f(stone.y + a)}M${f(stone.x + a)} ${f(stone.y - a)}L${f(stone.x - a)} ${f(stone.y + a)}`;
  return `<path d="${d}" stroke="${side(look, stone.c).mark}" stroke-width="${f(2.5 * u)}" stroke-linecap="round" fill="none"/>`;
}

/**
 * A move aimed but not played: the whole board as it would stand after the move, a
 * bold dashed line wherever the front would move, the stones it would take faded and crossed, and the
 * new stone as a ghost (crossed too if the rules would take it straight back). `after` is the scene
 * of the board as it would stand after the move; `marks.last` keeps the board's last move ringed.
 */
export function paintAim(after: BoardScene, marks: AimMarks, look: Look, view: View): string {
  const r = after.radius, u = unit(view, r), ink = look.aim.ink;
  const here = (s: Point) => s.x === marks.at.x && s.y === marks.at.y;
  const others = after.stones.filter((s) => !here(s));
  const taken = marks.takes.filter((s) => !here(s));
  const geometry = frontGeometry(after, look.front, view);
  let out = paintLand(after, look, view, geometry) + paintFront(after, look.front, view, geometry);
  const moved = movedPath(marks.frontMoved, geometry.bends);
  if (moved) out += `<path d="${moved}" fill="none" stroke="${ink}" stroke-opacity="0.9" stroke-width="${f(3.5 * u)}" stroke-dasharray="${f(11 * u)} ${f(9 * u)}" stroke-linecap="round" stroke-linejoin="round"/>`;
  out += stones(others, r, look, view) + (marks.last ? ring(marks.last, r, look, view) : "") + stones(taken, r, look, view, 0.45);
  for (const s of taken) out += cross(s, r, look, view);
  const c = marks.color, w = 2 * u;
  out += `<circle cx="${f(marks.at.x)}" cy="${f(marks.at.y)}" r="${f(r - w / 2)}" fill="${side(look, c).stone}" fill-opacity="${f(look.aim.ghost)}" ` +
    `stroke="${ink}" stroke-width="${f(w)}" stroke-dasharray="${f(5 * u)} ${f(4 * u)}"/>`;
  if (marks.takes.some(here)) out += cross({ x: marks.at.x, y: marks.at.y, c }, r, look, view);
  return out;
}
