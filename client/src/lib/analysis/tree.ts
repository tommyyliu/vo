// An analysis's moves, as a tree. The root is the board before any move; each node is a move and
// the board it led to. A node's first child is the line it goes on with: from the root, that's the
// main line, and every other child starts a variation. The tree knows nothing of the rules: it's
// given a way to play a move, and keeps whatever that returns.

import type { Move } from "../board/rules";

export interface TreeNode<S> {
  readonly parent: TreeNode<S> | null;
  /** The move that led here: null at the root. */
  readonly move: Move | null;
  /** The board the move led to, as the rules made it. */
  readonly state: S;
  /** The moves tried from here, the line this one goes on with first. */
  readonly children: TreeNode<S>[];
  /** What was said about this position. */
  comment: string;
}

export class MoveTree<S> {
  readonly root: TreeNode<S>;

  /** `advance` plays a move on a board, or answers null when the rules don't allow it there. */
  constructor(
    start: S,
    private readonly advance: (state: S, move: Move) => S | null,
  ) {
    this.root = { parent: null, move: null, state: start, children: [], comment: "" };
  }

  /**
   * Plays `move` from `from`, and answers the node it leads to: the one already there if the move
   * was tried before, so a line is never in the tree twice, or a new one, which starts a variation
   * unless `from` had no move after it yet. Null when the rules don't allow the move. `made` is
   * the board the move makes, when the caller has played it already, so it isn't played twice.
   */
  play(from: TreeNode<S>, move: Move, made?: S): TreeNode<S> | null {
    const tried = from.children.find((child) => sameMove(child.move!, move));
    if (tried) return tried;
    const state = made ?? this.advance(from.state, move);
    if (state === null) return null;
    const node: TreeNode<S> = { parent: from, move, state, children: [], comment: "" };
    from.children.push(node);
    return node;
  }

  /** Takes `node` and everything after it out of the tree, and answers the node before it. */
  remove(node: TreeNode<S>): TreeNode<S> {
    const parent = node.parent;
    if (!parent) throw new Error("the start of the board can't be taken out");
    parent.children.splice(parent.children.indexOf(node), 1);
    return parent;
  }
}

/** Whether two moves are the same: both passes, or stones on the same point. */
export function sameMove(a: Move, b: Move): boolean {
  if (a.kind === "pass" || b.kind === "pass") return a.kind === b.kind;
  return a.x === b.x && a.y === b.y;
}

/** How many moves it took to reach `node`: 0 at the root. */
export function moveNumber(node: TreeNode<unknown>): number {
  let number = 0;
  for (let at = node.parent; at; at = at.parent) number++;
  return number;
}

/** The last node of the line `node` is on, going on from it. */
export function endOfLine<S>(node: TreeNode<S>): TreeNode<S> {
  let at = node;
  while (at.children[0]) at = at.children[0];
  return at;
}

/** The variation beside `node`, `step` places along among the moves tried from its parent; null past either end. */
export function sibling<S>(node: TreeNode<S>, step: number): TreeNode<S> | null {
  const siblings = node.parent?.children ?? [node];
  return siblings[siblings.indexOf(node) + step] ?? null;
}

/** Whether `node` is on the main line: the root's line. */
export function onMainLine(node: TreeNode<unknown>): boolean {
  for (let at = node; at.parent; at = at.parent) {
    if (at.parent.children[0] !== at) return false;
  }
  return true;
}

/** `root` and every node after it, each before the moves tried from it. */
export function* everyNode<S>(root: TreeNode<S>): Generator<TreeNode<S>> {
  yield root;
  for (const child of root.children) yield* everyNode(child);
}

/** A node placed for drawing the tree: its column is its move number, its row its variation's. */
export interface Placed<S> {
  readonly node: TreeNode<S>;
  readonly column: number;
  readonly row: number;
}

/**
 * Where to draw each node. A line goes along its row. The variations off it are placed after it,
 * those nearest its end first, each one whole, its own variations included, before the next, and
 * each on the next row free. So the link from a line down to a variation passes only the rows of
 * variations further along, and never crosses another line.
 */
export function layout<S>(root: TreeNode<S>): { placed: Placed<S>[]; rows: number; columns: number } {
  const placed: Placed<S>[] = [];
  let rows = 0;
  const placeLine = (start: TreeNode<S>, column: number): void => {
    const row = rows++;
    const line: Placed<S>[] = [];
    for (let node: TreeNode<S> | undefined = start, at = column; node; node = node.children[0], at++) {
      line.push({ node, column: at, row });
    }
    placed.push(...line);
    for (const { node, column: at } of line.reverse()) {
      for (const variation of node.children.slice(1)) placeLine(variation, at + 1);
    }
  };
  placeLine(root, 0);
  const columns = 1 + Math.max(...placed.map((p) => p.column));
  return { placed, rows, columns };
}
