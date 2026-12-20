// Paint: a board scene and a look in, SVG out, in board units (0 to 1). No DOM, so anything
// that wants a board drawn can share it. Widths are screen pixels at a reference stone size,
// scaled with the stones and converted with the board's on-screen size (`unit`).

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

/**
 * Board units per width-pixel. Widths scale with the stones, so a line keeps its weight against them:
 * a 5 px front at radius 1/18 on a 720 px board draws 2.4 px wide at radius 1/38. Chosen over fixed
 * screen pixels, which made the front twice as heavy against the stones on a big board.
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

/** Round the front's bends without moving its endpoints or exposing the land's sharp corners. */
function frontPathData(lines: readonly Polyline[], inset: number): string {
  let d = "";
  const same = (a: readonly number[], b: readonly number[]) =>
    Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!) < 1e-9;
  for (const line of lines) {
    // Voronoi edges can collapse to a point; never divide by their length.
    const points = line.filter((p, k) => k === 0 || !same(p, line[k - 1]!));
    const closed = points.length > 2 && same(points[0]!, points[points.length - 1]!);
    if (closed) points.pop();
    if (points.length < 3 || inset <= 0) {
      d += pathData([points], closed);
      continue;
    }
    const corners = points.map((p, k) => {
      if (!closed && (k === 0 || k === points.length - 1)) return { p, enter: p, leave: p };
      const a = points[(k + points.length - 1) % points.length]!;
      const b = points[(k + 1) % points.length]!;
      const before = Math.hypot(a[0] - p[0], a[1] - p[1]);
      const after = Math.hypot(b[0] - p[0], b[1] - p[1]);
      // Each corner uses at most half an edge so short segments cannot fold back.
      const cut = Math.min(inset, before / 2, after / 2);
      const enter = [p[0] + (a[0] - p[0]) * cut / before, p[1] + (a[1] - p[1]) * cut / before];
      const leave = [p[0] + (b[0] - p[0]) * cut / after, p[1] + (b[1] - p[1]) * cut / after];
      return { p, enter, leave };
    });
    const xy = (p: readonly number[]) => f(p[0]!) + " " + f(p[1]!);
    d += "M" + xy(corners[0]!.leave);
    for (let k = 1; k < corners.length + Number(closed); k++) {
      const { p, enter, leave } = corners[k % corners.length]!;
      d += "L" + xy(enter);
      if (closed || k < corners.length - 1) d += "Q" + xy(p) + " " + xy(leave);
    }
    if (closed) d += "Z";
  }
  return d;
}

/** Board, land in two tones per side. */
export function paintLand(scene: BoardScene, look: Look, view: View): string {
  const id = `vo-${view.id}`;
  let out = `<rect width="1" height="1" fill="${look.board}"/>`;
  const settled = pathData(scene.settled, true);
  // The settled outline is written once and drawn for each side through its cells.
  if (settled) out += `<defs><path id="${id}-settled" d="${settled}" fill-rule="nonzero"/></defs>`;
  for (const c of ["B", "W"] as Color[]) {
    const cells = pathData(scene.land[c], true);
    if (!cells) continue;
    out += `<path d="${cells}" fill="${side(look, c).open}"/>`;
    if (settled) {
      out += `<clipPath id="${id}-${c}"><path d="${cells}"/></clipPath>`;
      out += `<use href="#${id}-settled" fill="${side(look, c).settled}" clip-path="url(#${id}-${c})"/>`;
    }
  }
  return out;
}

export function paintFront(scene: BoardScene, front: FrontStyle, view: View): string {
  if (front.width <= 0) return "";
  const u = unit(view, scene.radius);
  // At this inset the curve stays within half a stroke of the true territory edge.
  const d = frontPathData(scene.front, front.width * u);
  if (!d) return "";
  const line = (color: string, width: number) =>
    `<path d="${d}" fill="none" stroke="${color}" stroke-width="${f(width * u)}" stroke-linecap="round" stroke-linejoin="round"/>`;
  return line(front.color, front.width) + (front.core ? line(front.core.color, front.core.width) : "");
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
  return paintLand(scene, look, view) + paintFront(scene, look.front, view) + paintStones(scene, look, view) + paintDead(scene, look, view);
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
  let out = paintLand(after, look, view) + paintFront(after, look.front, view);
  const moved = frontPathData(marks.frontMoved, look.front.width * u);
  if (moved) out += `<path d="${moved}" fill="none" stroke="${ink}" stroke-opacity="0.9" stroke-width="${f(3.5 * u)}" stroke-dasharray="${f(11 * u)} ${f(9 * u)}" stroke-linecap="round" stroke-linejoin="round"/>`;
  out += stones(others, r, look, view) + (marks.last ? ring(marks.last, r, look, view) : "") + stones(taken, r, look, view, 0.45);
  for (const s of taken) out += cross(s, r, look, view);
  const c = marks.color, w = 2 * u;
  out += `<circle cx="${f(marks.at.x)}" cy="${f(marks.at.y)}" r="${f(r - w / 2)}" fill="${side(look, c).stone}" fill-opacity="${f(look.aim.ghost)}" ` +
    `stroke="${ink}" stroke-width="${f(w)}" stroke-dasharray="${f(5 * u)} ${f(4 * u)}"/>`;
  if (marks.takes.some(here)) out += cross({ x: marks.at.x, y: marks.at.y, c }, r, look, view);
  return out;
}
