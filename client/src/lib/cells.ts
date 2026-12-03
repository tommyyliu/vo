// A player's cells: a small picture made from their name, a few points in the unit square, each
// owning the land nearest it, some Black's colour and some White's, as a board's land is. The same
// name always gives the same picture, on any device.

import type { Color } from "./board/scene";

export type Vertex = readonly [number, number];

export interface Cell {
  /** The cell's corners in order, in the unit square (x to the right, y down). */
  readonly corners: readonly Vertex[];
  readonly side: Color;
}

/** How many points a picture has. */
const POINTS = 5;
/**
 * How far from the middle a point may be. The picture is drawn round, so a point out in the square's
 * corners would own a cell that's mostly cut off.
 */
const REACH = 0.4;
/** The nearest two points may be, so no cell is a sliver. */
const APART = 0.25;
/** How many places are tried for a point before it settles for the last one tried. */
const TRIES = 30;

/** The name's cells, covering the unit square between them. */
export function cellsOf(name: string): Cell[] {
  const random = randomFrom(hash(name));
  /** A place in the circle of radius REACH round the middle, any part of it as likely as any other. */
  const place = (): Vertex => {
    const [r, angle] = [REACH * Math.sqrt(random()), 2 * Math.PI * random()];
    return [0.5 + r * Math.cos(angle), 0.5 + r * Math.sin(angle)];
  };
  const points: Vertex[] = [];
  for (let i = 0; i < POINTS; i++) {
    let point = place();
    for (let tried = 1; tried < TRIES && points.some((other) => distance(point, other) < APART); tried++) point = place();
    points.push(point);
  }
  // The first two points take one side each, so every picture shows both.
  const sides: Color[] = points.map((_, i) => (i < 2 ? (i === 0 ? "B" : "W") : random() < 0.5 ? "B" : "W"));
  return points.map((point, i) => ({ corners: cellOf(point, points), side: sides[i] }));
}

/** The land of the unit square nearer `point` than any other of `points`. */
export function cellOf(point: Vertex, points: readonly Vertex[]): Vertex[] {
  let corners: Vertex[] = [[0, 0], [1, 0], [1, 1], [0, 1]];
  for (const other of points) {
    if (other !== point) corners = nearerThan(corners, point, other);
  }
  return corners;
}

/**
 * The part of a convex shape nearer `point` than `other`: the shape cut along the line halfway
 * between them, one corner at a time (Sutherland and Hodgman's way).
 */
function nearerThan(corners: readonly Vertex[], point: Vertex, other: Vertex): Vertex[] {
  // A place p is nearer `point` when (other - point) · p <= (|other|² - |point|²) / 2.
  const [dx, dy] = [other[0] - point[0], other[1] - point[1]];
  const limit = (other[0] ** 2 + other[1] ** 2 - point[0] ** 2 - point[1] ** 2) / 2;
  /** How far past the line a place is: 0 or less when it is on `point`'s side. */
  const past = ([x, y]: Vertex) => dx * x + dy * y - limit;

  const kept: Vertex[] = [];
  corners.forEach((corner, i) => {
    const next = corners[(i + 1) % corners.length];
    const [here, there] = [past(corner), past(next)];
    if (here <= 0) kept.push(corner);
    // An edge that crosses the line is cut where it crosses.
    if ((here < 0 && there > 0) || (here > 0 && there < 0)) {
      const t = here / (here - there);
      kept.push([corner[0] + t * (next[0] - corner[0]), corner[1] + t * (next[1] - corner[1])]);
    }
  });
  return kept;
}

function distance(a: Vertex, b: Vertex): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

/** The name as a 32-bit number (FNV-1a over its UTF-16 code units). */
function hash(name: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

/** Numbers from 0 up to 1, the same ones for the same seed (mulberry32). */
function randomFrom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}
