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

  it("shows the board after any number of its moves, to go over it once it's over", () => {
    const game = new LocalGame(rules, RADIUS, KOMI);
    game.place(aimAt(game, { kind: "place", x: 0.5, y: 0.5 }));
    game.place(aimAt(game, { kind: "place", x: 0.2, y: 0.2 }));
    game.pass();
    game.pass();
    expect(game.finished).toBe(true);

    expect(game.boardAfter(0).position.stones).toEqual([]);
    expect(game.boardAfter(0).last).toBeNull();
    const one = game.boardAfter(1);
    expect(one.position.stones).toHaveLength(1);
    expect(one.position.toMove).toBe("W");
    expect(one.last?.move).toEqual({ kind: "place", x: 0.5, y: 0.5, color: "B" });
    expect(game.boardAfter(3).last?.move).toEqual({ kind: "pass", color: "B" });
    // All of them, or more, is the board as it stands; and going over it changes nothing.
    expect(game.boardAfter(4)).toBe(game.board);
    expect(game.boardAfter(99)).toBe(game.board);
    expect(game.played).toHaveLength(4);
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

  it("with dead stones to mark, stops play on two passes, and ends on one Accept", () => {
    // The stand-in has no analysis; these rules put every stone in a group of its own.
    const grouped: LocalRules = { ...rules, analyze: (position) => ({ ...rules.analyze(position), group: position.stones.map((_, i) => i) }) };
    const game = new LocalGame(grouped, RADIUS, KOMI, { markDead: true });
    game.place(aimAt(game, { kind: "place", x: 0.5, y: 0.5 }));
    game.place(aimAt(game, { kind: "place", x: 0.2, y: 0.2 }));
    game.pass();
    game.pass();
    expect(game.finished).toBe(false);
    expect(game.marking).toEqual([]);
    expect(game.mayUndo, "no undo while marking").toBe(false);
    game.place(aimAt(game, { kind: "place", x: 0.8, y: 0.8 }));
    expect(game.position.stones, "no move while marking").toHaveLength(2);

    game.mark(1);
    expect(game.marking).toEqual([1]);
    game.mark(1);
    expect(game.marking, "marked again, it's alive").toEqual([]);
    game.mark(0);
    game.accept();
    expect(game.finished).toBe(true);
    expect(game.dead).toEqual([0]);
    expect(game.marking).toBeNull();
  });

  it("saves the game as SGF: its moves, and once it's over, its result", () => {
    // Stones agreed dead are drawn to score them, which takes the real rules: e2e/local.mjs saves them.
    const game = new LocalGame(rules, RADIUS, KOMI, { markDead: true });
    game.place(aimAt(game, { kind: "place", x: 0.5, y: 0.5 }));
    game.pass();
    game.pass();
    expect(game.sgf(), "no result until it's over").not.toContain("RE[");
    game.accept();
    expect(game.sgf()).toMatch(/AP\[Vo:stand-in\].*RE\[[^\]]+\];B\[0\.5,0\.5\];W\[\];B\[\]\)\n$/);
  });

  it("with dead stones to mark, takes back both passes on resuming", () => {
    const game = new LocalGame(rules, RADIUS, KOMI, { markDead: true });
    game.place(aimAt(game, { kind: "place", x: 0.5, y: 0.5 }));
    game.pass();
    game.pass();
    game.resume();
    expect(game.marking).toBeNull();
    expect(game.position.passes).toBe(0);
    expect(game.position.toMove, "the first to pass plays").toBe("W");
    expect(game.played).toHaveLength(1);
  });
});
