// A game two people play at one screen, refereed by the rules running here: nothing reaches the
// server, and a new game, or a refresh, starts over. Either player may take back the last move,
// with nobody to ask, until the game is over.
//
// Kept apart from its page, which only shows it, so it can be tested without a page: the rules are
// passed in, and stood in for in the tests. It keeps every move as played, so a move is taken back
// with the rules' `unplay`, and only the position shown is analysed. A game built on it can keep a
// note with each move, such as what the bot thought of its own (./botGame.svelte.ts), which goes
// when the move is taken back.

import type { Aim } from "../board/model";
import { boardOf, emptyPosition, isStep, passWouldEnd, type Board, type Played, type Position, type Rules, type Step } from "../board/rules";

/** What a game at one screen uses of the rules: to play its moves, take them back, and analyse where they lead. */
export type LocalRules = Pick<Rules, "analyze" | "play" | "unplay">;

/** A move as the game keeps it: as played, with the note it was played with, if any. */
export interface Kept<Note> extends Played {
  readonly note?: Note;
}

export class LocalGame<Note = never> {
  /** The board as it stands: the position, analysed, with the move that led to it. */
  board: Board;
  /** Whether two passes in a row ended it. */
  finished = $state(false);

  /** Every move played, as played: what a move taken back is taken back with. */
  #played = $state.raw<readonly Kept<Note>[]>([]);
  readonly #rules: LocalRules;

  /** An empty board, with stones of this radius and this komi. */
  constructor(rules: LocalRules, radius: number, komi: number) {
    this.#rules = rules;
    this.board = $state.raw(boardOf(rules, emptyPosition(radius, komi)));
  }

  get position(): Position {
    return this.board.position;
  }

  /** Every move played, first to last. */
  get played(): readonly Kept<Note>[] {
    return this.#played;
  }

  /** Whether a move can be taken back: one has been played, and the game goes on. */
  get mayUndo(): boolean {
    return !this.finished && this.#played.length > 0;
  }

  /** Whether passing now would end the game, as the rules say. */
  get passEnds(): boolean {
    return !this.finished && passWouldEnd(this.#rules, this.position);
  }

  /** Plays the stone aimed at, on the board the aim already worked out. */
  place(aim: Pick<Aim, "step" | "after">, note?: Note): void {
    if (this.finished) return;
    this.#advance(aim.step, aim.after, note);
  }

  pass(note?: Note): void {
    if (this.finished) return;
    const step = this.#rules.play(this.position, { kind: "pass" });
    if (isStep(step)) this.#advance(step, boardOf(this.#rules, step.after, step), note);
  }

  /** Takes back the last move: the board steps back to the position before it. */
  undo(): void {
    const last = this.#played.at(-1);
    if (!last || this.finished) return;
    const position = this.#rules.unplay(this.position, last.undo);
    this.#played = this.#played.slice(0, -1);
    this.board = boardOf(this.#rules, position, this.#played.at(-1) ?? null);
  }

  #advance(step: Step, after: Board, note: Note | undefined): void {
    this.#played = [...this.#played, { move: step.move, removed: step.removed, undo: step.undo, note }];
    this.board = after;
    this.finished = step.finished;
  }
}
