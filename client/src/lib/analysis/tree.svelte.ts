// An analysis's positions, as a tree. The root is the board it starts from; every other node holds
// what was done to the board before it, and the board that made: a move played, stones set on it
// by hand (a setup, as an SGF record can hold), or nothing, for a node that's only there for what's
// said of it (a note). A node's first child is the line it goes on with: from the root, that's the
// main line, and every other child starts a variation. The tree knows nothing of the rules: it's
// given a way to take each step, and keeps whatever that returns.

import type { Move, PlayedMove, Position, Step } from "../board/rules";
import type { SetupEdit } from "../board/setup";

/** A board in the tree, with the move that led to it: null at the start, and after a setup. */
export interface Spot {
  readonly position: Position;
  readonly last: Step | null;
}

/** What was done to the board before a node, to make the node's. */
export type NodeAction =
  | { readonly kind: "move"; readonly move: PlayedMove }
  | { readonly kind: "setup"; readonly edit: SetupEdit }
  | { readonly kind: "note" };

/**
 * A position in the tree. Its moves on and what's said of it are reactive state, so whatever reads
 * them (the moves counted, the tree drawn, its marks) follows the tree as it changes, and only what
 * reads them: a comment typed changes its own mark, not the tree's layout. What made the position,
 * and its board, never change. Only the root has no parent, and no action.
 */
export class TreeNode {
  /** The ways on from here, the line this one goes on with first. */
  readonly children: TreeNode[] = $state([]);
  /** What was said about this position. */
  comment = $state("");

  constructor(
    readonly parent: TreeNode | null,
    /** What was done to the board before this node, to make this node's. */
    readonly action: NodeAction | null,
    /** The board this node shows: the one before it, when it's a note. */
    readonly state: Spot,
  ) {}
}

export class MoveTree {
  readonly root: TreeNode;

  /** `step` makes the board an action leads to, or answers null when the rules don't allow it. */
  constructor(
    start: Spot,
    private readonly step: (spot: Spot, action: NodeAction) => Spot | null,
  ) {
    this.root = new TreeNode(null, null, start);
  }

  /**
   * Plays `move` from `from`, for whoever's turn it is there, and answers the node it leads to: the
   * one already there if the move was tried before, so a line is never in the tree twice, or a new
   * one, which starts a variation unless `from` had nothing after it yet. Null when the rules don't
   * allow the move. `made` is the board the move makes, when the caller has played it already, so
   * it isn't played twice.
   */
  play(from: TreeNode, move: Move, made?: Spot): TreeNode | null {
    const tried = from.children.find(({ action }) => action?.kind === "move" && sameMove(action.move, move));
    if (tried) return tried;
    return this.append(from, { kind: "move", move: { ...move, color: from.state.position.toMove } }, made);
  }

  /**
   * Adds a node for `action` after `from`, even when one for the same action is there already: a
   * record can try the same move twice, with different things said after each. Null when the rules
   * don't allow it. `made` is the board it makes, when the caller has it already.
   */
  append(from: TreeNode, action: NodeAction, made?: Spot): TreeNode | null {
    const state = made ?? this.step(from.state, action);
    if (state === null) return null;
    const node = new TreeNode(from, action, state);
    from.children.push(node);
    return node;
  }

  /**
   * Puts a node for `action` in `node`'s place among the moves tried from its parent, keeping what's
   * said of it, and answers it: null when the rules don't allow it. `node` has nothing after it.
   */
  replace(node: TreeNode, action: NodeAction): TreeNode | null {
    const parent = node.parent;
    if (!parent || node.children.length > 0) throw new Error("only a node with nothing after it can be replaced");
    const state = this.step(parent.state, action);
    if (state === null) return null;
    const fresh = new TreeNode(parent, action, state);
    fresh.comment = node.comment;
    parent.children[parent.children.indexOf(node)] = fresh;
    return fresh;
  }

  /** Takes `node` and everything after it out of the tree, and answers the node before it. */
  remove(node: TreeNode): TreeNode {
    const parent = node.parent;
    if (!parent) throw new Error("the start of the board can't be deleted");
    parent.children.splice(parent.children.indexOf(node), 1);
    return parent;
  }
}

/** Whether two moves are the same: both passes, or stones on the same point. */
export function sameMove(a: Move, b: Move): boolean {
  if (a.kind === "pass" || b.kind === "pass") return a.kind === b.kind;
  return a.x === b.x && a.y === b.y;
}

/** How many moves it took to reach `node`, its own included: setups and notes aren't counted. 0 at the root. */
export function moveNumber(node: TreeNode): number {
  let number = 0;
  for (let at: TreeNode | null = node; at; at = at.parent) {
    if (at.action?.kind === "move") number++;
  }
  return number;
}

/** The last node of the line `node` is on, going on from it. */
export function endOfLine(node: TreeNode): TreeNode {
  let at = node;
  while (at.children[0]) at = at.children[0];
  return at;
}

/** The variation beside `node`, `step` places along among the moves tried from its parent; null past either end. */
export function sibling(node: TreeNode, step: number): TreeNode | null {
  const siblings = node.parent?.children ?? [node];
  return siblings[siblings.indexOf(node) + step] ?? null;
}

/** Whether `node` is on the main line: the root's line. */
export function onMainLine(node: TreeNode): boolean {
  for (let at = node; at.parent; at = at.parent) {
    if (at.parent.children[0] !== at) return false;
  }
  return true;
}

/**
 * The way to `node` from the start of its tree: the child taken at each step, 0 for the line, 1 for
 * the first variation, and so on.
 */
export function pathTo(node: TreeNode): number[] {
  const path: number[] = [];
  for (let at = node; at.parent; at = at.parent) path.push(at.parent.children.indexOf(at));
  return path.reverse();
}

/** The node `path` leads to from `root`, or null if there's none. */
export function nodeAt(root: TreeNode, path: readonly number[]): TreeNode | null {
  let at = root;
  for (const step of path) {
    const next = at.children[step];
    if (!next) return null;
    at = next;
  }
  return at;
}

/** Whether `node` is still in the tree whose start is `root`: nothing before it has been taken out. */
export function inTree(root: TreeNode, node: TreeNode): boolean {
  let at = node;
  for (; at.parent; at = at.parent) {
    if (!at.parent.children.includes(at)) return false;
  }
  return at === root;
}

/** `root` and every node after it, each before the moves tried from it. */
export function* everyNode(root: TreeNode): Generator<TreeNode> {
  yield root;
  for (const child of root.children) yield* everyNode(child);
}

/** A node placed for drawing the tree: its column is its depth, its row its variation's. */
export interface Placed {
  readonly node: TreeNode;
  readonly column: number;
  readonly row: number;
  /** How many moves it took to reach the node, as `moveNumber` says. */
  readonly moveNumber: number;
}

/**
 * Where to draw each node. A line goes along its row. The variations off it are placed after it,
 * those nearest its end first, each one whole, its own variations included, before the next, and
 * each on the next row free. So the link from a line down to a variation passes only the rows of
 * variations further along, and never crosses another line.
 */
export function layout(root: TreeNode): { placed: Placed[]; rows: number; columns: number } {
  const placed: Placed[] = [];
  let rows = 0;
  const placeLine = (start: TreeNode, column: number, movesBefore: number): void => {
    const row = rows++;
    const line: Placed[] = [];
    let moves = movesBefore;
    for (let node: TreeNode | undefined = start, at = column; node; node = node.children[0], at++) {
      if (node.action?.kind === "move") moves++;
      line.push({ node, column: at, row, moveNumber: moves });
    }
    placed.push(...line);
    for (const { node, column: at, moveNumber } of line.reverse()) {
      for (const variation of node.children.slice(1)) placeLine(variation, at + 1, moveNumber);
    }
  };
  placeLine(root, 0, 0);
  const columns = 1 + Math.max(...placed.map((p) => p.column));
  return { placed, rows, columns };
}
