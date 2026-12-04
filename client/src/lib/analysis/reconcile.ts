// Bringing a tree in line with a record of it: how a page in a review takes in its leader's tree.
//
// The leader's page sends all of its tree after each change, as SGF. Building a new tree from it each
// time would throw away every node and play every move again, and lose the moves a follower tried
// on their own board. So the tree is changed in place instead: a node the record still has stays,
// what's said of it set as the record says; a node it no longer has goes, and everything after it;
// a node it has that the tree doesn't is played onto the tree with the rules. Each node's moves on
// come in the record's order. The nodes a board keeps as its own aren't the record's to change, and
// stay after the others.

import type { SetupEdit } from "../board/setup";
import type { RecordNode, SgfRecord } from "./sgf";
import { sameMove, type MoveTree, type NodeAction, type TreeNode } from "./tree.svelte";

/**
 * Makes the shared nodes of `tree` what `record` says, in place: all but those `own` says are a
 * board's own. A node the rules won't play ends its line there, as replaying a file does.
 */
export function reconcile(tree: MoveTree, record: SgfRecord, own: (node: TreeNode) => boolean): void {
  tree.root.comment = record.comment;
  const follow = (node: TreeNode, wanted: readonly RecordNode[]): void => {
    const shared = node.children.filter((child) => !own(child));
    const kept: TreeNode[] = [];
    for (const { action, comment, children } of wanted) {
      // The same action twice from one node is two nodes, matched in turn.
      const match = shared.find((child) => !kept.includes(child) && sameAction(child.action!, action)) ?? tree.append(node, action);
      if (!match) continue;
      kept.push(match);
      if (match.comment !== comment) match.comment = comment;
      follow(match, children);
    }
    const ordered = [...kept, ...node.children.filter(own)];
    if (ordered.some((child, index) => node.children[index] !== child) || ordered.length !== node.children.length) {
      node.children.splice(0, node.children.length, ...ordered);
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
