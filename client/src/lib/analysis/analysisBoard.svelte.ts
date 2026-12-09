// One analysis: a position worth going over, and every move tried from it, kept as a tree (./tree.svelte.ts).
// It's opened from a finished game, whose moves are its main line and can't be deleted; from a
// review of one, which the server keeps; from an SGF file; or on an empty board. Moves go into the
// tree from the move shown, each position can be commented on, and the whole tree can be written
// out as SGF. Each node keeps its position, and a position is analysed only when it's shown.
//
// A review's board is shared with everyone in its room (../review/reviewRoom.svelte.ts), which
// hears of every step and change through `Sharing`. While someone else leads, this board follows
// them: it goes where they go (`follow`), takes in their tree (`takeShared`), and does nothing at
// a press of its own.
//
// Kept apart from the analysis page, which shows it and does what needs a browser (fetching,
// files, asking, keys), so it can be tested without a page: the rules are passed in, and stood in
// for in the tests. Opening something else makes a new AnalysisBoard.

import { marked, type Marked } from "../board/marking";
import { boardOf, emptyPosition, isStep, type Board, type Move, type Position, type Rules, type Step } from "../board/rules";
import { applySetup } from "../board/setup";
import type { GameRecord } from "../live/wire";
import { reconcile } from "./reconcile";
import { gameLine, readRecord, replay, resultForRecord, SgfError, writeRecord, type DeadAt, type GameInfo, type SgfRecord } from "./sgf";
import { MoveTree, endOfLine, everyNode, inTree, moveNumber, sibling, type NodeAction, type Spot, type TreeNode } from "./tree.svelte";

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
  /** This board, which leads, showed another node: a move played that was there already, or a step. */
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
  /** The game's own moves, which can't be deleted from its review: the start, for any other. */
  readonly #played: ReadonlySet<TreeNode>;
  readonly #rules: AnalysisRules;
  /** The review this board is shared in, if it is. */
  #sharing: Sharing | null = null;
  /** A file's stones agreed dead, by their index on the board at the node they're noted on. */
  #fileDead: { readonly at: TreeNode; readonly stones: readonly number[] } | null = null;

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
    if (record.dead) {
      const found = deadIn(board.tree.root, record.dead);
      if (found) board.#fileDead = found;
      else problems.push("Some of the stones it marks dead aren't on its board, so none are shown dead.");
    }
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

  /** How many lines leave another: every move tried but the first from each board. */
  get linesTried(): number {
    let lines = 0;
    for (const node of everyNode(this.tree.root)) lines += Math.max(0, node.children.length - 1);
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
   * At the end of a game whose players marked stones dead and agreed, its last board with those
   * stones taken off, and drawn crossed, as they agreed it: the score it ended with. Null at any
   * other node.
   */
  markedAt(node: TreeNode): Marked | null {
    if (this.#fileDead) return node === this.#fileDead.at ? marked(this.#rules, this.boardAt(node), this.#fileDead.stones) : null;
    if (this.origin.kind !== "game" && this.origin.kind !== "review") return null;
    const { dead, moves } = this.origin.record;
    if (dead.length === 0 || !this.#played.has(node) || moveNumber(node) !== moves.length) return null;
    return marked(this.#rules, this.boardAt(node), dead);
  }

  /** Whether this board follows someone else's, in a review: it shows only what they do, and a press does nothing. */
  get following(): boolean {
    return !!this.#sharing && !this.#sharing.leading;
  }

  /** Whether the move shown can be deleted: it isn't the start, or one of the game's own moves, and this board isn't following. */
  get canDelete(): boolean {
    return !this.following && !this.#played.has(this.current);
  }

  /** How many positions come after the one shown, in every line from it: what deleting it takes too. */
  get after(): number {
    return [...everyNode(this.current)].length - 1;
  }

  /** Shows a node's board, if there is such a node, as a press on this page: none, while it follows. */
  show(node: TreeNode | null | undefined): void {
    if (!node || this.following) return;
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
    if (this.over || this.following) return false;
    const tried = this.current.children.length;
    const next = this.tree.play(this.current, move, made && spotAfter(made));
    if (!next) return false;
    if (this.current.children.length === tried) {
      // It was there already: playing it is a step.
      this.show(next);
      return true;
    }
    this.current = next;
    this.changed = true;
    this.#sharing?.edited(false);
    return true;
  }

  /** Deletes the move shown, and everything after it, from the tree, and shows the move before it. */
  deleteFromHere(): void {
    if (!this.canDelete) return;
    this.current = this.tree.remove(this.current);
    this.changed = true;
    this.#sharing?.edited(false);
  }

  /** Says `text` of the position shown. */
  comment(text: string): void {
    if (this.following) return;
    this.current.comment = text;
    this.changed = true;
    this.#sharing?.edited(true);
  }

  // ---- In a review ----

  /** Shares this board in a review, which hears of every step and change from now on; or stops, with null. */
  share(sharing: Sharing | null): void {
    this.#sharing = sharing;
  }

  /** Shows a node, following the leader: for the review itself, which doesn't hear of it. */
  follow(node: TreeNode): void {
    this.current = node;
  }

  /**
   * Takes in the review's tree, as SGF, or null for the game's own moves. If the node shown has
   * gone, the nearest node before it still there is shown.
   */
  takeShared(tree: string | null): void {
    if (this.origin.kind !== "review") throw new Error("only a review's board is shared");
    const record = tree === null ? gameLine(this.origin.record) : readRecord(tree);
    reconcile(this.tree, record);
    let shown = this.current;
    while (!inTree(this.tree.root, shown) && shown.parent) shown = shown.parent;
    this.current = shown;
  }

  /** The review's tree as SGF, as the room keeps it. */
  reviewRecord(): string {
    return writeRecord(this.tree.root, this.#info(), this.#rules.version);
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
    return { name, text: writeRecord(this.tree.root, this.#info(), this.#rules.version, this.#deadAt()) };
  }

  /** Where the game ended with stones agreed dead, if it did: its last move, and those stones. */
  #deadAt(): DeadAt | undefined {
    if (this.#fileDead) {
      const { at, stones } = this.#fileDead;
      if (!inTree(this.tree.root, at)) return undefined;
      return { at, stones: stones.map((stone) => at.state.position.stones[stone]!) };
    }
    if (this.origin.kind !== "game" && this.origin.kind !== "review") return undefined;
    const { dead, moves } = this.origin.record;
    const end = dead.length > 0 ? [...this.#played].find((node) => moveNumber(node) === moves.length) : undefined;
    if (!end) return undefined;
    const { stones } = end.state.position;
    return { at: end, stones: dead.map((stone) => stones[stone]!) };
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
 * The node a record's stones agreed dead are noted on, `along` nodes down the main line from
 * `root`, and their indices on its board: null if that node didn't replay, or a stone isn't on it.
 */
function deadIn(root: TreeNode, dead: NonNullable<SgfRecord["dead"]>): { at: TreeNode; stones: number[] } | null {
  let at: TreeNode | undefined = root;
  for (let k = 0; k < dead.along && at; k++) at = at.children[0];
  if (!at) return null;
  const { stones } = at.state.position;
  const indices = dead.stones.map(({ x, y }) => stones.findIndex((stone) => stone.x === x && stone.y === y));
  return indices.every((index) => index >= 0) ? { at, stones: [...new Set(indices)] } : null;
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
