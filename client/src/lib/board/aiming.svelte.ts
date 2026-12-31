// What every page with a board to play on keeps between the pointer and the board: the move
// aimed, what a press plays, and what to draw for a move aimed but not played. A game online, a
// game at one screen, a game against the bot and an analysis each make one once their rules are
// loaded.
//
// An aim belongs to the position it was aimed on. Once the board shows another, after any move or
// a step through a record, the aim is simply gone: no page has to clear it.

import { createAimer, type Aimer } from "./aimer";
import { aimMarks, boardScene, type Aim, type BoardModel } from "./model";
import { pressed } from "./play";
import type { Position, Rules } from "./rules";
import type { BoardPointer } from "./tether";
import type { AimMarks, BoardScene } from "./scene";

/** A move aimed but not played, as a page shows it. */
export interface AimDrawn {
  /** The board the move would leave, for what's said about it beside the board, such as each side's share. */
  readonly board: BoardModel;
  /** What the board draws: the scene of the board after the move, and what to mark on it. */
  readonly drawing: { readonly after: BoardScene; readonly marks: AimMarks };
}

export class Aiming {
  /** The move the pointer aims at, and the position it aimed on. */
  #aimed = $state.raw<{ readonly on: Position; readonly aim: Aim } | null>(null);
  readonly #aimer: Aimer;

  constructor(rules: Rules) {
    this.#aimer = createAimer(rules);
  }

  /** Aims at `at` on `model`, or at nothing when `at` is null. */
  aimAt(model: BoardModel, at: BoardPointer | null): void {
    const aim = at && this.#aimer.at(model, at);
    this.#aimed = aim ? { on: model.position, aim } : null;
  }

  /** The move aimed at on `model`, drawn: null when nothing is aimed at on it. */
  drawnOn(model: BoardModel): AimDrawn | null {
    const aimed = this.#aimed;
    return aimed && aimed.on === model.position ? this.drawn(model, aimed.aim) : null;
  }

  /** How to show `aim` on `model`: the move aimed at, or another, such as one sent and not yet answered. */
  drawn(model: BoardModel, aim: Aim): AimDrawn {
    const board = this.#aimer.after(aim);
    return { board, drawing: { after: boardScene(board), marks: aimMarks(aim, model, board) } };
  }

  /**
   * A press at `at` on `model`: the move it plays goes to `place`, or why it plays nothing, in words
   * for the player, to `refuse`. Either way, the aim is done with.
   */
  play(model: BoardModel, at: BoardPointer, place: (aim: Aim) => void, refuse: (why: string) => void): void {
    const press = pressed(this.#aimer, model, at);
    this.#aimed = null;
    if ("refusal" in press) refuse(press.refusal);
    else place(press.aim);
  }
}
