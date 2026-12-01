// The move tree with the rules stood in for: a board is just the list of moves so far, and one
// point is off-limits. See ./tree.ts.

import { describe, expect, it } from "vitest";
import type { Move } from "../board/rules";
import { MoveTree, endOfLine, layout, moveNumber, onMainLine, sameMove, sibling, type TreeNode } from "./tree";

const at = (x: number): Move => ({ kind: "place", x, y: 0.5 });
const PASS: Move = { kind: "pass" };
/** The one point the stand-in rules refuse. */
const ILLEGAL = at(0.99);

function tree() {
  return new MoveTree<readonly Move[]>([], (moves, move) => (sameMove(move, ILLEGAL) ? null : [...moves, move]));
}

/** Plays a line of moves from `from`, and answers the last node. */
function line(t: ReturnType<typeof tree>, from: TreeNode<readonly Move[]>, moves: Move[]) {
  let node = from;
  for (const move of moves) node = t.play(node, move)!;
  return node;
}

describe("MoveTree", () => {
  it("keeps each board the rules make, and refuses what they don't allow", () => {
    const t = tree();
    const third = line(t, t.root, [at(0.1), at(0.2), PASS]);
    expect(third.state).toEqual([at(0.1), at(0.2), PASS]);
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

  it("starts a variation for a different move, after the line already there", () => {
    const t = tree();
    const main = line(t, t.root, [at(0.1), at(0.2), at(0.3)]);
    const branchPoint = main.parent!.parent!;
    const variation = t.play(branchPoint, at(0.4))!;
    expect(branchPoint.children.map((child) => child.move)).toEqual([at(0.2), at(0.4)]);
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
});
