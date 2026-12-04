// One analysis: a position worth going over, and every move tried from it, kept as a tree (./tree.ts).
// It's opened from a finished game, whose moves are its main line and can't be deleted; from an
// SGF file; or on an empty board. Moves go into the tree from the move shown, each position can
// be commented on, and the whole tree can be written out as SGF. Nothing is saved yet. Each node
// keeps its position, and a position is analysed only when it's shown.
//
// Kept apart from the analysis page, which shows it and does what needs a browser (fetching,
// files, asking, keys), so it can be tested without a page: the rules are passed in, and stood in
// for in the tests. Opening something else makes a new AnalysisBoard.

import { SvelteSet } from "svelte/reactivity";
import { boardOf, emptyPosition, isStep, type Board, type Move, type Position, type Rules, type Step } from "../board/rules";
import { applySetup } from "../board/setup";
import type { GameRecord } from "../live/wire";
import { readRecord, replay, resultForRecord, SgfError, writeRecord, type GameInfo } from "./sgf";
import { MoveTree, endOfLine, everyNode, moveNumber, sibling, type NodeAction, type Spot, type TreeNode } from "./tree";

/** What an analysis uses of the rules: to play moves, and to say which rules wrote a record. */
export type AnalysisRules = Pick<Rules, "version" | "analyze" | "play">;

/** What an analysis was opened from. */
export type Origin =
  | { readonly kind: "game"; readonly id: string; readonly record: GameRecord }
  | { readonly kind: "file"; readonly name: string; readonly info: GameInfo }
  | { readonly kind: "empty" };

export class AnalysisBoard {
  readonly origin: Origin;
  readonly tree: MoveTree;
  /** The node whose board is shown. */
  current: TreeNode;
  /** Changes whenever a move goes into the tree or is deleted: the tree itself isn't watched. */
  shape = $state(0);
  /** The positions something is said about, for the tree to mark. */
  readonly commented = new SvelteSet<TreeNode>();
  /** Whether moves or comments were added or deleted since it was opened. */
  changed = false;
  /** The game's own moves, which can't be deleted from its review: the start, for any other. */
  readonly #played: ReadonlySet<TreeNode>;
  readonly #rules: AnalysisRules;

  /** An empty board this many stones across, with this radius and komi. */
  static empty(rules: AnalysisRules, radius: number, komi: number): AnalysisBoard {
    return new AnalysisBoard(rules, emptyPosition(radius, komi), { kind: "empty" }, []);
  }

  /** A finished game, its moves the main line, shown at its last move. Throws if the rules here won't replay it. */
  static ofGame(rules: AnalysisRules, id: string, record: GameRecord): AnalysisBoard {
    return new AnalysisBoard(rules, emptyPosition(record.radius, record.komi), { kind: "game", id, record }, record.moves);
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
    for (const node of everyNode(board.tree.root)) if (node.comment.trim()) board.commented.add(node);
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
    void this.shape;
    return this.tree.root.children.length === 0;
  }

  /** How many moves the main line has: the game's, for a game's review. */
  get mainLineMoves(): number {
    void this.shape;
    return moveNumber(endOfLine(this.tree.root));
  }

  /** How many lines leave another: every move tried but the first from each board. */
  get linesTried(): number {
    void this.shape;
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

  /** Whether the move shown can be deleted: it isn't the start, or one of the game's own moves. */
  get canDelete(): boolean {
    return !this.#played.has(this.current);
  }

  /** How many positions come after the one shown, in every line from it: what deleting it takes too. */
  get after(): number {
    return [...everyNode(this.current)].length - 1;
  }

  /** Shows a node's board, if there is such a node. */
  show(node: TreeNode | null | undefined): void {
    if (node) this.current = node;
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
    const next = this.tree.play(this.current, move, made && spotAfter(made));
    if (!next) return false;
    this.current = next;
    this.#changed();
    return true;
  }

  /** Deletes the move shown, and everything after it, from the tree, and shows the move before it. */
  deleteFromHere(): void {
    if (!this.canDelete) return;
    for (const node of everyNode(this.current)) this.commented.delete(node);
    this.current = this.tree.remove(this.current);
    this.#changed();
  }

  /** Says `text` of the position shown. */
  comment(text: string): void {
    const node = this.current;
    node.comment = text;
    this.changed = true;
    // Adding what's there already, or deleting what isn't, changes nothing, so the tree is redrawn
    // only when a mark comes or goes.
    if (text.trim()) this.commented.add(node);
    else this.commented.delete(node);
  }

  /** The whole tree as an SGF file: its name, and what it says, players and result included. */
  sgf(): { name: string; text: string } {
    const origin = this.origin;
    const info: GameInfo =
      origin.kind === "game"
        ? { black: origin.record.black.name, white: origin.record.white.name, result: resultForRecord(origin.record.result) }
        : origin.kind === "file"
          ? origin.info
          : {};
    const name = origin.kind === "game" ? `vo-game-${origin.id}.sgf` : origin.kind === "file" ? origin.name : "vo-analysis.sgf";
    return { name, text: writeRecord(this.tree.root, info, this.#rules.version) };
  }

  #changed(): void {
    this.changed = true;
    this.shape++;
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
