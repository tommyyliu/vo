// Marking dead stones, once both players have passed: what a page needs of the board for it. A tap
// marks the whole group of the stone under it (`stoneAt`, `groupOf`), and the board is scored and
// drawn without the stones marked (`withoutStones`), their land going to the stones now nearest, as
// the server scores it (rules::Analysis::without). Marked stones are drawn on top, faded and
// crossed, so the board shows the count it would end with. Stones are named by their index in the
// position's stones, as the server names them. See server/src/rooms/marking.rs.

import { boardModel, boardScene, glanceScene } from "./model";
import { boardOf, type Analysis, type Board, type Move, type Point, type Position, type Rules } from "./rules";
import type { BoardScene } from "./scene";

/** `position` with the stones at these indices taken off. */
export function withoutStones(position: Position, dead: readonly number[]): Position {
  if (dead.length === 0) return position;
  const gone = new Set(dead);
  return { ...position, stones: position.stones.filter((_, index) => !gone.has(index)) };
}

/** Every stone in the group of stone `stone`, in order: the stones of one colour on one unbroken patch of land. */
export function groupOf(analysis: Analysis, stone: number): number[] {
  const group = analysis.group[stone];
  if (group === undefined) return [];
  const members: number[] = [];
  analysis.group.forEach((other, index) => {
    if (other === group) members.push(index);
  });
  return members;
}

/** The stone a press at `at` is on, by its index, or null when it's on none. */
export function stoneAt(position: Position, at: Point): number | null {
  let nearest: number | null = null;
  let distance = position.radius;
  position.stones.forEach((stone, index) => {
    const d = Math.hypot(stone.x - at.x, stone.y - at.y);
    if (d <= distance) {
      distance = d;
      nearest = index;
    }
  });
  return nearest;
}

/** A board with stones marked dead: scored without them, and drawn with them faded and crossed. */
export interface Marked {
  /** The board without the stones marked: what its score would be. */
  readonly board: Board;
  readonly scene: BoardScene;
}

/** `board` with the stones at `dead` marked dead. */
export function marked(rules: Pick<Rules, "analyze">, board: Board, dead: readonly number[]): Marked {
  const gone = new Set(dead);
  const without = boardOf(rules, withoutStones(board.position, dead));
  const scene = boardScene(boardModel(without));
  return {
    board: without,
    scene: { ...scene, dead: board.position.stones.filter((_, index) => gone.has(index)) },
  };
}

/**
 * A board drawn small, to glance at (`glanceScene`), with the stones at `dead` marked dead: its land
 * worked out without them, and they drawn crossed. As Watch draws a game being marked, or one that
 * ended with stones agreed dead.
 */
export function glanceOf(rules: Pick<Rules, "analyze">, position: Position, last: Move | null, dead: readonly number[] = []): BoardScene {
  const kept = withoutStones(position, dead);
  const scene = glanceScene(kept, rules.analyze(kept), last);
  if (dead.length === 0) return scene;
  const gone = new Set(dead);
  return { ...scene, dead: position.stones.filter((_, index) => gone.has(index)) };
}
