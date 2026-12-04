// One analysis: a position worth going over, and every move tried from it, kept as a tree (./tree.svelte.ts).
// It's opened from a finished game, whose moves are its main line and can't be deleted; from a
// review of one, which the server keeps; from an SGF file; or on an empty board. Moves go into the
// tree from the move shown, each position can be commented on, and the whole tree can be written
// out as SGF. Each node keeps its position, and a position is analysed only when it's shown.
//
// A review's board is shared with everyone in its room (../review/reviewRoom.svelte.ts), which
// hears of every step and change through `Sharing`. While someone else leads, what this board does
// is its own: a move tried here is kept apart (`own`), on this board alone, and the leader's tree
// comes in around it (`takeShared`).
//
// Kept apart from the analysis page, which shows it and does what needs a browser (fetching,
// files, asking, keys), so it can be tested without a page: the rules are passed in, and stood in
// for in the tests. Opening something else makes a new AnalysisBoard.

import { boardOf, emptyPosition, isStep, type Board, type Move, type Position, type Rules, type Step } from "../board/rules";
import { applySetup } from "../board/setup";
import type { GameRecord } from "../live/wire";
import { SvelteSet } from "svelte/reactivity";
import { reconcile } from "./reconcile";
import { gameLine, readRecord, replay, resultForRecord, SgfError, writeRecord, type GameInfo } from "./sgf";
import {
  MoveTree,
  endOfLine,
  everyNode,
  inTree,
  moveNumber,
  nodeAt,
  pathTo,
  sibling,
  type NodeAction,
  type Spot,
  type TreeNode,
} from "./tree.svelte";

/** What an analysis uses of the rules: to play moves, and to say which rules wrote a record. */
export type AnalysisRules = Pick<Rules, "version" | "analyze" | "play">;

/** What an analysis was opened from. */
export type Origin =
  | { readonly kind: "game"; readonly id: string; readonly record: GameRecord }
  | { readonly kind: "review"; readonly key: string; readonly game: number; readonly record: GameRecord }
  | { readonly kind: "file"; readonly name: string; readonly info: GameInfo }
  | { readonly kind: "empty" };

/**
 * How a review's board is shared: whether it leads, and what to tell the review when it moves or
 * changes. See ../review/reviewRoom.svelte.ts.
 */
export interface Sharing {
  /** Whether this board leads, so what's done on it is the review's. */
  readonly leading: boolean;
  /** A press on this page showed another node: a move played that was there already, or a step. */
  moved(): void;
  /** The review's tree changed on this board, which leads: `note` when only what's said of a node did. */
  edited(note: boolean): void;
}

export class AnalysisBoard {
  readonly origin: Origin;
  readonly tree: MoveTree;
  /** The node whose board is shown. */
  current: TreeNode;
  /** Whether moves or comments were added or deleted since it was opened. */
  changed = false;
  /** The moves on this board alone, tried while someone else leads its review. */
  readonly own = new SvelteSet<TreeNode>();
  /** The game's own moves, which can't be deleted from its review: the start, for any other. */
  readonly #played: ReadonlySet<TreeNode>;
  readonly #rules: AnalysisRules;
  /** The review this board is shared in, if it is. */
  #sharing: Sharing | null = null;

  /** An empty board this many stones across, with this radius and komi. */
  static empty(rules: AnalysisRules, radius: number, komi: number): AnalysisBoard {
    return new AnalysisBoard(rules, emptyPosition(radius, komi), { kind: "empty" }, []);
  }

  /** A finished game, its moves the main line, shown at its last move. Throws if the rules here won't replay it. */
  static ofGame(rules: AnalysisRules, id: string, record: GameRecord): AnalysisBoard {
    return new AnalysisBoard(rules, emptyPosition(record.radius, record.komi), { kind: "game", id, record }, record.moves);
  }

  /**
   * A review of a finished game: the game's moves, its main line, and `tree`, the review's tree as
   * SGF, or null while it's the game's own moves. Shown at the game's last move. Throws if the rules
   * here won't replay the game, or SgfError if the tree can't be read.
   */
  static ofReview(rules: AnalysisRules, key: string, game: number, record: GameRecord, tree: string | null): AnalysisBoard {
    const origin: Origin = { kind: "review", key, game, record };
    const board = new AnalysisBoard(rules, emptyPosition(record.radius, record.komi), origin, record.moves);
    board.takeShared(tree);
    return board;
  }

  /**
   * An SGF file's tree, shown at the end of its main line, and what of it wasn't opened, in words.
   * Throws SgfError when the file isn't a record that can be opened.
   */
  static ofFile(rules: AnalysisRules, name: string, text: string): { board: AnalysisBoard; problems: string[] } {
    const record = readRecord(text);
    if (!rules.analyze(record.position).playable) throw new SgfError("Its starting position isn't playable");
    const board = new AnalysisBoard(rules, record.position, { kind: "file", name, info: record.info }, []);
    const problems = replay(board.tree, record);
    board.current = endOfLine(board.tree.root);
    return { board, problems };
  }

  private constructor(rules: AnalysisRules, position: Position, origin: Origin, mainLine: readonly Move[]) {
    this.origin = origin;
    this.#rules = rules;
    this.tree = new MoveTree({ position, last: null }, stepWith(rules));
    let node = this.tree.root;
    const along = new Set([node]);
    for (const move of mainLine) {
      const next = this.tree.play(node, move);
      if (!next) throw new Error("This game doesn't replay with the rules this page runs. Reloading may help.");
      node = next;
      along.add(node);
    }
    this.#played = along;
    this.current = $state.raw(node);
  }

  /** Whether nothing has been played from the start yet. */
  get untouched(): boolean {
    return this.tree.root.children.length === 0;
  }

  /** How many moves the main line has: the game's, for a game's review. */
  get mainLineMoves(): number {
    return moveNumber(endOfLine(this.tree.root));
  }

  /** How many lines leave another: every move tried but the first from each board, leaving out this board's own. */
  get linesTried(): number {
    let lines = 0;
    for (const node of everyNode(this.tree.root)) {
      const shared = node.children.filter((child) => !this.own.has(child)).length;
      lines += Math.max(0, shared - 1);
    }
    return lines;
  }

  /** Whether the board shown ended its game, so no move can follow it. */
  get over(): boolean {
    return this.current.state.last?.finished ?? false;
  }

  /** A node's position, analysed, as a page draws it. */
  boardAt(node: TreeNode): Board {
    return boardOf(this.#rules, node.state.position, node.state.last);
  }

  /**
   * Whether the move shown can be deleted: it isn't the start, or one of the game's own moves, and
   * in a review someone else leads, it's one of this board's own.
   */
  get canDelete(): boolean {
    return !this.#played.has(this.current) && (this.#mayEdit || this.own.has(this.current));
  }

  /** Whether what's said of a position can be written here: in a review, only by whoever leads. */
  get canNote(): boolean {
    return this.#mayEdit;
  }

  /** Whether what's done to the tree here is the tree's: on a board of its own, or one that leads its review. */
  get #mayEdit(): boolean {
    return this.#sharing?.leading ?? true;
  }

  /** How many positions come after the one shown, in every line from it: what deleting it takes too. */
  get after(): number {
    return [...everyNode(this.current)].length - 1;
  }

  /** Shows a node's board, if there is such a node, as a press on this page. */
  show(node: TreeNode | null | undefined): void {
    if (!node) return;
    this.current = node;
    this.#sharing?.moved();
  }

  back(): void {
    this.show(this.current.parent);
  }

  /** On along the line shown. */
  on(): void {
    this.show(this.current.children[0]);
  }

  /** To the variation before or after this one, among the moves tried from the same board. */
  beside(step: -1 | 1): void {
    this.show(sibling(this.current, step));
  }

  /** `count` nodes on along the line shown, or back if it's less than 0, as far as there are. */
  walk(count: number): void {
    let node = this.current;
    for (let left = Math.abs(count); left > 0; left--) {
      const next = count < 0 ? node.parent : node.children[0];
      if (!next) break;
      node = next;
    }
    this.show(node);
  }

  toStart(): void {
    this.show(this.tree.root);
  }

  toEnd(): void {
    this.show(endOfLine(this.current));
  }

  /**
   * Plays `move` from the board shown, and shows where it leads: `made` is the board it makes, if
   * the rules have played it already. False if it can't be played.
   */
  play(move: Move, made?: Step): boolean {
    if (this.over) return false;
    const tried = this.current.children.length;
    const next = this.tree.play(this.current, move, made && spotAfter(made));
    if (!next) return false;
    if (this.current.children.length === tried) {
      // It was there already: playing it is a step.
      this.show(next);
      return true;
    }
    if (!this.#mayEdit || this.own.has(this.current)) this.own.add(next);
    this.current = next;
    this.changed = true;
    if (this.own.has(next)) this.#sharing?.moved();
    else this.#sharing?.edited(false);
    return true;
  }

  /** Deletes the move shown, and everything after it, from the tree, and shows the move before it. */
  deleteFromHere(): void {
    if (!this.canDelete) return;
    const deleted = this.current;
    const wasOwn = this.own.has(deleted);
    for (const node of everyNode(deleted)) this.own.delete(node);
    this.current = this.tree.remove(deleted);
    this.changed = true;
    if (wasOwn) this.#sharing?.moved();
    else this.#sharing?.edited(false);
  }

  /** Says `text` of the position shown. */
  comment(text: string): void {
    if (!this.canNote) return;
    this.current.comment = text;
    this.changed = true;
    this.#sharing?.edited(true);
  }

  // ---- In a review ----

  /** Shares this board in a review, which hears of every step and change from now on; or stops, with null. */
  share(sharing: Sharing | null): void {
    this.#sharing = sharing;
  }

  /** Shows a node without telling the review: for the review itself, taking the board to its leader. */
  follow(node: TreeNode): void {
    this.current = node;
  }

  /** Whether a node is the review's: not one of this board's own. */
  readonly isShared = (node: TreeNode): boolean => !this.own.has(node);

  /** The last node before `node` that's the review's, or `node` itself if it is. */
  sharedFrom(node: TreeNode): TreeNode {
    let at = node;
    while (this.own.has(at) && at.parent) at = at.parent;
    return at;
  }

  /** The review's way to a node of its own, as the review's room says it: see `pathTo`. */
  sharedPath(node: TreeNode): number[] {
    return pathTo(this.sharedFrom(node), this.isShared);
  }

  /** The way to a node on this whole board, its own moves counted as the review's: for a review started from it. */
  wholePath(node: TreeNode): number[] {
    return pathTo(node);
  }

  /** The review's node at the end of `path`, or null if its tree has none there. */
  sharedAt(path: readonly number[]): TreeNode | null {
    return nodeAt(this.tree.root, path, this.isShared);
  }

  /**
   * Takes in the review's tree, as SGF, or null for the game's own moves, around this board's own
   * moves. If the node shown has gone, the nearest node before it still there is shown, and any of
   * this board's own moves that went with it are no longer its own.
   */
  takeShared(tree: string | null): void {
    if (this.origin.kind !== "review") throw new Error("only a review's board is shared");
    const record = tree === null ? gameLine(this.origin.record) : readRecord(tree);
    reconcile(this.tree, record, (node) => this.own.has(node));
    for (const node of this.own) if (!inTree(this.tree.root, node)) this.own.delete(node);
    let shown = this.current;
    while (!inTree(this.tree.root, shown) && shown.parent) shown = shown.parent;
    this.current = shown;
  }

  /** Takes this board's own moves out of the tree, and shows the review's node they were tried from. */
  dropOwn(): void {
    this.current = this.sharedFrom(this.current);
    for (const node of this.own) if (!this.own.has(node.parent!)) this.tree.remove(node);
    this.own.clear();
  }

  /** Makes this board's own moves the review's: they're what someone handed the lead brings to it. */
  shareOwn(): void {
    this.own.clear();
  }

  /** The review's tree as SGF: all of it, without this board's own moves, or with them when `withOwn`. */
  reviewRecord(withOwn = false): string {
    return writeRecord(this.tree.root, this.#info(), this.#rules.version, withOwn ? undefined : this.isShared);
  }

  /** The whole tree as an SGF file: its name, and what it says, players and result included. */
  sgf(): { name: string; text: string } {
    const origin = this.origin;
    const name =
      origin.kind === "game"
        ? `vo-game-${origin.id}.sgf`
        : origin.kind === "review"
          ? `vo-review-${origin.key}.sgf`
          : origin.kind === "file"
            ? origin.name
            : "vo-analysis.sgf";
    return { name, text: writeRecord(this.tree.root, this.#info(), this.#rules.version) };
  }

  /** What a record of this analysis says of its game: its players and result, for a game or a review of one. */
  #info(): GameInfo {
    const origin = this.origin;
    switch (origin.kind) {
      case "game":
      case "review": {
        const { black, white, result } = origin.record;
        return { black: black.name, white: white.name, result: resultForRecord(result) };
      }
      case "file":
        return origin.info;
      case "empty":
        return {};
    }
  }
}

/**
 * How an analysis's tree takes each step, by `rules`: the spot an action leads to, or null when the
 * rules don't allow it. That's a move that isn't its side's turn or can't be played there, or a
 * setup that leaves a board they can't play on. A note leaves the board as it was.
 */
export function stepWith(rules: AnalysisRules): (spot: Spot, action: NodeAction) => Spot | null {
  return (spot, action) => {
    switch (action.kind) {
      case "move": {
        const { color, ...move } = action.move;
        if (color !== spot.position.toMove) return null;
        const step = rules.play(spot.position, move);
        return isStep(step) ? spotAfter(step) : null;
      }
      case "setup": {
        const position = applySetup(spot.position, action.edit);
        return rules.analyze(position).playable ? { position, last: null } : null;
      }
      case "note":
        return spot;
    }
  };
}

/** The spot a move led to. */
function spotAfter(step: Step): Spot {
  return { position: step.after, last: step };
}
