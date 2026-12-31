// One step of a lesson being played (./lesson.ts): the board as it stands, the player's moves, the
// other side's answers, a moment after each so they're seen to come, and how the step stands.
// Kept apart from its page, which only shows it, so it can be tested without a page.

import type { Aim } from "../board/model";
import { boardOf, isStep, type Board, type Color, type Move, type Played, type Rules } from "../board/rules";
import { playerOf, type LessonStep, type Verdict } from "./lesson";

/** How long the other side takes over its answer, in milliseconds. */
export const ANSWER_MS = 600;

export class LessonPlay {
  /** The board as it stands. */
  board: Board;
  /** How the step stands: done, failed, or being played. */
  verdict = $state.raw<Verdict>(null);
  /** Whether the other side is about to answer. */
  answering = $state(false);

  readonly step: LessonStep;
  readonly #rules: Rules;
  /** The answer on its way, if one is. */
  #timer: ReturnType<typeof setTimeout> | undefined;

  readonly #onMove?: (played: Played) => void;

  constructor(rules: Rules, step: LessonStep, onMove?: (played: Played) => void) {
    this.#onMove = onMove;
    this.#rules = rules;
    this.step = step;
    this.board = $state.raw(boardOf(rules, step.start));
  }

  /** The side the player plays. */
  get you(): Color {
    return playerOf(this.step);
  }

  /** Whether the player can move: it's their turn, and the step isn't over. */
  get yourTurn(): boolean {
    return !this.verdict && !this.answering && this.board.position.toMove === this.you;
  }

  /** Plays the player's stone aimed at, on the board the aim already worked out. */
  place(aim: Pick<Aim, "step" | "after">): void {
    if (!this.yourTurn) return;
    this.#moved(aim.after, aim.step.finished);
  }

  pass(): void {
    if (!this.yourTurn || !this.step.passing) return;
    this.#play({ kind: "pass" });
  }

  /** Back to the board the step starts on. */
  restart(): void {
    this.stop();
    this.board = boardOf(this.#rules, this.step.start);
    this.verdict = null;
  }

  /** Calls off an answer on its way, as the page closes. */
  stop(): void {
    clearTimeout(this.#timer);
    this.answering = false;
  }

  #play(move: Move): void {
    const step = this.#rules.play(this.board.position, move);
    if (isStep(step)) this.#moved(boardOf(this.#rules, step.after, step), step.finished);
  }

  /** The board is now `board`, after either side's move: it's judged, and the other side answers if it's to. */
  #moved(board: Board, ended: boolean): void {
    this.board = board;
    if (board.last) this.#onMove?.(board.last);
    const answer = this.step.answer;
    this.verdict = this.step.judge(board, ended);
    if (this.verdict || ended || !answer || board.position.toMove === this.you) return;
    this.answering = true;
    this.#timer = setTimeout(() => {
      this.answering = false;
      this.#play(answer(this.#rules, this.board));
    }, ANSWER_MS);
  }
}
