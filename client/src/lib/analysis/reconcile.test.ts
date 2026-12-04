// Bringing a tree in line with a record of it, with the rules stood in for. See ./reconcile.ts.

import { describe, expect, it } from "vitest";
import { emptyPosition, type Move } from "../board/rules";
import { standInRules } from "../board/standInRules";
import { stepWith } from "./analysisBoard.svelte";
import { reconcile } from "./reconcile";
import { readRecord, writeRecord } from "./sgf";
import { MoveTree, everyNode, nodeAt, pathTo, inTree, type TreeNode } from "./tree.svelte";

const rules = standInRules();
const at = (x: number): Move => ({ kind: "place", x, y: 0.5 });
const newTree = () => new MoveTree({ position: emptyPosition(1 / 18, 0.09), last: null }, stepWith(rules));
/** Plays each line of moves from the start of `tree`, each a variation where it leaves the others. */
function grow(tree: MoveTree, ...lines: number[][]): MoveTree {
  for (const line of lines) {
    let node = tree.root;
    for (const x of line) node = tree.play(node, at(x))!;
  }
  return tree;
}
/** A tree's record, as a leader's page writes it. */
const recordOf = (tree: MoveTree) => readRecord(writeRecord(tree.root, {}, rules.version));
/** Each node's move, along with its variations, as the tree runs. */
const shape = (tree: MoveTree) =>
  [...everyNode(tree.root)].slice(1).map((node) => [pathTo(node).join("."), node.action?.kind === "move" && node.action.move.kind === "place" ? node.action.move.x : null]);
const none = () => false;

describe("reconcile", () => {
  it("adds what the record has that the tree doesn't, keeping every node it had", () => {
    const tree = grow(newTree(), [0.1, 0.2]);
    const [first, second] = [nodeAt(tree.root, [0])!, nodeAt(tree.root, [0, 0])!];
    reconcile(tree, recordOf(grow(newTree(), [0.1, 0.2, 0.3], [0.1, 0.4])), none);
    expect(shape(tree)).toEqual([["0", 0.1], ["0.0", 0.2], ["0.0.0", 0.3], ["0.1", 0.4]]);
    expect(nodeAt(tree.root, [0])).toBe(first);
    expect(nodeAt(tree.root, [0, 0])).toBe(second);
  });

  it("takes out what the record no longer has, everything after it too, and sets what's said", () => {
    const tree = grow(newTree(), [0.1, 0.2, 0.3], [0.1, 0.4]);
    const gone = nodeAt(tree.root, [0, 0])!;
    const leader = grow(newTree(), [0.1, 0.4]);
    leader.root.children[0]!.comment = "The corner first.";
    reconcile(tree, recordOf(leader), none);
    expect(shape(tree)).toEqual([["0", 0.1], ["0.0", 0.4]]);
    expect(tree.root.children[0]!.comment).toBe("The corner first.");
    expect(inTree(tree.root, gone)).toBe(false);
  });

  it("puts each node's moves on in the record's order", () => {
    const tree = grow(newTree(), [0.1], [0.2]);
    const [one, two] = tree.root.children;
    reconcile(tree, recordOf(grow(newTree(), [0.2], [0.1])), none);
    expect(tree.root.children).toEqual([two, one]);
  });

  it("leaves a board's own nodes as they are, after the record's", () => {
    const tree = grow(newTree(), [0.1, 0.2], [0.1, 0.5]);
    const mine: TreeNode = nodeAt(tree.root, [0, 1])!;
    const own = (node: TreeNode) => node === mine;
    reconcile(tree, recordOf(grow(newTree(), [0.1, 0.2], [0.1, 0.3])), own);
    expect(shape(tree)).toEqual([["0", 0.1], ["0.0", 0.2], ["0.1", 0.3], ["0.2", 0.5]]);
    expect(tree.root.children[0]!.children[2]).toBe(mine);
  });

  it("matches the same move tried twice from one board in turn", () => {
    const tree = newTree();
    tree.append(tree.root, { kind: "move", move: { ...at(0.1), color: "B" } })!.comment = "once";
    tree.append(tree.root, { kind: "move", move: { ...at(0.1), color: "B" } })!.comment = "twice";
    const [once, twice] = tree.root.children;
    reconcile(tree, recordOf(tree), none);
    expect(tree.root.children).toEqual([once, twice]);
    expect(tree.root.children.map((node) => node.comment)).toEqual(["once", "twice"]);
  });
});

describe("paths", () => {
  it("lead to a node and back, among the children counted", () => {
    const tree = grow(newTree(), [0.1, 0.2], [0.1, 0.3], [0.1, 0.4]);
    const third = nodeAt(tree.root, [0, 2])!;
    expect(pathTo(third)).toEqual([0, 2]);
    const skipped = nodeAt(tree.root, [0, 1])!;
    const counts = (node: TreeNode) => node !== skipped;
    expect(pathTo(third, counts)).toEqual([0, 1]);
    expect(nodeAt(tree.root, [0, 1], counts)).toBe(third);
    expect(nodeAt(tree.root, [0, 3])).toBe(null);
  });
});
