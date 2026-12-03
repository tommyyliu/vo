// What every page with a board to play on keeps between the pointer and the board: the move
// aimed, what a press would play, and what to draw for a move aimed but not played. A game online,
// a game at one screen and an analysis each make one once their rules are loaded.

import { createAimer, type Aimer } from "./aimer";
import { aimMarks, boardScene, type Aim, type BoardModel } from "./model";
import { pressed } from "./play";
import type { Point, Rules } from "./rules";
import type { AimMarks, BoardScene } from "./scene";

/** A move aimed but not played, as a page shows it. */
export interface AimDrawn {
  /** The board the move would leave, for what's said about it beside the board, such as each side's share. */
  readonly board: BoardModel;
  /** What the board draws: the scene of the board after the move, and what to mark on it. */
  readonly drawing: { readonly after: BoardScene; readonly marks: AimMarks };
}

export class Aiming {
  /** The move the pointer aims at, or null when it aims at nothing. */
  aimed = $state.raw<Aim | null>(null);
  readonly #aimer: Aimer;

  constructor(rules: Rules) {
    this.#aimer = createAimer(rules);
  }

  /** Aims at `at` on `model`, or at nothing when `at` is null. */
  aimAt(model: BoardModel, at: Point | null): void {
    this.aimed = at && this.#aimer.at(model, at);
  }

  clear(): void {
    this.aimed = null;
  }

  /** The move a press at `at` would play on `model`, or why it plays nothing, in words for the player. */
  press(model: BoardModel, at: Point): { aim: Aim } | { refusal: string } {
    return pressed(this.#aimer, model, at);
  }

  /** How to show `aim` on `model`: the move aimed at, or another, such as one sent and not yet answered. */
  drawn(model: BoardModel, aim: Aim): AimDrawn {
    const board = this.#aimer.after(aim);
    return { board, drawing: { after: boardScene(board), marks: aimMarks(aim, model, board) } };
  }
}
