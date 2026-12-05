// A lesson: a few boards, each with one idea and something to do that shows it, which the rules
// check. The player plays one side; the other side, if it plays at all, answers each move with a
// move the lesson chose for it.

import { boardOf, isStep, type Board, type Color, type Move, type Point, type Position, type Rules } from "../board/rules";

/** How a step stands: done, failed and how, or still being played. */
export type Verdict = { readonly done: string } | { readonly failed: string } | null;

export interface LessonStep {
  readonly title: string;
  /** The idea it shows, in a sentence or two. */
  readonly idea: string;
  /** What to do. */
  readonly task: string;
  /** The board it starts on, with the player's side to play. */
  readonly start: Position;
  /** Whether the balance beside the board shows each side's land: only where how much each holds matters. */
  readonly balance?: boolean;
  /** Whether the player may pass. */
  readonly passing?: boolean;
  /**
   * The other side's move after each of the player's, if it plays. Without one, the step is judged
   * on the player's first move, and `judge` says done or failed then.
   */
  readonly answer?: (rules: Rules, board: Board) => Move;
  /** How the step stands on `board`, which two passes have ended if `ended`. */
  readonly judge: (board: Board, ended: boolean) => Verdict;
}

/** The side a step's player plays. */
export const playerOf = (step: LessonStep): Color => step.start.toMove;

// ---- For judging and answering ----

/** The index of the stone at `at`, exactly, or -1 when none stands there. */
export function stoneAt(board: Board, at: Point): number {
  return board.position.stones.findIndex((stone) => stone.x === at.x && stone.y === at.y);
}

/** Whether stones stand at both points, in one group. */
export function joined(board: Board, a: Point, b: Point): boolean {
  const i = stoneAt(board, a), j = stoneAt(board, b);
  return i >= 0 && j >= 0 && board.analysis.group[i] === board.analysis.group[j];
}

/** How many groups `side` has. */
export function groupsOf(board: Board, side: Color): number {
  const groups = new Set(board.analysis.group.filter((_, i) => board.position.stones[i]!.c === side));
  return groups.size;
}

/** A stone at `at` for the side to play, if it's legal there and `wanted` of what it leads to; otherwise a pass. */
export function placeIf(rules: Rules, board: Board, at: Point, wanted: (after: Board) => boolean): Move {
  const move: Move = { kind: "place", x: at.x, y: at.y };
  const step = rules.play(board.position, move);
  if (!isStep(step)) return { kind: "pass" };
  return wanted(boardOf(rules, step.after, step)) ? move : { kind: "pass" };
}
