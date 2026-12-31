// A game against the bot, in this browser: one side the person's, the other the bot's, which answers
// each of the person's moves from its worker (#lib/bot/bot.ts). The board and its moves are
// LocalGame's, each of the bot's kept with its search's value; this adds whose side is whose, asking
// the bot, and the two endings besides two passes: the bot resigns a game long lost
// (#lib/bot/endgame.ts), and the person may resign any time.
//
// Undo takes the person back to their own last move: it and the bot's answer, or only it while the
// bot is still thinking. Nothing reaches the server.

import type { Aim } from "../board/model";
import { boardOf, isStep, type Board, type Color, type Position } from "../board/rules";
import { verdict } from "../bot/endgame";
import type { Answer, Budget } from "../bot/wire";
import type { GameResult } from "../live/wire";
import { resultForRecord } from "../analysis/sgf";
import { LocalGame, type LocalOptions, type LocalRules } from "./localGame.svelte";

/** What the game needs of the bot: its move on a position, searched within a budget, until the signal says it's not wanted. */
export interface Opponent {
  move(position: Position, budget: Budget, signal: AbortSignal): Promise<Answer>;
}

/** What the bot's search made of a move the bot played: its value for the bot, if it gave one. */
interface Searched {
  readonly value: number | null;
}

export class BotGame {
  readonly person: Color;
  readonly bot: Color;
  /** Whether the bot is working out its move. */
  thinking = $state(false);
  /** Why the bot couldn't make its move, until it's asked again (tryAgain): for the console, not the player. */
  trouble = $state<string | null>(null);
  /** The side that resigned, if one did. */
  resigned = $state<Color | null>(null);

  readonly #game: LocalGame<Searched>;
  readonly #rules: LocalRules;
  readonly #opponent: Opponent;
  readonly #budget: Budget;
  /** The bot's search now, to stop it: an answer to any other is dropped. */
  #asking: AbortController | null = null;

  /** An empty board, the person playing `person`; when that's White, the bot makes the first move at once. */
  constructor(rules: LocalRules, radius: number, komi: number, person: Color, opponent: Opponent, budget: Budget, onMove?: LocalOptions["onMove"]) {
    this.#rules = rules;
    this.#game = new LocalGame<Searched>(rules, radius, komi, { onMove });
    this.#opponent = opponent;
    this.#budget = budget;
    this.person = person;
    this.bot = person === "B" ? "W" : "B";
    this.#askBot();
  }

  get board(): Board {
    return this.#game.board;
  }

  get position(): Position {
    return this.#game.position;
  }

  get finished(): boolean {
    return this.#game.finished || this.resigned !== null;
  }

  /** How the game ended, once it has. */
  get result(): GameResult | null {
    if (this.resigned) return { endedBy: "resignation", winner: this.resigned === "B" ? "W" : "B", margin: null };
    if (!this.#game.finished) return null;
    const { winner, margin } = this.board.analysis;
    return { endedBy: "passes", winner, margin };
  }

  /** Whether the person may move: it's their turn, and the game goes on. */
  /** How many moves have been played, passes too. */
  get movesPlayed(): number {
    return this.#game.played.length;
  }

  /** The board after the first `moves` moves: for going over the game once it's over. */
  boardAfter(moves: number): Board {
    return this.#game.boardAfter(moves);
  }

  /** The game so far as an SGF record, the players named as `names` has them, with how it ended once it has. */
  sgf(names: { readonly B: string; readonly W: string }): string {
    const result = this.result ? resultForRecord(this.result) : undefined;
    return this.#game.sgf({ black: names.B, white: names.W, result });
  }

  get personToMove(): boolean {
    return !this.finished && this.position.toMove === this.person;
  }

  /** Whether the person has a move of their own to take back. */
  get mayUndo(): boolean {
    return !this.finished && this.#game.played.some(({ move }) => move.color === this.person);
  }

  /** Whether passing now would end the game, as the rules say. */
  get passEnds(): boolean {
    return !this.finished && this.#game.passEnds;
  }

  /** Plays the person's stone, on the board its aim already worked out. */
  place(aim: Pick<Aim, "step" | "after">): void {
    if (!this.personToMove) return;
    this.#game.place(aim);
    this.#askBot();
  }

  pass(): void {
    if (!this.personToMove) return;
    this.#game.pass();
    this.#askBot();
  }

  resign(): void {
    if (this.finished) return;
    this.#stopBot();
    this.resigned = this.person;
  }

  /** Takes back the person's own last move, and the bot's answer to it if it has one. */
  undo(): void {
    if (!this.mayUndo) return;
    this.#stopBot();
    this.trouble = null;
    const count = this.#game.played.at(-1)?.move.color === this.person ? 1 : 2;
    for (let k = 0; k < count; k++) this.#game.undo();
  }

  /** Asks the bot again for the move it couldn't make. */
  tryAgain(): void {
    if (this.trouble) this.#askBot();
  }

  /** Stops the bot's search, for good: the game is being left. */
  close(): void {
    this.#stopBot();
  }

  /** Asks the bot for its move, when it's the bot's turn. Its answer is dropped if it's been stopped or asked again meanwhile. */
  #askBot(): void {
    if (this.finished || this.position.toMove !== this.bot) return;
    const asking = new AbortController();
    this.#asking = asking;
    this.thinking = true;
    this.trouble = null;
    const position = this.position;
    this.#opponent.move(position, this.#budget, asking.signal).then(
      (answer) => {
        if (this.#asking !== asking) return;
        this.#asking = null;
        this.thinking = false;
        this.#answer(position, answer);
      },
      (e: unknown) => {
        if (this.#asking !== asking) return;
        this.#asking = null;
        this.thinking = false;
        this.#stuck(e instanceof Error ? e.message : String(e));
      }
    );
  }

  #stopBot(): void {
    this.#asking?.abort();
    this.#asking = null;
    this.thinking = false;
  }

  #stuck(reason: string): void {
    this.trouble = reason;
    console.error(`The bot couldn't move: ${reason}.`);
  }

  /** Plays the bot's answer, or resigns or passes for it as the endgame says. */
  #answer(position: Position, answer: Answer): void {
    const earlier = this.#game.played.filter(({ move }) => move.color === this.bot).map(({ note }) => note?.value ?? null);
    const values = [...earlier, answer.value];
    const decided = verdict(values, position.passes > 0);
    if (decided === "resign") {
      this.resigned = this.bot;
      return;
    }
    if (decided === "play" && answer.point) {
      const step = this.#rules.play(position, { kind: "place", ...answer.point });
      if (!isStep(step)) {
        this.#stuck(`its move was refused (${step.refused})`);
        return;
      }
      this.#game.place({ step, after: boardOf(this.#rules, step.after, step) }, { value: answer.value });
    } else this.#game.pass({ value: answer.value });
  }
}
