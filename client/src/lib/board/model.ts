// The board model: everything paint reads, reshaped from the rules door's output.
// It decides nothing; an aim asks the rules what a move would do.

import { isStep, type Analysis, type Board, type Color, type Move, type PlayedMove, type Point, type Position, type Rules, type Stone, type Step } from "./rules";
import type { AimMarks, BoardScene } from "./scene";
import { settledLoops, type Loop } from "./settled";

export type Polyline = readonly (readonly [number, number])[];

export interface BoardModel {
  readonly position: Position;
  readonly analysis: Analysis;
  /** Edges between differently coloured cells, joined into runs. */
  readonly front: readonly Polyline[];
  /** Closed loops whose union (nonzero) is the settled region. */
  readonly settled: readonly Loop[];
  /** Each side's cells, for filling land and clipping the settled shape. */
  readonly land: Readonly<Record<Color, readonly Polyline[]>>;
  readonly last: { readonly move: PlayedMove; readonly removed: readonly Stone[] } | null;
}

const JOIN_TOLERANCE = 1e-9;

/** Chains segments that share an end into polylines, so a stroke runs on across corners. */
export function joinSegments(segments: readonly (readonly [readonly [number, number], readonly [number, number]])[]): Polyline[] {
  const same = (a: readonly [number, number], b: readonly [number, number]) =>
    Math.abs(a[0] - b[0]) <= JOIN_TOLERANCE && Math.abs(a[1] - b[1]) <= JOIN_TOLERANCE;
  const pending = segments.map((s) => [s[0], s[1]] as [readonly [number, number], readonly [number, number]]);
  const lines: Polyline[] = [];
  while (pending.length) {
    const first = pending.pop()!;
    const line: (readonly [number, number])[] = [first[0], first[1]];
    for (let grew = true; grew;) {
      grew = false;
      for (let k = 0; k < pending.length; k++) {
        const [a, b] = pending[k]!;
        const head = line[0]!, tail = line[line.length - 1]!;
        if (same(a, tail)) line.push(b);
        else if (same(b, tail)) line.push(a);
        else if (same(b, head)) line.unshift(a);
        else if (same(a, head)) line.unshift(b);
        else continue;
        pending.splice(k, 1);
        grew = true;
        break;
      }
    }
    lines.push(line);
  }
  return lines;
}

/** Edges whose two stones differ in colour, each once. */
export function frontSegments(position: Position, analysis: Analysis) {
  const out: [readonly [number, number], readonly [number, number]][] = [];
  analysis.cells.forEach((cell, i) => {
    for (const edge of cell.edges) {
      const j = edge.across;
      if (j <= i) continue; // the board's edge (-1), or a pair already taken from the other side
      if (position.stones[i]!.c === position.stones[j]!.c) continue;
      out.push([[edge.a.x, edge.a.y], [edge.b.x, edge.b.y]]);
    }
  });
  return out;
}

/** Each side's land: the cells of its stones. */
export function landOf(position: Position, analysis: Analysis): Record<Color, Polyline[]> {
  const land: Record<Color, Polyline[]> = { B: [], W: [] };
  analysis.cells.forEach((cell, i) => {
    land[position.stones[i]!.c].push(cell.polygon.map((p) => [p.x, p.y] as const));
  });
  return land;
}

export function boardModel(source: Board): BoardModel {
  const isStep = "after" in source;
  const position = isStep ? source.after : source.position;
  const analysis = source.analysis;
  return {
    position,
    analysis,
    front: joinSegments(frontSegments(position, analysis)),
    settled: settledLoops(position, analysis, analysis.legalSetEmpty),
    land: landOf(position, analysis),
    last: isStep ? { move: source.move, removed: source.removed } : null,
  };
}

type Segment = readonly [readonly [number, number], readonly [number, number]];

/** A move aimed but not played: where it would go, what the rules would make of it, and where the front would move. */
export interface Aim {
  /** The snapped centre: where the stone would actually go. */
  readonly at: { readonly x: number; readonly y: number };
  /** The move as the rules would play it. */
  readonly step: Step;
  /** Front after the move that was not front before. */
  readonly frontAdded: readonly Polyline[];
}

/** Two front pieces count as the same line when their ends are this close to it, in board units. */
const COLLINEAR = 1e-9;
/** A piece of a changed front shorter than this is rounding, not a change. */
const MIN_PIECE = 1e-7;

/**
 * The parts of `segments` no segment of `cover` lies along. Front edges lie on bisectors, so an edge that
 * survives a move keeps its line and only its ends move; comparing collinear overlap finds exactly what changed.
 */
export function uncovered(segments: readonly Segment[], cover: readonly Segment[]): Segment[] {
  const out: Segment[] = [];
  for (const [p, q] of segments) {
    const length = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (length < MIN_PIECE) continue;
    const dx = (q[0] - p[0]) / length, dy = (q[1] - p[1]) / length;
    const off = (c: readonly [number, number]) => Math.abs(-dy * (c[0] - p[0]) + dx * (c[1] - p[1]));
    const along = (c: readonly [number, number]) => dx * (c[0] - p[0]) + dy * (c[1] - p[1]);
    const spans: [number, number][] = [];
    for (const [a, b] of cover) {
      if (off(a) > COLLINEAR || off(b) > COLLINEAR) continue;
      const lo = Math.max(0, Math.min(along(a), along(b))), hi = Math.min(length, Math.max(along(a), along(b)));
      if (hi > lo) spans.push([lo, hi]);
    }
    spans.sort((s, t) => s[0] - t[0]);
    let from = 0;
    const piece = (lo: number, hi: number) => {
      if (hi - lo >= MIN_PIECE) out.push([[p[0] + dx * lo, p[1] + dy * lo], [p[0] + dx * hi, p[1] + dy * hi]]);
    };
    for (const [lo, hi] of spans) {
      if (lo > from) piece(from, lo);
      from = Math.max(from, hi);
    }
    piece(from, length);
  }
  return out;
}

function segmentsOf(lines: readonly Polyline[]): Segment[] {
  return lines.flatMap((line) => line.slice(1).map((b, k) => [line[k]!, b] as const));
}

/** The move placed at `at`, a point `rules.snap` gave for `model`, or null if the rules refuse it (the game is over). */
export function aim(rules: Rules, model: BoardModel, at: Point): Aim | null {
  const result = rules.play(model.position, { kind: "place", x: at.x, y: at.y });
  if (!isStep(result)) return null;
  const before = segmentsOf(model.front);
  const after = frontSegments(result.after, result.analysis);
  return { at, step: result, frontAdded: joinSegments(uncovered(after, before)) };
}

// ---- For the painter ----

/** The scene the painter draws for `model`. */
export function boardScene(model: BoardModel): BoardScene {
  const { position, last } = model;
  return {
    radius: position.radius,
    stones: position.stones,
    land: model.land,
    front: model.front,
    settled: model.settled,
    last: standing(last?.move ?? null, model),
    removed: last?.removed ?? [],
  };
}

/**
 * A board drawn small, to glance at: its land and stones, and the last move ringed if its stone
 * still stands. No front or settled shading, which turn to noise at that size.
 */
export function glanceScene(position: Position, analysis: Analysis, last: Move | null): BoardScene {
  const ringed = last?.kind === "place" ? (position.stones.find((s) => s.x === last.x && s.y === last.y) ?? null) : null;
  return {
    radius: position.radius,
    stones: position.stones,
    land: landOf(position, analysis),
    front: [],
    settled: [],
    last: ringed,
    removed: [],
  };
}

/** What to mark for the aimed move `a`, drawn over the scene of the board it would leave, `after`. */
export function aimMarks(a: Aim, before: BoardModel, after: BoardModel): AimMarks {
  return {
    at: a.at,
    color: a.step.move.color,
    takes: a.step.removed,
    frontMoved: a.frontAdded,
    // The board's last move stays ringed while aiming, unless this move would take it.
    last: standing(before.last?.move ?? null, after),
  };
}

/** The stone `move` placed, if `on` still holds it: a stone taken as it landed has nothing to ring. */
function standing(move: PlayedMove | null, on: BoardModel): Stone | null {
  if (move?.kind !== "place") return null;
  const { x, y, color: c } = move;
  return on.position.stones.some((s) => s.x === x && s.y === y) ? { x, y, c } : null;
}
