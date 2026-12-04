// The analysis page's words, on a tree whose every step is allowed: the rules play no part in them.
// See ./words.ts.

import { describe, expect, it } from "vitest";
import { emptyPosition, type Color } from "../board/rules";
import { aboutFile, counted, deleteQuestion, done, title } from "./words";
import { MoveTree, type NodeAction, type TreeNode } from "./tree.svelte";

const placed = (color: Color): NodeAction => ({ kind: "move", move: { kind: "place", x: 0.5, y: 0.5, color } });
const passed = (color: Color): NodeAction => ({ kind: "move", move: { kind: "pass", color } });
const SETUP: NodeAction = { kind: "setup", edit: { add: [], remove: [], toMove: null } };
const NOTE: NodeAction = { kind: "note" };

/** A tree that allows every step, and a way to add a node to it. */
function tree(): { root: TreeNode; then: (from: TreeNode, action: NodeAction) => TreeNode } {
  const moves = new MoveTree({ position: emptyPosition(1 / 18, 0.09), last: null }, (spot) => spot);
  return { root: moves.root, then: (from, action) => moves.append(from, action)! };
}

describe("title", () => {
  it("names a position by its move, and says when it's off the main line", () => {
    const { root, then } = tree();
    const first = then(root, placed("B"));
    const tried = then(root, placed("B"));
    expect(title(root)).toBe("The start");
    expect(title(first)).toBe("Move 1");
    expect(title(then(first, passed("W")))).toBe("Move 2");
    expect(title(tried)).toBe("Move 1, tried");
  });

  it("names a setup or a note by the move before it", () => {
    const setUp = tree();
    expect(title(setUp.then(setUp.root, SETUP))).toBe("The start");
    const { root, then } = tree();
    const first = then(root, placed("B"));
    expect(title(then(first, NOTE))).toBe("After move 1");
    expect(title(then(first, SETUP))).toBe("After move 1, tried");
  });
});

describe("done", () => {
  it("says what made a position", () => {
    const { root, then } = tree();
    expect(done(root)).toBe("");
    expect(done(then(root, placed("B")))).toBe("Black played.");
    expect(done(then(root, passed("W")))).toBe("White passed.");
    expect(done(then(root, SETUP))).toBe("The board set up.");
    expect(done(then(root, NOTE))).toBe("A note.");
  });
});

describe("counted", () => {
  const game = { kind: "game" } as const;
  const file = { kind: "file" } as const;

  it("counts a game's moves, and the lines tried", () => {
    expect(counted({ origin: game, mainLineMoves: 30, linesTried: 0, untouched: false })).toBe("30 in the game");
    expect(counted({ origin: game, mainLineMoves: 30, linesTried: 1, untouched: false })).toBe("30 in the game · 1 line tried");
    expect(counted({ origin: file, mainLineMoves: 3, linesTried: 2, untouched: false })).toBe("3 on the main line · 2 lines tried");
  });

  it("says nothing while nothing's been played", () => {
    expect(counted({ origin: { kind: "empty" } as const, mainLineMoves: 0, linesTried: 0, untouched: true })).toBe("");
  });
});

describe("aboutFile", () => {
  it("says as much as the file does", () => {
    expect(aboutFile({})).toBe("");
    expect(aboutFile({ black: "Ann", white: "Ben", result: "B+R" })).toBe("Ann (Black) vs Ben (White) · Ann won by resignation");
    expect(aboutFile({ black: "Ann" })).toBe("Ann (Black) vs Unnamed (White)");
    expect(aboutFile({ result: "W+T" })).toBe("White won on time");
    expect(aboutFile({ result: "Void" })).toBe("Result: Void");
  });
});

describe("deleteQuestion", () => {
  it("asks only when there's more after the position, and says how much", () => {
    const { root, then } = tree();
    const move = then(root, placed("B"));
    expect(deleteQuestion(move, 0)).toBeNull();
    expect(deleteQuestion(move, 1)).toBe("Delete this move and the one after it?");
    expect(deleteQuestion(move, 12)).toBe("Delete this move and the 12 after it?");
    expect(deleteQuestion(then(move, NOTE), 2)).toBe("Delete this position and the 2 after it?");
    expect(deleteQuestion(then(move, SETUP), 2)).toBe("Delete this position and the 2 after it?");
  });
});
