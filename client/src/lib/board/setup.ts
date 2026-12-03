// Setting up a board by hand: putting stones on points and clearing others, as an SGF record can,
// rather than playing to it. A setup isn't a move, so it takes nothing and plays by no rule: the
// position it makes may not be one the rules allow, and whoever uses it asks them (`analyze`'s
// `playable`) before playing on from it.

import type { Color, Point, Position, Stone } from "./rules";

/** What a setup changes: stones put on points, points cleared, and whose turn it is after, if it says. */
export interface SetupEdit {
  /** A stone put where there was one already takes its place. */
  readonly add: readonly Stone[];
  readonly remove: readonly Point[];
  /** Null leaves the turn as it was. */
  readonly toMove: Color | null;
}

/** A point as a key: two points are the same exactly when their keys are. */
export const pointKey = ({ x, y }: Point) => `${x},${y}`;

/** `before`, set up by `edit`. A board set up starts its count of passes again. */
export function applySetup(before: Position, { add, remove, toMove }: SetupEdit): Position {
  const changed = new Set([...add, ...remove].map(pointKey));
  const stones = before.stones.filter((stone) => !changed.has(pointKey(stone))).concat(add);
  return { ...before, stones, toMove: toMove ?? before.toMove, passes: 0 };
}
