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
import { boardOf, emptyPosition, isStep, type Board, type Color, type Move, type Point, type Position, type Rules, type Step, type Stone } from "../board/rules";
import { applySetup, setPoint, type SetupEdit } from "../board/setup";
import type { GameRecord } from "../live/wire";
import { reconcile } from "./reconcile";
import { gameLine, readRecord, replay, resultForRecord, SgfError, writeRecord, type DeadAt, type GameInfo, type SgfRecord } from "./sgf";
import { MoveTree, endOfLine, everyNode, inTree, moveNumber, pathTo, sibling, type NodeAction, type Spot, type TreeNode } from "./tree.svelte";

/** What an analysis uses of the rules: to play moves, to find where a stone set up fits, and to say which rules wrote a record. */
export type AnalysisRules = Pick<Rules, "version" | "analyze" | "snap" | "play">;

/** What an analysis was opened from. */
export type Origin =
  | { readonly kind: "game"; readonly id: string; readonly record: GameRecord }
  | ReviewOrigin
  | { readonly kind: "file"; readonly name: string; readonly info: GameInfo }
  | { readonly kind: "empty" };

/**
 * A review: of a finished game, whose record it has, or of a tree alone, such as an SGF file's,
 * whose players and result its tree says (`info`).
 */
export type ReviewOrigin =
  | { readonly kind: "review"; readonly key: string; readonly game: number; readonly record: GameRecord }
  | { readonly kind: "review"; readonly key: string; readonly game: null; readonly record: null; readonly info: GameInfo };

/** What a press puts on the board while it's being set up: a stone of either side, or nothing. */
export type SetupTool = Color | "erase";

/**
 * What a press setting up the board would do: the setup it would make, the board that leaves, and
 * the stone it changes, `off` when it takes it away. Or, in words, why it can't.
 */
export type SetupPress =
  | { readonly edit: SetupEdit; readonly board: Board; readonly stone: Stone; readonly off: boolean }
  | { readonly refused: string };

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
  /**
   * The stones the game's players agreed were dead, by index on the board of `at`: its last move,
   * or for a file, the node that notes them. Null if none were.
   */
  #dead: { readonly at: TreeNode; readonly stones: readonly number[] } | null;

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
   *
   * A review with no game, of a tree alone, has only `tree`: it starts from the board the tree
   * starts from, nothing in it is the game's own, and it's shown at the end of its main line, with
   * the stones its tree notes as agreed dead.
   */
  static ofReview(rules: AnalysisRules, key: string, game: number | null, record: GameRecord | null, tree: string | null): AnalysisBoard {
    if (game === null || record === null) {
      if (tree === null) throw new SgfError("A review with no game has no tree");
      const read = readRecord(tree);
      if (!rules.analyze(read.position).playable) throw new SgfError("Its starting position isn't playable");
      const board = new AnalysisBoard(rules, read.position, { kind: "review", key, game: null, record: null, info: read.info }, []);
      board.takeShared(tree);
      board.current = endOfLine(board.tree.root);
      if (read.dead) board.#dead = deadIn(board.tree.root, read.dead);
      return board;
    }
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
      if (found) board.#dead = found;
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
    const dead = origin.kind === "game" || origin.kind === "review" ? (origin.record?.dead ?? []) : [];
    this.#dead = dead.length > 0 ? { at: node, stones: dead } : null;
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

  /** The stones agreed dead on `node`'s board, by index: some only where the game ended with them, as its record or file says. */
  deadAt(node: TreeNode): readonly number[] {
    return node === this.#dead?.at ? this.#dead.stones : [];
  }

  /**
   * At the end of a game whose players marked stones dead and agreed, its last board with those
   * stones taken off, and drawn crossed, as they agreed it: the score it ended with. Null at any
   * other node.
   */
  markedAt(node: TreeNode): Marked | null {
    const dead = this.deadAt(node);
    return dead.length > 0 ? marked(this.#rules, this.boardAt(node), dead) : null;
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

  // ---- Setting the board up ----
  //
  // Stones put on and taken off by hand, and whose turn it is, go into one setup node, as in Sabaki:
  // the one shown, while it's a setup with nothing after it, or else a new one after the node shown.
  // A setup that's put back as it was goes away. One made here always says whose turn it is (PL), so
  // it reads back from SGF exactly as it was made: without it, a reader takes the turn from the next
  // move, and a review's other pages would hold a setup that isn't the same as the leader's.

  /** The setup the node shown holds, if it can still be changed where it is: it has nothing after it. */
  #setupHere(): SetupEdit | null {
    const { action, children } = this.current;
    return action?.kind === "setup" && children.length === 0 ? action.edit : null;
  }

  /** The setup a change starts from: the one shown, if it can be changed in place, saying whose turn it is; or one that changes nothing. */
  #setupBase(): SetupEdit {
    const from = this.#setupFrom();
    const edit = this.#setupHere() ?? { add: [], remove: [], toMove: null };
    return { ...edit, toMove: edit.toMove ?? from.toMove };
  }

  /** The board a setup changes: the one before the node shown when that's changed in place, or else its own. */
  #setupFrom(): Position {
    return this.#setupHere() ? this.current.parent!.state.position : this.current.state.position;
  }

  /**
   * What a press with `tool` at `at` would do to the board shown. On a stone, its own side or the
   * eraser takes it off, and the other side turns it over, as in Sabaki and CGoban; elsewhere a stone
   * goes on the point nearest that it fits. Null when it would do nothing: erasing where there's no stone.
   */
  setupPress(tool: SetupTool, at: Point): SetupPress | null {
    if (this.following) return null;
    const now = this.current.state.position;
    const edit = this.#setupBase();
    const from = this.#setupFrom();
    const hit = stoneUnder(now, at);
    let stone: Stone;
    let off: boolean;
    if (hit) {
      off = tool === "erase" || tool === hit.c;
      stone = off ? hit : { ...hit, c: tool as Color };
    } else {
      if (tool === "erase") return null;
      const spot = this.#rules.snap({ ...now, toMove: tool }, at);
      if (!spot) return { refused: "No stone fits there." };
      stone = { x: spot.x, y: spot.y, c: tool };
      off = false;
    }
    const next = setPoint(edit, from, stone, off ? null : stone);
    const position = applySetup(from, next);
    const analysis = this.#rules.analyze(position);
    if (!analysis.playable) return { refused: "The board couldn't be played on set up like that." };
    return { edit: next, board: { position, analysis, last: null }, stone, off };
  }

  /** Makes it `color`'s turn on the board shown, setting it up. */
  setTurn(color: Color): void {
    this.setUp({ ...this.#setupBase(), toMove: color });
  }

  /**
   * Sets the board shown up by `edit`, a setup of the board it changes, from `setupPress`: in place,
   * or as a new node after it. False if the rules don't allow it.
   */
  setUp(edit: SetupEdit): boolean {
    if (this.following) return false;
    // Whether it leaves the board as it was.
    const same = edit.add.length === 0 && edit.remove.length === 0 && (edit.toMove ?? this.#setupFrom().toMove) === this.#setupFrom().toMove;
    let node: TreeNode | null;
    if (this.#setupHere()) {
      // Put back as it was, it goes, unless something's said of it: then it stays, as a note.
      node = !same
        ? this.tree.replace(this.current, { kind: "setup", edit })
        : this.current.comment.trim()
          ? this.tree.replace(this.current, { kind: "note" })
          : this.tree.remove(this.current);
    } else {
      if (same) return true;
      node = this.tree.append(this.current, { kind: "setup", edit });
    }
    if (!node) return false;
    this.current = node;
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
    if (tree === null && !this.origin.record) throw new SgfError("A review with no game has no tree");
    const record = tree === null ? gameLine(this.origin.record!) : readRecord(tree);
    reconcile(this.tree, record);
    let shown = this.current;
    while (!inTree(this.tree.root, shown) && shown.parent) shown = shown.parent;
    this.current = shown;
  }

  /**
   * The review's tree as SGF, as the room keeps it. A review with no game keeps the stones agreed
   * dead in its tree, which is all it has; a game's review has them in the game's record.
   */
  reviewRecord(): string {
    const origin = this.origin;
    const dead = origin.kind === "review" && !origin.record ? this.#deadAt() : undefined;
    return writeRecord(this.tree.root, this.#info(), this.#rules.version, dead);
  }

  /**
   * What to keep as a review of its own, with no game: a title, the whole tree as SGF, and the
   * node it opens on, the one shown, as the steps to it from the start.
   */
  toReview(title: string): { title: string; tree: string; at: number[] } {
    return { title, tree: this.sgf().text, at: pathTo(this.current) };
  }

  /** A title for this analysis kept as a review: who played, if it says, or else `otherwise`. */
  reviewTitle(otherwise: string): string {
    const { black, white } = this.#info();
    return black && white ? `${black} vs ${white}` : otherwise;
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

  /** Where the game ended with stones agreed dead, if it did and that move is still in the tree: the move, and those stones. */
  #deadAt(): DeadAt | undefined {
    const dead = this.#dead;
    if (!dead || !inTree(this.tree.root, dead.at)) return undefined;
    const { stones } = dead.at.state.position;
    return { at: dead.at, stones: dead.stones.map((stone) => stones[stone]!) };
  }

  /** Who played, and how it ended, as far as this analysis says: a game's record, or its tree's. */
  get info(): GameInfo {
    return this.#info();
  }

  /** What a record of this analysis says of its game: its players and result, for a game or a review of one. */
  #info(): GameInfo {
    const origin = this.origin;
    switch (origin.kind) {
      case "review":
      case "game": {
        if (!origin.record) return origin.info;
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
  const stones = indicesOf(dead.stones, at.state.position);
  return stones && { at, stones };
}

/** Which of `position`'s stones are at `points`, by index: null if a point has none. */
export function indicesOf(points: readonly Point[], position: Position): number[] | null {
  const indices = points.map(({ x, y }) => position.stones.findIndex((stone) => stone.x === x && stone.y === y));
  return indices.includes(-1) ? null : [...new Set(indices)];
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

/** The stone whose disc holds `at`, the nearest if more than one does: null if none does. */
function stoneUnder(position: Position, at: Point): Stone | null {
  let found: Stone | null = null;
  let nearest = position.radius;
  for (const stone of position.stones) {
    const distance = Math.hypot(stone.x - at.x, stone.y - at.y);
    if (distance <= nearest) {
      nearest = distance;
      found = stone;
    }
  }
  return found;
}

/** The spot a move led to. */
function spotAfter(step: Step): Spot {
  return { position: step.after, last: step };
}
