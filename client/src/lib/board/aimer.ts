// Aiming for a page: aims memoised per board on the snapped point, and the exact board each aim
// would leave, memoised on the aim.
//
// The board after an aim is always exact, settled shape included, however long that takes: on a
// 182-stone board that holds a page to about 20 frames a second on an M4. Decided at review 4 over
// borrowing the current settled shape and filling in the exact one when the pointer rests, which
// was smoother but too jarring.

import { aim, boardModel, type Aim, type BoardModel } from "./model";
import type { Point, Rules } from "./rules";

export interface Aimer {
  /** The move aimed at `pointer` on `model`, or null where nothing can be played. */
  at(model: BoardModel, pointer: Point): Aim | null;
  /** The board `a` would leave. */
  after(a: Aim): BoardModel;
}

export function createAimer(rules: Rules): Aimer {
  const aims = new WeakMap<BoardModel, Map<string, Aim | null>>();
  const after = new WeakMap<Aim, BoardModel>();
  return {
    at(model, pointer) {
      const snapped = rules.snap(model.position, pointer);
      if (!snapped) return null;
      let memo = aims.get(model);
      if (!memo) aims.set(model, (memo = new Map()));
      const key = `${snapped.x},${snapped.y}`;
      if (!memo.has(key)) memo.set(key, aim(rules, model, snapped));
      return memo.get(key)!;
    },
    after(a) {
      let board = after.get(a);
      if (!board) after.set(a, (board = boardModel(a.step)));
      return board;
    },
  };
}
