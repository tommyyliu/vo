// SGF in and out, with the rules stood in for as in ./tree.test.ts: a board is the list of moves so
// far, the sides take turns, and one point is off-limits. See ./sgf.ts.

import { describe, expect, it } from "vitest";
import type { Color, Move } from "../board/rules";
import { SgfError, parse, readRecord, readResult, replay, resultForRecord, writeRecord } from "./sgf";
import { MoveTree, sameMove, type TreeNode } from "./tree";
import selfPlay from "./fixtures/vgo-self-play.sgf?raw";

const at = (x: number, y = 0.5): Move => ({ kind: "place", x, y });
const PASS: Move = { kind: "pass" };
const ILLEGAL = at(0.99);
const BOARD = { radius: 1 / 18, komi: 0.09 };

type Board = readonly Move[];
function tree() {
  return new MoveTree<Board>([], (moves, move) => (sameMove(move, ILLEGAL) ? null : [...moves, move]));
}
const toMove = (moves: Board): Color => (moves.length % 2 === 0 ? "B" : "W");

/** Plays a line of moves from `from`, and answers the last node. */
function line(t: MoveTree<Board>, from: TreeNode<Board>, moves: Move[]) {
  let node = from;
  for (const move of moves) node = t.play(node, move)!;
  return node;
}

/** The tree as plain data, to compare two trees by. */
function shape(node: TreeNode<Board>): unknown {
  return { move: node.move, comment: node.comment, children: node.children.map(shape) };
}

/** A tree read back from `text`, and what didn't go in. */
function readBack(text: string) {
  const t = tree();
  const problems = replay(t, readRecord(text), toMove);
  return { t, problems };
}

describe("parse", () => {
  it("reads nodes in order and variations as children of the node before them", () => {
    const root = parse("(;GM[VO];B[1](;W[2])(;W[3];B[4]))");
    expect(root.props.get("GM")).toEqual(["VO"]);
    const first = root.children[0]!;
    expect(first.children.map((child) => child.props.get("W"))).toEqual([["2"], ["3"]]);
    expect(first.children[1]!.children[0]!.props.get("B")).toEqual(["4"]);
  });

  it("reads escapes, soft line breaks and several values to a property", () => {
    const root = parse("(;C[a \\] b \\\\ c\\\nd]AB[1][2] [3])");
    expect(root.props.get("C")).toEqual(["a ] b \\ cd"]);
    expect(root.props.get("AB")).toEqual(["1", "2", "3"]);
  });

  it("refuses what isn't SGF, saying where", () => {
    expect(() => parse("hello")).toThrow(SgfError);
    expect(() => parse("(;C[never closed)")).toThrow(/isn't closed with \]/);
    expect(() => parse("(;B[1]")).toThrow(/isn't closed with \)/);
  });
});

describe("writing and reading back", () => {
  it("gives the same tree, with its variations, passes and comments", () => {
    const t = tree();
    t.root.comment = "An empty board.";
    const third = line(t, t.root, [at(0.5), at(0.3), at(0.7)]);
    third.comment = "Black takes the middle.";
    line(t, third.parent!, [PASS, PASS]);
    line(t, t.root, [at(0.2, 0.8)]).comment = "Or the corner: [it's] a \\ choice.";

    const text = writeRecord(t.root, BOARD, {}, "abc");
    const { t: back, problems } = readBack(text);
    expect(problems).toEqual([]);
    expect(shape(back.root)).toEqual(shape(t.root));
  });

  it("writes a line in place and brackets only where it branches", () => {
    const t = tree();
    const second = line(t, t.root, [at(0.5), at(0.3)]);
    line(t, second.parent!, [PASS]);
    const text = writeRecord(t.root, BOARD, {}, "abc");
    expect(text).toBe(`(;FF[4]CA[UTF-8]AP[Vo:abc]GM[VO]SZ[1]RA[${1 / 18}]KM[0.09];B[0.5,0.5](;W[0.3,0.5])(;W[]))\n`);
  });

  it("keeps every point exactly, to the last bit", () => {
    const t = tree();
    const awkward = [0.1 + 0.2, 1 / 3, 0.9258291377108194, Math.SQRT1_2 / 2];
    line(t, t.root, awkward.map((x) => at(x, 1 - x)));
    const { t: back } = readBack(writeRecord(t.root, { radius: 1 / 38, komi: 0.02 }, {}, "abc"));
    expect(shape(back.root)).toEqual(shape(t.root));
    expect(readRecord(writeRecord(t.root, { radius: 1 / 38, komi: 1 / 7 }, {}, "")).komi).toBe(1 / 7);
  });

  it("keeps who played and how it ended", () => {
    const info = { black: "Odd Otter", white: "zed]", result: "W+R" };
    expect(readRecord(writeRecord(tree().root, BOARD, info, "abc")).info).toEqual(info);
    expect(readRecord(writeRecord(tree().root, BOARD, {}, "abc")).info).toEqual({});
  });
});

describe("reading", () => {
  it("reads a record vgo's self-play wrote", () => {
    const record = readRecord(selfPlay);
    expect(record.radius).toBe(0.05555555555555555);
    expect(record.info.result).toBe("B+0.067");
    const { t, problems } = readBack(selfPlay);
    expect(problems).toEqual([]);
    let last = t.root;
    while (last.children[0]) last = last.children[0];
    expect(last.state).toHaveLength(41);
    expect(last.move).toEqual(PASS);
    expect(last.state).toContainEqual(at(0.9258291377108194, 0.08197272057566511));
  });

  it("refuses a file that isn't a Voronoi Go record, or can't be opened", () => {
    expect(() => readRecord("(;GM[1]SZ[19];B[dd])")).toThrow(/isn't a Voronoi Go record/);
    expect(() => readRecord("(;GM[VO]KM[0])")).toThrow(/radius/);
    expect(() => readRecord("(;GM[VO]RA[0.6])")).toThrow(/doesn't fit/);
    expect(() => readRecord("(;GM[VO]RA[0.05]AB[0.5,0.5])")).toThrow(/stones set on the board/);
    expect(() => readRecord("(;GM[VO]RA[0.05];B[0.5])")).toThrow(/isn't a point/);
    expect(() => readRecord("(;GM[VO]RA[0.05];B[a,0.5])")).toThrow(/isn't a number/);
  });

  it("stops a line at a move out of turn, or one the rules refuse, and goes on with the others", () => {
    const { t, problems } = readBack("(;GM[VO]RA[0.05];B[0.5,0.5](;B[0.3,0.5])(;W[0.99,0.5])(;W[0.2,0.5];B[0.4,0.5]))");
    expect(problems).toEqual([
      "Move 2 is Black's, but it was White's turn: its line stops before it.",
      "Move 2 can't be played there: its line stops before it.",
    ]);
    const first = t.root.children[0]!;
    expect(first.children.map((child) => child.move)).toEqual([at(0.2)]);
    expect(first.children[0]!.children[0]!.move).toEqual(at(0.4));
  });

  it("goes through a node with no move, and stops a line that sets stones", () => {
    const record = readRecord("(;GM[VO]RA[0.05];B[0.5,0.5];C[between];W[0.3,0.5](;AB[0.1,0.1];W[0.2,0.5])(;B[0.7,0.5]))");
    expect(record.skipped).toEqual([
      "A comment between moves, before move 2, was left out.",
      "A line sets stones on the board at move 3, which Vo can't follow: it stops there.",
    ]);
    const second = record.moves[0]!.children[0]!;
    expect(second.move).toEqual(at(0.3));
    expect(second.children.map((child) => child.move)).toEqual([at(0.7)]);
  });

  it("finds the result on whichever node of the main line it's noted", () => {
    expect(readRecord("(;GM[VO]RA[0.05];B[];W[]RE[0])").info.result).toBe("0");
  });
});

describe("resultForRecord", () => {
  it("says how a game ended in SGF's words", () => {
    expect(resultForRecord({ endedBy: "passes", winner: "B", margin: 0.27345 })).toBe("B+0.273");
    expect(resultForRecord({ endedBy: "passes", winner: null, margin: 0 })).toBe("0");
    expect(resultForRecord({ endedBy: "resignation", winner: "W", margin: null })).toBe("W+R");
    expect(resultForRecord({ endedBy: "time", winner: "B", margin: null })).toBe("B+T");
    expect(resultForRecord({ endedBy: "aborted", winner: null, margin: null })).toBe("Void");
  });
});

describe("readResult", () => {
  it("reads back what resultForRecord writes", () => {
    for (const result of [
      { endedBy: "passes", winner: "B", margin: 0.273 },
      { endedBy: "passes", winner: null, margin: 0 },
      { endedBy: "resignation", winner: "W", margin: null },
      { endedBy: "time", winner: "B", margin: null },
      { endedBy: "abandonment", winner: "W", margin: null },
    ] as const) {
      expect(readResult(resultForRecord(result))).toEqual(result);
    }
  });

  it("reads other programs' spellings, and has nothing for what Vo has no words for", () => {
    expect(readResult("W+Resign")).toEqual({ endedBy: "resignation", winner: "W", margin: null });
    expect(readResult("Draw")).toEqual({ endedBy: "passes", winner: null, margin: 0 });
    expect(readResult("B+Forfeit")).toEqual({ endedBy: "abandonment", winner: "B", margin: null });
    for (const text of ["Void", "?", "B+", "W+x"]) expect(readResult(text)).toBeNull();
  });
});
