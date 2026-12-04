// The move tree, stepping as an analysis does (./analysisBoard.svelte.ts) with the rules stood in
// for (../board/standInRules.ts), which refuse one point. See ./tree.svelte.ts.

import { describe, expect, it } from "vitest";
import { emptyPosition, type Color, type Move } from "../board/rules";
import { standInRules } from "../board/standInRules";
import { stepWith } from "./analysisBoard.svelte";
import { MoveTree, endOfLine, layout, moveNumber, onMainLine, sibling, type TreeNode } from "./tree.svelte";

const at = (x: number): Move => ({ kind: "place", x, y: 0.5 });
const PASS: Move = { kind: "pass" };
/** Where on the board's middle row the stand-in rules refuse a stone. */
const ILLEGAL_X = 0.99;
const ILLEGAL = at(ILLEGAL_X);
/** A move node's action: `move`, played by `color`. */
const moved = (color: Color, move: Move) => ({ kind: "move", move: { ...move, color } }) as const;

function tree() {
  return new MoveTree({ position: emptyPosition(1 / 18, 0.09), last: null }, stepWith(standInRules(ILLEGAL_X)));
}

/** Plays a line of moves from `from`, and answers the last node. */
function line(t: MoveTree, from: TreeNode, moves: Move[]) {
  let node = from;
  for (const move of moves) node = t.play(node, move)!;
  return node;
}

describe("MoveTree", () => {
  it("keeps each board the rules make, and refuses what they don't allow", () => {
    const t = tree();
    const third = line(t, t.root, [at(0.1), at(0.2), PASS]);
    expect(third.state.position.stones.map(({ x, c }) => [x, c])).toEqual([[0.1, "B"], [0.2, "W"]]);
    expect(third.state.last?.move).toEqual({ ...PASS, color: "B" });
    expect(moveNumber(third)).toBe(3);
    expect(t.play(third, ILLEGAL)).toBeNull();
    expect(third.children).toHaveLength(0);
  });

  it("goes back to a move tried before rather than adding it twice", () => {
    const t = tree();
    const first = t.play(t.root, at(0.1))!;
    expect(t.play(t.root, at(0.1))).toBe(first);
    expect(t.play(t.root, PASS)).toBe(t.play(t.root, PASS));
    expect(t.root.children).toHaveLength(2);
  });

  it("appends a node for whatever it's given, even a move tried already, but not one out of turn", () => {
    const t = tree();
    const first = t.play(t.root, at(0.1))!;
    const again = t.append(t.root, moved("B", at(0.1)))!;
    expect(again).not.toBe(first);
    expect(t.append(t.root, moved("W", at(0.2)))).toBeNull();
    const note = t.append(first, { kind: "note" })!;
    expect(note.state).toBe(first.state);
    const setup = t.append(note, { kind: "setup", edit: { add: [], remove: [{ x: 0.1, y: 0.5 }], toMove: null } })!;
    expect(setup.state).toEqual({ position: { ...first.state.position, stones: [], passes: 0 }, last: null });
    expect(moveNumber(setup), "only moves are counted").toBe(1);
  });

  it("starts a variation for a different move, after the line already there", () => {
    const t = tree();
    const main = line(t, t.root, [at(0.1), at(0.2), at(0.3)]);
    const branchPoint = main.parent!.parent!;
    const variation = t.play(branchPoint, at(0.4))!;
    expect(branchPoint.children.map((child) => child.action)).toEqual([moved("W", at(0.2)), moved("W", at(0.4))]);
    expect(onMainLine(main)).toBe(true);
    expect(onMainLine(variation)).toBe(false);
    expect(endOfLine(t.root)).toBe(main);
    expect(sibling(variation, -1)).toBe(main.parent);
    expect(sibling(variation, 1)).toBeNull();
  });

  it("takes a move out with everything after it, but never the start", () => {
    const t = tree();
    const second = line(t, t.root, [at(0.1), at(0.2)]);
    line(t, second, [at(0.3), at(0.4)]);
    const first = second.parent!;
    expect(t.remove(second)).toBe(first);
    expect(first.children).toHaveLength(0);
    expect(() => t.remove(t.root)).toThrow();
  });
});

describe("layout", () => {
  it("puts a line on one row, column by move number", () => {
    const t = tree();
    line(t, t.root, [at(0.1), at(0.2)]);
    const { placed, rows, columns } = layout(t.root);
    expect(placed.map((p) => [p.column, p.row])).toEqual([[0, 0], [1, 0], [2, 0]]);
    expect([rows, columns]).toEqual([1, 3]);
  });

  it("gives each variation a row of its own, those nearest the line's end nearest the line", () => {
    // Main line of four moves. A variation after move 1 (two moves long, with one of its own) and
    // two after move 3.
    const t = tree();
    const main = line(t, t.root, [at(0.1), at(0.2), at(0.3), at(0.4)]);
    const third = main.parent!;
    const first = third.parent!.parent!;
    const early = line(t, first, [at(0.5), at(0.6)]);
    t.play(early.parent!, at(0.7));
    const late = t.play(third, at(0.8))!;
    const later = t.play(third, at(0.9))!;

    const rowOf = new Map(layout(t.root).placed.map((p) => [p.node, p.row]));
    expect(rowOf.get(main)).toBe(0);
    expect(rowOf.get(late)).toBe(1);
    expect(rowOf.get(later)).toBe(2);
    expect(rowOf.get(early)).toBe(3);
    expect(rowOf.get(early.parent!.children[1]!)).toBe(4);
  });

  it("numbers each node by the moves it took to reach it, on every line, past setups and notes", () => {
    const t = tree();
    const second = line(t, t.root, [at(0.1), at(0.2)]);
    const note = t.append(second.parent!, { kind: "note" })!;
    const third = t.play(note, at(0.3))!;
    const numberOf = new Map(layout(t.root).placed.map((p) => [p.node, p.moveNumber]));
    expect([t.root, second, note, third].map((node) => numberOf.get(node))).toEqual([0, 2, 1, 2]);
  });
});
