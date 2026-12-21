// SGF, the file format Go programs share game records in, as Vo writes it:
//
//   (;FF[4]CA[UTF-8]AP[Vo:<rules>]GM[VO]SZ[1]RA[0.0556]KM[0.09]PB[…]PW[…]RE[B+0.27]C[…]
//    ;B[0.5,0.5];W[0.3,0.3](;B[0.7,0.7])(;B[]C[…]))
//
// Everything follows SGF's FF[4] spec except GM, which should be a number from a registry that no
// longer gives them out; VO says plainly what game this is. The spec leaves a point's form to each
// game: ours is "x,y" in board units, each number the shortest decimal that reads back to the very
// same double, since legality turns on differences far below any rounding we'd choose. B[] is a
// pass. AB, AW and AE set stones on the board by hand and clear points, and PL says whose turn it is
// after, as the spec has them. RA, the stone radius, is a property of our own, and so is VD, on a
// game's last node: the stones its players agreed were dead, which its result was scored without,
// since Go's own properties for territory have no meaning on a Voronoi board. SZ[1] says the board
// is the unit square.
// Records from vgo, which wrote GM[VGO], read the same.
//
// `parse` reads any SGF into nodes of properties and knows nothing of the game; `readRecord` reads
// Vo's properties off them. Neither knows the rules: `replay` plays a record into a MoveTree, which
// has them.

import { emptyPosition, type Color, type Move, type PlayedMove, type Point, type Position } from "../board/rules";
import type { GameResult } from "../live/wire";
import { SIDE_NAME } from "../words";
import { applySetup, pointKey, type SetupEdit } from "../board/setup";
import { moveNumber, type MoveTree, type NodeAction, type TreeNode } from "./tree.svelte";

/** A file that can't be read as a record, and why. */
export class SgfError extends Error {}

/**
 * The smallest stones a record may be played with, a hundred across the board: five times as many as
 * on the largest a game can have. Drawing a board takes room for every place a stone could go.
 */
const SMALLEST_RADIUS = 1 / 200;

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

/** A record read from a file, before the rules see its moves. */
export interface SgfRecord {
  /** The board it starts from: empty, or as its first node sets it up. */
  readonly position: Position;
  readonly info: GameInfo;
  /** What's said about the board it starts from. */
  readonly comment: string;
  /** The nodes after the first: the main line's, then any variations. */
  readonly children: readonly RecordNode[];
  /** The stones its players agreed were dead, and how many nodes along its main line after the first they're noted: null for none. */
  readonly dead: { readonly along: number; readonly stones: readonly Point[] } | null;
}

/** A node of a record after its first, as a tree node is: what it does, what's said of it, and what follows. */
export interface RecordNode {
  readonly action: NodeAction;
  readonly comment: string;
  readonly children: readonly RecordNode[];
}

const one = (props: SgfNode["props"], key: string) => props.get(key)?.[0];

function number(text: string, what: string): number {
  const value = Number(text);
  if (text.trim() === "" || !Number.isFinite(value)) throw new SgfError(`${what} isn't a number: "${text}"`);
  return value;
}

/** A point, from its "x,y". */
function point(text: string): Point {
  const parts = text.split(",");
  if (parts.length !== 2) throw new SgfError(`"${text}" isn't a point: a point is "x,y"`);
  return { x: number(parts[0]!, "x"), y: number(parts[1]!, "y") };
}

/** The move a node holds, with whose it is, or null for none. */
function moveOf(props: SgfNode["props"]): PlayedMove | null {
  if (props.has("B") && props.has("W")) throw new SgfError("A node has both a Black and a White move");
  for (const color of ["B", "W"] as const) {
    const text = one(props, color);
    if (text === undefined) continue;
    return text === "" ? { kind: "pass", color } : { kind: "place", color, ...point(text) };
  }
  return null;
}

/** Whether a node sets the board up: puts stones on it (AB, AW), clears points (AE), or says whose turn it is (PL). */
const holdsSetup = (props: SgfNode["props"]) => ["AB", "AW", "AE", "PL"].some((key) => props.has(key));

/** The first move on this line through any notes, leaving another setup to choose its own turn. */
function nextMoveColor(node: SgfNode): Color | null {
  for (let next = node.children[0]; next; next = next.children[0]) {
    const { props } = next;
    if (holdsSetup(props)) break;
    if (props.has("B")) return "B";
    if (props.has("W")) return "W";
  }
  return null;
}

/** The setup a node holds. Without PL, Vo takes the turn from the next move on its line. */
function setupOf(node: SgfNode): SetupEdit | null {
  const { props } = node;
  if (!holdsSetup(props)) return null;
  const said = one(props, "PL") ?? null;
  if (said !== null && said !== "B" && said !== "W") throw new SgfError(`PL[${said}] isn't B or W`);
  const add = (["B", "W"] as const).flatMap((c) => (props.get(`A${c}`) ?? []).map((text) => ({ ...point(text), c })));
  const remove = (props.get("AE") ?? []).map(point);
  const points = [...add, ...remove];
  if (new Set(points.map(pointKey)).size !== points.length) throw new SgfError("A setup lists the same point more than once");
  return { add, remove, toMove: said ?? nextMoveColor(node) };
}

function recordNode(node: SgfNode): RecordNode {
  const { props, children } = node;
  const move = moveOf(props);
  const setup = setupOf(node);
  if (move && setup) throw new SgfError("A node has both a move and a setup");
  const action: NodeAction = move
    ? { kind: "move", move }
    : setup
      ? { kind: "setup", edit: setup }
      : { kind: "note" };
  return { action, comment: one(props, "C") ?? "", children: children.map(recordNode) };
}

/** Reads a Vo record, or a vgo one: throws SgfError on a file that isn't one. */
export function readRecord(text: string): SgfRecord {
  const root = parse(text);
  const props = root.props;
  const game = one(props, "GM");
  if (game !== "VO" && game !== "VGO") throw new SgfError("It isn't a Voronoi Go record: those say GM[VO]");
  const radiusText = one(props, "RA");
  if (radiusText === undefined) throw new SgfError("It doesn't give the stones' radius, RA[]");
  const radius = number(radiusText, "The radius");
  if (!(radius >= SMALLEST_RADIUS && radius < 0.5)) throw new SgfError(`A radius of ${radius} doesn't fit the board`);
  if (moveOf(props)) throw new SgfError("Its first node holds a move, where the starting position should be");

  // KM is always written; a record from before vgo wrote it was played without komi.
  const start = emptyPosition(radius, number(one(props, "KM") ?? "0", "The komi"));
  const setup = setupOf(root);
  // A result can be noted on any node of the main line: SGF says where the game ended.
  let result: string | undefined;
  for (let node: SgfNode | undefined = root; node && !result; node = node.children[0]) result = one(node.props, "RE");
  // VD is noted where the game ended, which is on its main line.
  let dead: SgfRecord["dead"] = null;
  let along = 0;
  for (let node: SgfNode | undefined = root; node && !dead; node = node.children[0], along++) {
    const stones = node.props.get("VD");
    if (stones?.length) dead = { along, stones: stones.map(point) };
  }
  return {
    position: setup ? applySetup(start, setup) : start,
    info: { black: one(props, "PB") || undefined, white: one(props, "PW") || undefined, result: result || undefined },
    comment: one(props, "C") ?? "",
    children: root.children.map(recordNode),
    dead,
  };
}

/**
 * Puts a record's nodes into `tree` after its root, and answers what wasn't put in, in words. A
 * node the rules refuse ends its line there: a move that isn't its side's turn, or can't be played
 * where it is, or a setup that leaves a board they can't play on.
 */
export function replay(tree: MoveTree, record: SgfRecord): string[] {
  const problems: string[] = [];
  tree.root.comment = record.comment;
  const follow = (from: TreeNode, children: readonly RecordNode[]): void => {
    for (const { action, comment, children: next } of children) {
      const node = tree.append(from, action);
      if (!node) {
        problems.push(`${whyRefused(from, action)}: its line stops before it.`);
        continue;
      }
      node.comment = comment;
      follow(node, next);
    }
  };
  follow(tree.root, record.children);
  return problems;
}

/** Why the rules refused `action` after `from`, in words. */
function whyRefused(from: TreeNode, action: NodeAction): string {
  const number = moveNumber(from) + 1;
  if (action.kind === "setup") return `The board set up before move ${number} can't be played on`;
  if (action.kind === "note") throw new Error("a note changes nothing, so the rules can't refuse it");
  const { color } = action.move;
  const { toMove } = from.state.position;
  if (color !== toMove) return `Move ${number} is ${SIDE_NAME[color]}'s, but it was ${SIDE_NAME[toMove]}'s turn`;
  return `Move ${number} can't be played there`;
}

// ---- Writing ----

/** A value, with what would end it or be read as an escape escaped. */
const escape = (value: string) => value.replace(/[\\\]]/g, (c) => "\\" + c);
/** The shortest decimal that reads back to the very same double. */
const exact = (value: number) => String(value);

/** A node as a record is written from it: a tree's, or a record's (`RecordNode`). */
interface Written {
  readonly action: NodeAction | null;
  readonly comment: string;
  readonly children: readonly Written[];
}

/** Stones agreed dead, and the node of the tree where the game they ended is: its last move. */
export interface DeadAt<Node extends Written = TreeNode> {
  readonly at: Node;
  readonly stones: readonly Point[];
}

/**
 * The record of `root`'s tree: every variation, setup and comment in it, and the stones the game's
 * players agreed were dead, if `dead` says where. `rules` is the rules' version, noted with the
 * app's name.
 */
export function writeRecord(root: TreeNode, info: GameInfo, rules: string, dead?: DeadAt): string {
  return write(root.state.position, root, info, rules, dead);
}

/**
 * The record of a game's moves, one line with nothing tried or said (`gameLine`), and the stones
 * its players agreed were dead, noted on its last move. `rules` is as for `writeRecord`.
 */
export function writeGame(game: GameMoves, info: GameInfo, rules: string, dead: readonly Point[]): string {
  const line = gameLine(game);
  const root: Written = { action: null, comment: line.comment, children: line.children };
  let end = root;
  while (end.children[0]) end = end.children[0];
  return write(line.position, root, info, rules, dead.length > 0 ? { at: end, stones: dead } : undefined);
}

/** The record of the tree from `root`, a node on the board `start`, with `dead` noted where it says. */
function write(start: Position, root: Written, info: GameInfo, rules: string, dead?: DeadAt<Written>): string {
  const deadOn = (node: Written) => (node === dead?.at ? dead.stones : []);
  const pointText = ({ x, y }: Point) => `${exact(x)},${exact(y)}`;
  const property = (key: string, value: string | undefined) => (value ? `${key}[${escape(value)}]` : "");
  const points = (key: string, values: readonly Point[]) =>
    values.length ? key + values.map((p) => `[${pointText(p)}]`).join("") : "";
  const setupText = ({ add, remove, toMove }: SetupEdit) =>
    points("AB", add.filter((stone) => stone.c === "B")) +
    points("AW", add.filter((stone) => stone.c === "W")) +
    points("AE", remove) +
    property("PL", toMove ?? undefined);

  // The board it starts from, as a setup of an empty one. Black moves first on an empty board, so
  // only White's turn needs saying.
  const { radius, komi, stones, toMove } = start;
  let head = `;FF[4]CA[UTF-8]AP[Vo:${rules}]GM[VO]SZ[1]RA[${exact(radius)}]KM[${exact(komi)}]`;
  head += setupText({ add: stones, remove: [], toMove: toMove === "W" ? "W" : null });
  head += property("PB", info.black) + property("PW", info.white) + property("RE", info.result) + property("C", root.comment);
  head += points("VD", deadOn(root));

  const sequence = (node: Written): string => {
    const { action } = node;
    let text = ";";
    if (action?.kind === "move") {
      const { move } = action;
      text += `${move.color}[${move.kind === "pass" ? "" : pointText(move)}]`;
    } else if (action?.kind === "setup") {
      text += setupText(action.edit);
    }
    // A note is a node with nothing but what's said of it.
    return text + points("VD", deadOn(node)) + property("C", node.comment) + after(node);
  };
  // A line goes on in place; only where it branches does each way go in brackets.
  const after = (node: Written): string => {
    if (node.children.length === 1) return sequence(node.children[0]!);
    return node.children.map((child) => `(${sequence(child)})`).join("");
  };
  return `(${head}${after(root)})\n`;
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

/** A game as its moves: played on an empty board with stones of this radius and this komi, Black first. */
export interface GameMoves {
  readonly radius: number;
  readonly komi: number;
  readonly moves: readonly Move[];
}

/** A game's own moves as a record, with nothing tried or said: what a review is until it's changed. */
export function gameLine(game: GameMoves): SgfRecord {
  let children: RecordNode[] = [];
  for (let index = game.moves.length - 1; index >= 0; index--) {
    // Black moves first, and the sides take turns, a pass as much as a stone.
    const color: Color = index % 2 === 0 ? "B" : "W";
    children = [{ action: { kind: "move", move: { ...game.moves[index]!, color } }, comment: "", children }];
  }
  return { position: emptyPosition(game.radius, game.komi), info: {}, comment: "", children, dead: null };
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
