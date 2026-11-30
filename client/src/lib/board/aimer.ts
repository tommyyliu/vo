// Aiming for a page: the latest aim, remembered on its board and snapped point, and the exact board
// each aim would leave, memoised on the aim.
//
// Only the latest aim is kept. Each holds a whole board, and the pointer almost never comes back to a
// point it has left; the one repeat that matters is a click or a lifted finger playing the point just
// aimed at. Keeping every aim until the next move held 24 MiB after 300 aims on a 24-stone board.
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
  let latest: { model: BoardModel; key: string; aim: Aim | null } | null = null;
  const after = new WeakMap<Aim, BoardModel>();
  return {
    at(model, pointer) {
      const snapped = rules.snap(model.position, pointer);
      if (!snapped) return null;
      const key = `${snapped.x},${snapped.y}`;
      if (latest?.model !== model || latest.key !== key) latest = { model, key, aim: aim(rules, model, snapped) };
      return latest.aim;
    },
    after(a) {
      let board = after.get(a);
      if (!board) after.set(a, (board = boardModel(a.step)));
      return board;
    },
  };
}
