// A board to try things on: stones of either side in turn, from a start, each move able to be taken
// back, and the start again. Nobody answers and nothing is judged. Two passes end it, as they end a
// game, until the second is taken back.

import type { Aim } from "../board/model";
import { boardOf, isStep, type Board, type Position, type Rules } from "../board/rules";

/** A board as tried to, and whether the move to it ended the game. */
interface Tried {
  readonly board: Board;
  readonly ended: boolean;
}

export class FreePlay {
  /** The board as it stands, and whether it's ended. */
  #now: Tried;
  /** The boards before it, oldest first, to go back to. */
  #before = $state.raw<Tried[]>([]);
  readonly #rules: Rules;
  readonly #start: Position;

  constructor(rules: Rules, start: Position) {
    this.#rules = rules;
    this.#start = start;
    this.#now = $state.raw({ board: boardOf(rules, start), ended: false });
  }

  /** The board as it stands. */
  get board(): Board {
    return this.#now.board;
  }

  /** Whether two passes have ended it: nothing more can be played until one is taken back. */
  get ended(): boolean {
    return this.#now.ended;
  }

  /** Whether anything has been played since the start. */
  get moved(): boolean {
    return this.#before.length > 0;
  }

  /** Plays the stone aimed at, for the side to play, on the board the aim already worked out. */
  place(aim: Pick<Aim, "step" | "after">): void {
    if (!this.ended) this.#moved({ board: aim.after, ended: aim.step.finished });
  }

  pass(): void {
    const step = this.#rules.play(this.board.position, { kind: "pass" });
    if (isStep(step)) this.#moved({ board: boardOf(this.#rules, step.after, step), ended: step.finished });
  }

  /** Takes back the last move. */
  undo(): void {
    const last = this.#before.at(-1);
    if (!last) return;
    this.#now = last;
    this.#before = this.#before.slice(0, -1);
  }

  /** Back to the start. */
  restart(): void {
    this.#now = { board: boardOf(this.#rules, this.#start), ended: false };
    this.#before = [];
  }

  #moved(tried: Tried): void {
    this.#before = [...this.#before, this.#now];
    this.#now = tried;
  }
}
