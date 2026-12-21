// Bringing a tree in line with a record of it: how a page in a review takes in its leader's tree.
//
// The leader's page sends all of its tree after each change, as SGF. Building a new tree from it each
// time would throw away every node, the one shown included, and play every move again. So the tree
// is changed in place instead: a node the record still has stays, what's said of it set as the
// record says; a node it no longer has goes, and everything after it; a node it has that the tree
// doesn't is played onto the tree with the rules. Each node's moves on come in the record's order.

import type { SetupEdit } from "../board/setup";
import type { RecordNode, SgfRecord } from "./sgf";
import { sameMove, type MoveTree, type NodeAction, type TreeNode } from "./tree.svelte";

/**
 * Makes `tree` what `record` says, in place. A node the rules won't play ends its line there, as
 * replaying a file does.
 */
export function reconcile(tree: MoveTree, record: SgfRecord): void {
  tree.root.comment = record.comment;
  const follow = (node: TreeNode, wanted: readonly RecordNode[]): void => {
    // The nodes there to match, and those kept, in the record's order.
    const before = [...node.children];
    const kept = new Set<TreeNode>();
    for (const { action, comment, children } of wanted) {
      // The same action twice from one node is two nodes, matched in turn.
      const match = before.find((child) => !kept.has(child) && sameAction(child.action!, action)) ?? tree.append(node, action);
      if (!match) continue;
      kept.add(match);
      if (match.comment !== comment) match.comment = comment;
      follow(match, children);
    }
    const after = [...kept];
    if (after.length !== node.children.length || after.some((child, index) => node.children[index] !== child)) {
      node.children.splice(0, node.children.length, ...after);
    }
  };
  follow(tree.root, record.children);
}

/** Whether two nodes do the same to the board: the same move by the same side, the same setup, or both only notes. */
export function sameAction(a: NodeAction, b: NodeAction): boolean {
  switch (a.kind) {
    case "move":
      return b.kind === "move" && a.move.color === b.move.color && sameMove(a.move, b.move);
    case "setup":
      return b.kind === "setup" && sameSetup(a.edit, b.edit);
    case "note":
      return b.kind === "note";
  }
}

function sameSetup(a: SetupEdit, b: SetupEdit): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
