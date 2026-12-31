// A game two people play at one screen, refereed by the rules running here: nothing reaches the
// server, and a new game, or a refresh, starts over. Either player may take back the last move,
// with nobody to ask, until the game is over.
//
// With `markDead`, two passes in a row stop play to mark dead stones, as a game online does (see
// server/src/rooms/marking.rs): one person speaks for both sides, so one Accept ends the game,
// scored without the stones marked, and Resume play takes back both passes. Without it, as for a
// game against the bot, which can't judge a marking yet, two passes end the game as it stands.
//
// Kept apart from its page, which only shows it, so it can be tested without a page: the rules are
// passed in, and stood in for in the tests. It keeps every move as played, so a move is taken back
// with the rules' `unplay`, and only the position shown is analysed. A game built on it can keep a
// note with each move, such as what the bot thought of its own (./botGame.svelte.ts), which goes
// when the move is taken back.

import { resultForRecord, writeGame, type GameInfo } from "../analysis/sgf";
import { groupOf, marked, type Marked } from "../board/marking";
import type { Aim } from "../board/model";
import { boardOf, emptyPosition, isStep, passWouldEnd, type Board, type Played, type Position, type Rules, type Step } from "../board/rules";
import type { GameResult } from "../live/wire";

/** What a game at one screen uses of the rules: to play its moves, take them back, and analyse where they lead. */
export type LocalRules = Pick<Rules, "analyze" | "play" | "unplay" | "version">;

/** A move as the game keeps it: as played, with the note it was played with, if any. */
export interface Kept<Note> extends Played {
  readonly note?: Note;
}

export interface LocalOptions {
  readonly onMove?: (played: Played) => void;
  /** Whether two passes stop play to mark dead stones, rather than end the game as it stands. */
  readonly markDead?: boolean;
}

export class LocalGame<Note = never> {
  /** The board as it stands: the position, analysed, with the move that led to it. */
  board: Board;
  /** Whether two passes in a row ended it: at once, or once the marks were accepted. */
  finished = $state(false);
  /** The stones marked dead, by index, while two passes have stopped play to mark them. */
  marking = $state.raw<readonly number[] | null>(null);
  /** The stones agreed dead, once the game is over. */
  dead = $state.raw<readonly number[]>([]);
  /**
   * The board without the stones marked dead, while marking or once over with some agreed: scored
   * without them, and drawn with them crossed. Null otherwise. Worked out only when read.
   */
  readonly marked: Marked | null = $derived.by(() => {
    const dead = this.marking ?? (this.dead.length > 0 ? this.dead : null);
    return dead ? marked(this.#rules, this.board, dead) : null;
  });

  /** Every move played, as played: what a move taken back is taken back with. */
  #played = $state.raw<readonly Kept<Note>[]>([]);
  readonly #rules: LocalRules;
  readonly #markDead: boolean;
  readonly #onMove: LocalOptions["onMove"];

  /** An empty board, with stones of this radius and this komi. */
  constructor(rules: LocalRules, radius: number, komi: number, options: LocalOptions = {}) {
    this.#rules = rules;
    this.#onMove = options.onMove;
    this.#markDead = options.markDead ?? false;
    this.board = $state.raw(boardOf(rules, emptyPosition(radius, komi)));
  }

  get position(): Position {
    return this.board.position;
  }

  /** Every move played, first to last. */
  get played(): readonly Kept<Note>[] {
    return this.#played;
  }

  /** How it ended, once it has: scored without the stones agreed dead. Null while it goes on. */
  get result(): GameResult | null {
    if (!this.finished) return null;
    const { winner, margin } = (this.marked?.board ?? this.board).analysis;
    return { endedBy: "passes", winner, margin };
  }

  /**
   * The game so far as an SGF record: its moves, and once it's over, its result and the stones
   * agreed dead. `info` names the players, if they have names, and may say how it ended otherwise.
   */
  sgf(info: GameInfo = {}): string {
    const { radius, komi, stones } = this.position;
    const moves = this.#played.map(({ move }) => move);
    const result = info.result ?? (this.result ? resultForRecord(this.result) : undefined);
    const dead = this.dead.map((stone) => stones[stone]!);
    return writeGame({ radius, komi, moves }, { ...info, result }, this.#rules.version, dead);
  }

  /** The board after the first `moves` moves, as far as there are: for going over the game once it's over. */
  boardAfter(moves: number): Board {
    const kept = Math.max(0, Math.min(moves, this.#played.length));
    let position = this.position;
    for (let at = this.#played.length - 1; at >= kept; at--) position = this.#rules.unplay(position, this.#played[at]!.undo);
    return kept === this.#played.length ? this.board : boardOf(this.#rules, position, this.#played[kept - 1] ?? null);
  }

  /** Whether a move can be taken back: one has been played, and the game goes on. */
  get mayUndo(): boolean {
    return !this.#over && this.#played.length > 0;
  }

  /** Whether passing now would end the game, or stop play to mark dead stones, as the rules say. */
  get passEnds(): boolean {
    return !this.#over && passWouldEnd(this.#rules, this.position);
  }

  /** Plays the stone aimed at, on the board the aim already worked out. */
  place(aim: Pick<Aim, "step" | "after">, note?: Note): void {
    if (this.#over) return;
    this.#advance(aim.step, aim.after, note);
  }

  pass(note?: Note): void {
    if (this.#over) return;
    const step = this.#rules.play(this.position, { kind: "pass" });
    if (isStep(step)) this.#advance(step, boardOf(this.#rules, step.after, step), note);
  }

  /** Takes back the last move: the board steps back to the position before it. */
  undo(): void {
    const last = this.#played.at(-1);
    if (!last || this.#over) return;
    const position = this.#rules.unplay(this.position, last.undo);
    this.#played = this.#played.slice(0, -1);
    this.board = boardOf(this.#rules, position, this.#played.at(-1) ?? null);
  }

  #advance(step: Step, after: Board, note: Note | undefined): void {
    this.#played = [...this.#played, { move: step.move, removed: step.removed, undo: step.undo, note }];
    this.board = after;
    if (step.finished && this.#markDead) this.marking = [];
    else this.finished = step.finished;
    this.#onMove?.(step);
  }

  /** Marks the group of stone `stone` dead, or alive again if it's marked, while marking. */
  mark(stone: number): void {
    if (!this.marking) return;
    const dead = new Set(this.marking);
    const nowDead = !dead.has(stone);
    for (const member of groupOf(this.board.analysis, stone)) {
      if (nowDead) dead.add(member);
      else dead.delete(member);
    }
    this.marking = [...dead].sort((a, b) => a - b);
  }

  /** Ends the game with the stones marked dead, scored without them. */
  accept(): void {
    if (!this.marking) return;
    this.dead = this.marking;
    this.marking = null;
    this.finished = true;
  }

  /** Leaves marking with both passes taken back, and plays on. */
  resume(): void {
    if (!this.marking) return;
    this.marking = null;
    this.undo();
    this.undo();
  }

  /** Whether no move may be played or taken back: the game is over, or being marked. */
  get #over(): boolean {
    return this.finished || this.marking !== null;
  }
}
