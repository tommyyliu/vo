// Aiming for a page: the latest aim, remembered on its board and snapped point, and the exact board
// each aim would leave, memoised on the aim.
//
// Only the latest aim is kept. Each holds a whole board, and the pointer almost never comes back to a
// point it has left; the one repeat that matters is a click or a lifted finger playing the point just
// aimed at. Keeping every aim until the next move held 24 MiB after 300 aims on a 24-stone board.
//
// The board after an aim is always exact, settled shape included, however long that takes: on a
// 182-stone board that holds a page to about 20 frames a second on an M4. Chosen over borrowing
// the current settled shape and filling in the exact one when the pointer rests, which
// was smoother but too jarring.

import { aim, boardModel, type Aim, type BoardModel } from "./model";
import type { Rules } from "./rules";
import type { BoardPointer } from "./tether";

export interface Aimer {
  /** The move aimed at `pointer` on `model`, or null where nothing can be played. */
  at(model: BoardModel, pointer: BoardPointer): Aim | null;
  /** The board `a` would leave. */
  after(a: Aim): BoardModel;
}

export function createAimer(rules: Rules): Aimer {
  let latest: { model: BoardModel; key: string; aim: Aim | null } | null = null;
  const after = new WeakMap<Aim, BoardModel>();
  return {
    at(model, pointer) {
      const tether = pointer.tether;
      if (tether && tether.model !== model) return null;
      // Never fall back to an unrestricted placement if the tether has no room.
      const snapped = tether ? tether.snap(pointer) : rules.snap(model.position, pointer);
      if (!snapped) return null;
      const key = `${snapped.x},${snapped.y}`;
      if (latest?.model !== model || latest.key !== key) latest = { model, key, aim: aim(rules, model, snapped) };
      if (!tether || (latest.aim && tether.survives(latest.aim.after, snapped))) return latest.aim;
      // If this move removed its protection, try the guaranteed range only.
      const fallback = tether.snap(pointer, true);
      if (!fallback || (fallback.x === snapped.x && fallback.y === snapped.y)) return null;
      const move = aim(rules, model, fallback);
      return move && tether.survives(move.after, fallback) ? move : null;
    },
    after(a) {
      let board = after.get(a);
      if (!board) after.set(a, (board = boardModel(a.after)));
      return board;
    },
  };
}
