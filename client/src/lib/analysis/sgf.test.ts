// SGF in and out, using stand-in rules that take turns and refuse one point.

import { describe, expect, it } from "vitest";
import { emptyPosition, type Color, type Move } from "../board/rules";
import { standInRules } from "../board/standInRules";
import { stepWith } from "./analysisBoard.svelte";
import { SgfError, parse, readRecord, readResult, replay, resultForRecord, writeLine, writeRecord } from "./sgf";
import { endOfLine, moveNumber, MoveTree, type TreeNode } from "./tree.svelte";
import selfPlay from "./fixtures/vgo-self-play.sgf?raw";

const at = (x: number, y = 0.5): Move => ({ kind: "place", x, y });
const PASS: Move = { kind: "pass" };
const rules = standInRules(0.99);
/** A move node's action: `move`, played by `color`. */
const moved = (color: Color, move: Move) => ({ kind: "move", move: { ...move, color } });

function tree(position = emptyPosition(1 / 18, 0.09)) {
  return new MoveTree({ position, last: null }, stepWith(rules));
}

/** Plays a line of moves from `from`, and answers the last node. */
function line(t: MoveTree, from: TreeNode, moves: Move[]) {
  let node = from;
  for (const move of moves) node = t.play(node, move)!;
  return node;
}

/** The tree as plain data, to compare two trees by. */
function shape(node: TreeNode): unknown {
  return { action: node.action, comment: node.comment, children: node.children.map(shape) };
}

/** A tree read back from `text`, and what didn't go in. */
function readBack(text: string) {
  const record = readRecord(text);
  const t = tree(record.position);
  const problems = replay(t, record);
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

    const text = writeRecord(t.root, {}, "abc");
    const { t: back, problems } = readBack(text);
    expect(problems).toEqual([]);
    expect(shape(back.root)).toEqual(shape(t.root));
  });

  it("writes a line in place and brackets only where it branches", () => {
    const t = tree();
    const second = line(t, t.root, [at(0.5), at(0.3)]);
    line(t, second.parent!, [PASS]);
    const text = writeRecord(t.root, {}, "abc");
    expect(text).toBe(`(;FF[4]CA[UTF-8]AP[Vo:abc]GM[VO]SZ[1]RA[${1 / 18}]KM[0.09];B[0.5,0.5](;W[0.3,0.5])(;W[]))\n`);
  });

  it("keeps every point exactly, to the last bit", () => {
    const t = tree(emptyPosition(1 / 38, 1 / 7));
    const awkward = [0.1 + 0.2, 1 / 3, 0.9258291377108194, Math.SQRT1_2 / 2];
    line(t, t.root, awkward.map((x) => at(x, 1 - x)));
    const { t: back } = readBack(writeRecord(t.root, {}, "abc"));
    expect(shape(back.root)).toEqual(shape(t.root));
    expect(back.root.state.position).toEqual(t.root.state.position);
  });

  it("keeps who played and how it ended", () => {
    const info = { black: "Odd Otter", white: "zed]", result: "W+R" };
    expect(readRecord(writeRecord(tree().root, info, "abc")).info).toEqual(info);
    expect(readRecord(writeRecord(tree().root, {}, "abc")).info).toEqual({});
  });
});

describe("reading", () => {
  it("reads a record vgo's self-play wrote", () => {
    const record = readRecord(selfPlay);
    expect(record.position.radius).toBe(0.05555555555555555);
    expect(record.info.result).toBe("B+0.067");
    const { t, problems } = readBack(selfPlay);
    expect(problems).toEqual([]);
    const last = endOfLine(t.root);
    expect(moveNumber(last)).toBe(41);
    expect(last.action).toEqual(moved("B", PASS));
    expect(last.state.position.stones).toContainEqual(
      expect.objectContaining({ x: 0.9258291377108194, y: 0.08197272057566511 }),
    );
  });

  it("refuses a file that isn't a Voronoi Go record, or can't be opened", () => {
    expect(() => readRecord("(;GM[1]SZ[19];B[dd])")).toThrow(/isn't a Voronoi Go record/);
    expect(() => readRecord("(;GM[VO]KM[0])")).toThrow(/radius/);
    expect(() => readRecord("(;GM[VO]RA[0.6])")).toThrow(/doesn't fit/);
    expect(() => readRecord("(;GM[VO]RA[0.05]PL[X])")).toThrow(/isn't B or W/);
    expect(() => readRecord("(;GM[VO]RA[0.05];B[]AB[0.5,0.5])")).toThrow(/both a move and a setup/);
    expect(() => readRecord("(;GM[VO]RA[0.05]AB[0.5,0.5]AW[0.5,0.5])")).toThrow(/same point/);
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
    expect(first.children.map((child) => child.action)).toEqual([moved("W", at(0.2))]);
    expect(first.children[0]!.children[0]!.action).toEqual(moved("B", at(0.4)));
  });

  it("takes whose turn it is after a setup from the move after it, when the setup doesn't say", () => {
    const { t, problems } = readBack("(;GM[VO]RA[0.05]AB[0.2,0.2];W[0.8,0.8];B[0.5,0.5];AB[0.3,0.3];B[0.6,0.6])");
    expect(problems).toEqual([]);
    expect(t.root.state.position.toMove).toBe("W");
    expect(moveNumber(endOfLine(t.root))).toBe(3);
  });

  it("finds the setup's next move through notes", () => {
    const { t, problems } = readBack("(;GM[VO]RA[0.05]AB[0.2,0.2];C[White to play];C[Try the corner];W[0.8,0.8])");
    expect(problems).toEqual([]);
    expect(t.root.state.position.toMove).toBe("W");
    expect(t.root.children[0]!.comment).toBe("White to play");
    expect(endOfLine(t.root).action).toEqual(moved("W", at(0.8, 0.8)));
  });

  it("leaves a later setup to set its own turn", () => {
    const { t, problems } = readBack("(;GM[VO]RA[0.05]AB[0.2,0.2];C[Before];AW[0.4,0.4]PL[W];W[0.8,0.8])");
    expect(problems).toEqual([]);
    expect(t.root.state.position.toMove).toBe("B");
    expect(endOfLine(t.root).action).toEqual(moved("W", at(0.8, 0.8)));
  });

  it("keeps a comment between moves as a separate node", () => {
    const { t, problems } = readBack("(;GM[VO]RA[0.05];B[0.5,0.5];C[between];W[0.3,0.5])");
    expect(problems).toEqual([]);
    const note = t.root.children[0]!.children[0]!;
    expect(note.action).toEqual({ kind: "note" });
    expect(note.comment).toBe("between");
    expect(note.children[0]!.action).toEqual(moved("W", at(0.3)));
    expect(writeRecord(t.root, {}, "abc")).toContain(";B[0.5,0.5];C[between];W[0.3,0.5]");
  });

  it("keeps branches starting with the same move distinct, with their comments and continuations", () => {
    const { t, problems } = readBack("(;GM[VO]RA[0.05](;B[0.5,0.5]C[first];W[])(;B[0.5,0.5]C[second];W[0.2,0.5]))");
    expect(problems).toEqual([]);
    expect(t.root.children.map((child) => child.comment)).toEqual(["first", "second"]);
    expect(shape(readBack(writeRecord(t.root, {}, "abc")).t.root)).toEqual(shape(t.root));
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

  it("writes a game's line of moves, with the stones agreed dead on its last, and reads it back", () => {
    const start = emptyPosition(1 / 18, 0.09);
    const moves = [{ ...at(0.5), color: "B" as const }, { ...at(0.25), color: "W" as const }, { ...PASS, color: "B" as const }, { ...PASS, color: "W" as const }];
    const text = writeLine(start, moves, { black: "Black", white: "White", result: "B+0.4" }, "abc", [{ x: 0.25, y: 0.5 }]);
    expect(text).toBe("(;FF[4]CA[UTF-8]AP[Vo:abc]GM[VO]SZ[1]RA[0.05555555555555555]KM[0.09]PB[Black]PW[White]RE[B+0.4];B[0.5,0.5];W[0.25,0.5];B[];W[]VD[0.25,0.5])\n");
    expect(readRecord(text).dead).toEqual({ along: 4, stones: [{ x: 0.25, y: 0.5 }] });
    const t = tree();
    expect(replay(t, readRecord(text))).toEqual([]);
    expect(moveNumber(endOfLine(t.root))).toBe(4);
    expect(writeLine(start, [], {}, "abc")).toBe("(;FF[4]CA[UTF-8]AP[Vo:abc]GM[VO]SZ[1]RA[0.05555555555555555]KM[0.09])\n");
  });
});
