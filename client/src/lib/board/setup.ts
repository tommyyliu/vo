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

/**
 * `edit`, setting up `from`, changed so `point` ends with `stone` on it, or with nothing when
 * `stone` is null. It lists the point only as far as it has to: not at all when `from` had that
 * already, so a stone put on and taken off again leaves no trace.
 */
export function setPoint(edit: SetupEdit, from: Position, point: Point, stone: Stone | null): SetupEdit {
  const key = pointKey(point);
  const add = edit.add.filter((s) => pointKey(s) !== key);
  const remove = edit.remove.filter((p) => pointKey(p) !== key);
  const before = from.stones.find((s) => pointKey(s) === key);
  if (stone) {
    if (before?.c !== stone.c) add.push(stone);
  } else if (before) {
    remove.push({ x: point.x, y: point.y });
  }
  return { add, remove, toMove: edit.toMove };
}

/** `before`, set up by `edit`. A board set up starts its count of passes again. */
export function applySetup(before: Position, { add, remove, toMove }: SetupEdit): Position {
  const changed = new Set([...add, ...remove].map(pointKey));
  const stones = before.stones.filter((stone) => !changed.has(pointKey(stone))).concat(add);
  return { ...before, stones, toMove: toMove ?? before.toMove, passes: 0 };
}
