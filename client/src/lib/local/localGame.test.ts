// A game at one screen, with its rules stood in for (by ../board/standInRules.ts): playing, passing,
// taking moves back, and the end. See ./localGame.svelte.ts.

import { describe, expect, it } from "vitest";
import { boardOf, isStep, type Move } from "../board/rules";
import { standInRules } from "../board/standInRules";
import { LocalGame, type LocalRules } from "./localGame.svelte";

const stand = standInRules();
// The stand-in never ends a game; these rules end it on a second pass in a row, as Vo's do.
const rules: LocalRules = {
  ...stand,
  play: (position, move) => {
    const step = stand.play(position, move);
    return isStep(step) ? { ...step, finished: move.kind === "pass" && position.passes > 0 } : step;
  },
};
const RADIUS = 1 / 18;
const KOMI = 0.09;
const PASS: Move = { kind: "pass" };

/** An aim at `move` on `game`'s board, as the page's aimer would make it: the step and the board it leaves. */
function aimAt(game: LocalGame, move: Move) {
  const step = rules.play(game.position, move);
  if (!isStep(step)) throw new Error("a test's moves are legal");
  return { step, after: boardOf(rules, step.after, step) };
}

describe("LocalGame", () => {
  it("starts on an empty board, Black to play, with nothing to take back", () => {
    const game = new LocalGame(rules, RADIUS, KOMI);
    expect(game.position.stones).toEqual([]);
    expect(game.position.toMove).toBe("B");
    expect(game.position.komi).toBe(KOMI);
    expect(game.mayUndo).toBe(false);
    expect(game.passEnds).toBe(false);
  });

  it("plays a stone on the board its aim worked out, and takes it back", () => {
    const game = new LocalGame(rules, RADIUS, KOMI);
    const first = aimAt(game, { kind: "place", x: 0.5, y: 0.5 });
    game.place(first);
    expect(game.board).toBe(first.after);
    game.place(aimAt(game, { kind: "place", x: 0.2, y: 0.2 }));
    expect(game.position.stones).toHaveLength(2);

    game.undo();
    expect(game.position.stones).toHaveLength(1);
    expect(game.position.toMove).toBe("W");
    // The move before is the last move again, to mark.
    expect(game.board.last?.move).toEqual({ kind: "place", x: 0.5, y: 0.5, color: "B" });
    game.undo();
    expect(game.position.stones).toEqual([]);
    expect(game.board.last).toBeNull();
    expect(game.mayUndo).toBe(false);
  });

  it("says when a pass would end the game, and ends it on the second", () => {
    const game = new LocalGame(rules, RADIUS, KOMI);
    game.place(aimAt(game, { kind: "place", x: 0.5, y: 0.5 }));
    game.pass();
    expect(game.passEnds).toBe(true);
    // A pass taken back is a pass not made: the next pass no longer ends it.
    game.undo();
    expect(game.passEnds).toBe(false);
    game.pass();
    game.pass();
    expect(game.finished).toBe(true);
    expect(game.position.passes).toBe(2);
  });

  it("takes nothing more once it's over: no moves, no passes, nothing taken back", () => {
    const game = new LocalGame(rules, RADIUS, KOMI);
    game.pass();
    game.pass();
    const over = game.board;
    game.place(aimAt(game, PASS));
    game.pass();
    game.undo();
    expect(game.board).toBe(over);
    expect(game.mayUndo).toBe(false);
    expect(game.passEnds).toBe(false);
  });
});
