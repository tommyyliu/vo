// SGF, the file format Go programs share game records in, as Vo writes it:
//
//   (;FF[4]CA[UTF-8]AP[Vo:<rules>]GM[VO]SZ[1]RA[0.0556]KM[0.09]PB[…]PW[…]RE[B+0.27]C[…]
//    ;B[0.5,0.5];W[0.3,0.3](;B[0.7,0.7])(;B[]C[…]))
//
// Everything follows SGF's FF[4] spec except GM, which should be a number from a registry that no
// longer gives them out; VO says plainly what game this is. The spec leaves a point's form to each
// game: ours is "x,y" in board units, each number the shortest decimal that reads back to the very
// same double, since legality turns on differences far below any rounding we'd choose. B[] is a
// pass. RA, the stone radius, is a property of our own. SZ[1] says the board is the unit square.
// Records from vgo, which wrote GM[VGO], read the same.
//
// `parse` reads any SGF into nodes of properties and knows nothing of the game; `readRecord` reads
// Vo's properties off them. Neither knows the rules: `replay` plays a record into a MoveTree, which
// has them.

import type { Color, Move } from "../board/rules";
import type { GameResult } from "../live/wire";
import { SIDE_NAME } from "../words";
import { type MoveTree, type TreeNode } from "./tree";

/** A file that can't be read as a record, and why. */
export class SgfError extends Error {}

// ---- Any SGF ----

export interface SgfNode {
  readonly props: ReadonlyMap<string, readonly string[]>;
  /** The next node of this line first, then any variations. */
  readonly children: readonly SgfNode[];
}

/** The first game in `text`, as a tree of nodes. A file can hold several games: the rest are left. */
export function parse(text: string): SgfNode {
  let at = 0;
  const fail = (what: string): never => {
    throw new SgfError(`${what}, ${at} characters in`);
  };
  const skipSpace = () => {
    while (at < text.length && /\s/.test(text[at]!)) at++;
  };

  function value(): string {
    at++; // [
    let out = "";
    while (at < text.length && text[at] !== "]") {
      if (text[at] === "\\") {
        at++;
        // A backslash before a line break is a soft break: both go.
        if (text[at] === "\r" && text[at + 1] === "\n") at++;
        if (text[at] === "\n" || text[at] === "\r") {
          at++;
          continue;
        }
      }
      out += text[at] ?? "";
      at++;
    }
    if (text[at] !== "]") fail("A value isn't closed with ]");
    at++;
    return out;
  }

  function node(): Map<string, string[]> {
    at++; // ;
    const props = new Map<string, string[]>();
    for (;;) {
      skipSpace();
      const name = /^[A-Za-z]+/.exec(text.slice(at, at + 32))?.[0];
      if (!name) return props;
      at += name.length;
      skipSpace();
      const values: string[] = [];
      while (text[at] === "[") {
        values.push(value());
        skipSpace();
      }
      if (!values.length) fail(`The property ${name} has no value`);
      // Older files spell properties with lower-case letters among the capitals: FF[4] drops them.
      const key = name.replace(/[a-z]/g, "");
      props.set(key, (props.get(key) ?? []).concat(values));
    }
  }

  // A game tree: "(", its nodes in order, the variations after the last of them, then ")".
  function gameTree(): SgfNode {
    skipSpace();
    if (text[at] !== "(") fail("A game should start with (");
    at++;
    skipSpace();
    const sequence: Map<string, string[]>[] = [];
    while (text[at] === ";") {
      sequence.push(node());
      skipSpace();
    }
    if (!sequence.length) fail("A game tree has no nodes");
    const variations: SgfNode[] = [];
    while (text[at] === "(") {
      variations.push(gameTree());
      skipSpace();
    }
    if (text[at] !== ")") fail("A game tree isn't closed with )");
    at++;
    let children = variations;
    for (const props of sequence.reverse()) children = [{ props, children }];
    return children[0]!;
  }

  return gameTree();
}

// ---- Vo's records ----

/** Who played, and how it ended, as a record says: each one missing when it doesn't. */
export interface GameInfo {
  readonly black?: string | undefined;
  readonly white?: string | undefined;
  /** In SGF's words: "B+0.27", "W+R" (resigned), "B+T" (on time), "B+F" (forfeit), "0" (a tie), "Void". */
  readonly result?: string | undefined;
}

/** A move a record holds, with what's said about the position it leads to, and the moves tried after it. */
export interface RecordMove {
  readonly color: Color;
  readonly move: Move;
  readonly comment: string;
  readonly children: readonly RecordMove[];
}

/** A record read from a file, before the rules see its moves. */
export interface SgfRecord {
  readonly radius: number;
  readonly komi: number;
  readonly info: GameInfo;
  /** What's said about the empty board. */
  readonly comment: string;
  /** The first moves: the main line's, then any variations. */
  readonly moves: readonly RecordMove[];
  /** What was in the file but left out, in words. */
  readonly skipped: readonly string[];
}

const one = (props: ReadonlyMap<string, readonly string[]>, key: string) => props.get(key)?.[0];

function number(text: string, what: string): number {
  const value = Number(text);
  if (text.trim() === "" || !Number.isFinite(value)) throw new SgfError(`${what} isn't a number: "${text}"`);
  return value;
}

/** The move a node holds, or null for none. */
function moveOf(props: ReadonlyMap<string, readonly string[]>): { color: Color; move: Move } | null {
  for (const color of ["B", "W"] as const) {
    const text = one(props, color);
    if (text === undefined) continue;
    if (text === "") return { color, move: { kind: "pass" } };
    const parts = text.split(",");
    if (parts.length !== 2) throw new SgfError(`"${text}" isn't a point: a point is "x,y"`);
    return { color, move: { kind: "place", x: number(parts[0]!, "x"), y: number(parts[1]!, "y") } };
  }
  return null;
}

const SETUP = ["AB", "AW", "AE"];

/** Reads a Vo record, or a vgo one: throws SgfError on a file that isn't one. */
export function readRecord(text: string): SgfRecord {
  const root = parse(text);
  const props = root.props;
  const game = one(props, "GM");
  if (game !== "VO" && game !== "VGO") throw new SgfError("It isn't a Voronoi Go record: those say GM[VO]");
  const radiusText = one(props, "RA");
  if (radiusText === undefined) throw new SgfError("It doesn't give the stones' radius, RA[]");
  const radius = number(radiusText, "The radius");
  if (!(radius > 0 && radius < 0.5)) throw new SgfError(`A radius of ${radius} doesn't fit the board`);
  if (SETUP.some((key) => props.has(key))) throw new SgfError("It starts from stones set on the board, which Vo can't open yet");
  if (moveOf(props)) throw new SgfError("Its first node holds a move, where the empty board should be");

  const skipped: string[] = [];
  /** The moves after `node`, the `number`th move being the first of them. */
  const movesAfter = (node: SgfNode, number: number): RecordMove[] =>
    node.children.flatMap((child): RecordMove[] => {
      if (SETUP.some((key) => child.props.has(key))) {
        skipped.push(`A line sets stones on the board at move ${number}, which Vo can't follow: it stops there.`);
        return [];
      }
      const played = moveOf(child.props);
      if (!played) {
        // A node with no move: its children go on from the move before it.
        if (one(child.props, "C")) skipped.push(`A comment between moves, before move ${number}, was left out.`);
        return movesAfter(child, number);
      }
      return [{ ...played, comment: one(child.props, "C") ?? "", children: movesAfter(child, number + 1) }];
    });

  // A result can be noted on any node of the main line: SGF says where the game ended.
  let result: string | undefined;
  for (let node: SgfNode | undefined = root; node && !result; node = node.children[0]) result = one(node.props, "RE");
  return {
    radius,
    // KM is always written; a record from before vgo wrote it was played without komi.
    komi: number(one(props, "KM") ?? "0", "The komi"),
    info: { black: one(props, "PB") || undefined, white: one(props, "PW") || undefined, result: result || undefined },
    comment: one(props, "C") ?? "",
    moves: movesAfter(root, 1),
    skipped,
  };
}

/**
 * Plays a record's moves into `tree`, from its root, and answers what wasn't played, in words. A
 * move the rules refuse, or one that isn't its side's turn, ends its line there. `toMove` says
 * whose turn it is on a board of the tree.
 */
export function replay<S>(tree: MoveTree<S>, record: SgfRecord, toMove: (state: S) => Color): string[] {
  const problems: string[] = [];
  tree.root.comment = record.comment;
  const follow = (from: TreeNode<S>, moves: readonly RecordMove[], number: number): void => {
    for (const { color, move, comment, children } of moves) {
      const turn = toMove(from.state);
      if (color !== turn) {
        problems.push(`Move ${number} is ${SIDE_NAME[color]}'s, but it was ${SIDE_NAME[turn]}'s turn: its line stops before it.`);
        continue;
      }
      const node = tree.play(from, move);
      if (!node) {
        problems.push(`Move ${number} can't be played there: its line stops before it.`);
        continue;
      }
      node.comment ||= comment;
      follow(node, children, number + 1);
    }
  };
  follow(tree.root, record.moves, 1);
  return problems;
}


// ---- Writing ----

/** A value, with what would end it or be read as an escape escaped. */
const escape = (value: string) => value.replace(/[\\\]]/g, (c) => "\\" + c);
/** The shortest decimal that reads back to the very same double. */
const exact = (value: number) => String(value);

/**
 * The record of `root`'s tree, every variation and comment in it. Black moves first and the sides
 * take turns, as on every board Vo opens. `rules` is the rules' version, noted with the app's name.
 */
export function writeRecord<S>(
  root: TreeNode<S>,
  board: { radius: number; komi: number },
  info: GameInfo,
  rules: string,
): string {
  const property = (key: string, value: string | undefined) => (value ? `${key}[${escape(value)}]` : "");
  let head = `;FF[4]CA[UTF-8]AP[Vo:${rules}]GM[VO]SZ[1]RA[${exact(board.radius)}]KM[${exact(board.komi)}]`;
  head += property("PB", info.black) + property("PW", info.white) + property("RE", info.result) + property("C", root.comment);

  const sequence = (node: TreeNode<S>, color: Color): string => {
    const move = node.move!;
    const point = move.kind === "pass" ? "" : `${exact(move.x)},${exact(move.y)}`;
    return `;${color}[${point}]` + property("C", node.comment) + after(node, color === "B" ? "W" : "B");
  };
  // A line goes on in place; only where it branches does each way go in brackets.
  const after = (node: TreeNode<S>, color: Color): string => {
    if (node.children.length === 1) return sequence(node.children[0]!, color);
    return node.children.map((child) => `(${sequence(child, color)})`).join("");
  };
  return `(${head}${after(root, "B")})\n`;
}

/** How a game on the server ended, in SGF's words for RE. */
export function resultForRecord({ endedBy, winner, margin }: GameResult): string {
  switch (endedBy) {
    case "passes":
      // To a tenth of a percent, as the page shows it.
      return winner ? `${winner}+${+(margin ?? 0).toFixed(3)}` : "0";
    case "resignation":
      return `${winner}+R`;
    case "time":
      return `${winner}+T`;
    // SGF's forfeit: the loser left the game.
    case "abandonment":
      return `${winner}+F`;
    case "interrupted":
    case "aborted":
      return "Void";
  }
}

/** A result in SGF's words, as Vo's own, or null for one Vo has no words for: "Void", "?". */
export function readResult(text: string): GameResult | null {
  if (text === "0" || text === "Draw") return { endedBy: "passes", winner: null, margin: 0 };
  const match = /^([BW])\+(.+)$/.exec(text);
  if (!match) return null;
  const winner = match[1] as Color;
  const how = match[2]!;
  if (how === "R" || how === "Resign") return { endedBy: "resignation", winner, margin: null };
  if (how === "T" || how === "Time") return { endedBy: "time", winner, margin: null };
  if (how === "F" || how === "Forfeit") return { endedBy: "abandonment", winner, margin: null };
  const margin = Number(how);
  return Number.isFinite(margin) ? { endedBy: "passes", winner, margin } : null;
}
