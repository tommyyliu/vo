// A game against the bot, with its rules stood in for (by ../board/standInRules.ts) and the bot too:
// each move it's asked for waits until the test answers it. See ./botGame.svelte.ts.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { boardOf, isStep, type Color, type Move, type Position } from "../board/rules";
import { standInRules } from "../board/standInRules";
import { RESIGN_AFTER_MOVES } from "../bot/endgame";
import { LEVELS } from "../bot/levels";
import type { Answer } from "../bot/wire";
import { BotGame, type Opponent } from "./botGame.svelte";
import type { LocalRules } from "./localGame.svelte";

const REFUSED_X = 0.99;
const stand = standInRules(REFUSED_X);
// The stand-in never ends a game; these rules end it on a second pass in a row, as Vo's do.
const rules: LocalRules = {
  ...stand,
  play: (position, move) => {
    const step = stand.play(position, move);
    return isStep(step) ? { ...step, finished: move.kind === "pass" && position.passes > 0 } : step;
  },
};
const PASS: Move = { kind: "pass" };

/** A move the bot is asked for, which waits for the test to answer it. */
interface Asked {
  readonly position: Position;
  readonly signal: AbortSignal;
  answer(answer: Answer): void;
  fail(message: string): void;
}

/** A game with the person on `person`, and the moves the bot has been asked for. */
function setUp(person: Color) {
  const asked: Asked[] = [];
  const opponent: Opponent = {
    move: (position, _, signal) =>
      new Promise((resolve, reject) => asked.push({ position, signal, answer: resolve, fail: (message) => reject(new Error(message)) })),
  };
  const game = new BotGame(rules, 1 / 18, 0.09, person, opponent, LEVELS.easy);
  return { game, asked };
}

/** Plays the person's `move`, as the page would. */
function personPlays(game: BotGame, move: Move): void {
  if (move.kind === "pass") return game.pass();
  const step = rules.play(game.position, move);
  if (!isStep(step)) throw new Error("a test's moves are legal");
  game.place({ step, after: boardOf(rules, step.after, step) });
}

/** Lets the bot's answer reach the game. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

const at = (x: number): Move => ({ kind: "place", x, y: 0.5 });
const stone = (x: number, value: number | null = 0): Answer => ({ point: { x, y: 0.5 }, value });

describe("BotGame", () => {
  // A bot that couldn't move says why in the console.
  let logged: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    logged = vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    logged.mockRestore();
  });

  it("waits for the person's move when they have Black, and then asks the bot", async () => {
    const { game, asked } = setUp("B");
    expect([game.personToMove, game.thinking, asked.length]).toEqual([true, false, 0]);
    personPlays(game, at(0.1));
    expect([game.personToMove, game.thinking, asked.length]).toEqual([false, true, 1]);
    expect(asked[0].position.stones).toHaveLength(1);
    asked[0].answer(stone(0.2));
    await settle();
    expect(game.position.stones.map((s) => [s.x, s.c])).toEqual([[0.1, "B"], [0.2, "W"]]);
    expect([game.personToMove, game.thinking]).toEqual([true, false]);
  });

  it("asks the bot for the first move at once when the person has White", () => {
    const { game, asked } = setUp("W");
    expect([game.personToMove, game.thinking, asked.length]).toEqual([false, true, 1]);
  });

  it("plays the bot's pass, and two passes end the game", async () => {
    const { game, asked } = setUp("B");
    personPlays(game, PASS);
    asked[0].answer({ point: null, value: 0.3 });
    await settle();
    expect(game.finished).toBe(true);
    expect(game.result?.endedBy).toBe("passes");
  });

  it("passes for a losing bot once the person has passed, though its search chose a stone", async () => {
    const { game, asked } = setUp("B");
    personPlays(game, PASS);
    asked[0].answer(stone(0.2, -0.99));
    await settle();
    expect(game.finished).toBe(true);
    expect(game.position.stones).toEqual([]);
  });

  it("resigns for the bot after a long run of hopeless moves", async () => {
    const { game, asked } = setUp("B");
    for (let k = 0; k < RESIGN_AFTER_MOVES; k++) {
      personPlays(game, at(k / 100));
      asked[k].answer(stone(0.5 + k / 100, -1));
      await settle();
    }
    expect(game.result).toEqual({ endedBy: "resignation", winner: "B", margin: null });
    expect(game.personToMove).toBe(false);
  });

  it("lets the person resign, and drops the bot's answer then", async () => {
    const { game, asked } = setUp("W");
    game.resign();
    expect(asked[0].signal.aborted).toBe(true);
    expect(game.result).toEqual({ endedBy: "resignation", winner: "B", margin: null });
    asked[0].answer(stone(0.2));
    await settle();
    expect(game.position.stones).toEqual([]);
  });

  it("takes back the person's move and the bot's answer together", async () => {
    const { game, asked } = setUp("B");
    expect(game.mayUndo).toBe(false);
    personPlays(game, at(0.1));
    asked[0].answer(stone(0.2));
    await settle();
    personPlays(game, at(0.3));
    asked[1].answer(stone(0.4));
    await settle();
    game.undo();
    expect(game.position.stones.map((s) => s.x)).toEqual([0.1, 0.2]);
    expect([game.personToMove, game.thinking]).toEqual([true, false]);
  });

  it("takes back the person's move while the bot is thinking about it, and stops the search", async () => {
    const { game, asked } = setUp("B");
    personPlays(game, at(0.1));
    game.undo();
    expect(asked[0].signal.aborted).toBe(true);
    expect([game.position.stones.length, game.personToMove, game.thinking, game.mayUndo]).toEqual([0, true, false, false]);
    asked[0].answer(stone(0.2));
    await settle();
    expect(game.position.stones).toEqual([]);
  });

  it("has nothing to take back for a person with White who hasn't moved yet", async () => {
    const { game, asked } = setUp("W");
    asked[0].answer(stone(0.2));
    await settle();
    expect([game.personToMove, game.mayUndo]).toEqual([true, false]);
  });

  it("forgets the bot's values for moves taken back, so it resigns only on the game as it stands", async () => {
    const { game, asked } = setUp("B");
    const play = async (value: number) => {
      personPlays(game, at(asked.length / 100));
      asked.at(-1)!.answer(stone(0.5 + asked.length / 100, value));
      await settle();
    };
    for (let k = 0; k < RESIGN_AFTER_MOVES - 1; k++) await play(-1);
    // One short of resigning; taking one back and playing it again leaves it one short still.
    game.undo();
    await play(-1);
    expect(game.finished).toBe(false);
    await play(-1);
    expect(game.result?.endedBy).toBe("resignation");
  });

  it("says when the bot couldn't move, and asks again when told to", async () => {
    const { game, asked } = setUp("W");
    asked[0].fail("couldn't load /bot/model.onnx (404)");
    await settle();
    expect([game.trouble, game.thinking]).toEqual(["couldn't load /bot/model.onnx (404)", false]);
    expect(logged).toHaveBeenCalledWith("The bot couldn't move: couldn't load /bot/model.onnx (404).");
    game.tryAgain();
    expect([game.trouble, game.thinking, asked.length]).toEqual([null, true, 2]);
    asked[1].answer(stone(0.2));
    await settle();
    expect(game.position.stones).toHaveLength(1);
  });

  it("drops an answer to an earlier ask once the bot has been asked again", async () => {
    const { game, asked } = setUp("W");
    asked[0].fail("the bot couldn't start");
    await settle();
    game.tryAgain();
    // The first bot's answer would be long gone; one coming anyway changes nothing.
    asked[0].fail("the bot was closed");
    await settle();
    expect([game.trouble, game.thinking]).toEqual([null, true]);
  });

  it("says when the rules refuse the bot's move, and plays nothing", async () => {
    const { game, asked } = setUp("W");
    asked[0].answer(stone(REFUSED_X));
    await settle();
    expect(game.trouble).toBe("its move was refused (illegal-placement)");
    expect([game.position.stones.length, game.personToMove]).toEqual([0, false]);
  });

  it("stops the bot's search when closed", () => {
    const { game, asked } = setUp("W");
    game.close();
    expect([asked[0].signal.aborted, game.thinking]).toEqual([true, false]);
  });
});
