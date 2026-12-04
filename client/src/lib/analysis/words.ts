// The analysis page's words for what it shows: the heading for a position, what made it, how many
// moves and lines tried there are, what a file says of its game, and what deleting a position asks.
// Kept apart from the page, so they're tested.

import { ending, SIDE_NAME } from "../words";
import type { Origin } from "./analysisBoard.svelte";
import { readResult, type GameInfo } from "./sgf";
import { moveNumber, onMainLine, type TreeNode } from "./tree.svelte";

/**
 * A position as its heading names it: "Move 14", "Move 14, tried" off the main line, "Move 14,
 * yours" when it's on this board alone, "After move 14" for a setup or a note, "The start".
 */
export function title(node: TreeNode, own = false): string {
  const { action } = node;
  if (!action) return "The start";
  const number = moveNumber(node);
  const tried = own ? ", yours" : onMainLine(node) ? "" : ", tried";
  if (action.kind === "move") return `Move ${number}${tried}`;
  return `${number ? `After move ${number}` : "The start"}${tried}`;
}

/** What made a position, in words, if anything did: "Black played.", "White passed.", "A note." */
export function done(node: TreeNode): string {
  const { action } = node;
  if (!action) return "";
  if (action.kind === "move") return `${SIDE_NAME[action.move.color]} ${action.move.kind === "pass" ? "passed" : "played"}.`;
  return action.kind === "setup" ? "The board set up." : "A note.";
}

/**
 * How many moves an analysis has, and lines tried: "30 in the game", "3 on the main line · 1 line
 * tried". Nothing while nothing's been played.
 */
export function counted({
  origin,
  mainLineMoves,
  linesTried,
  untouched,
}: {
  readonly origin: { readonly kind: Origin["kind"] };
  readonly mainLineMoves: number;
  readonly linesTried: number;
  readonly untouched: boolean;
}): string {
  if (untouched) return "";
  const fromGame = origin.kind === "game" || origin.kind === "review";
  const main = fromGame ? `${mainLineMoves} in the game` : `${mainLineMoves} on the main line`;
  if (!linesTried) return main;
  return `${main} · ${linesTried} ${linesTried === 1 ? "line" : "lines"} tried`;
}

/** Who played the game in a file, and how it ended, in words: as much as the file says. */
export function aboutFile({ black, white, result }: GameInfo): string {
  const players = black || white ? `${black ?? "Unnamed"} (Black) vs ${white ?? "Unnamed"} (White)` : "";
  const ended = result && readResult(result);
  const said = ended ? ending(ended, { B: black ?? "Black", W: white ?? "White" }) : result && `Result: ${result}`;
  return [players, said].filter(Boolean).join(" · ");
}

/**
 * What deleting a position asks first, when there's more after it than the position itself: "Delete
 * this move and the 12 after it?". A setup or a note is a position rather than a move. Null when
 * nothing comes after it, so there's nothing to ask.
 */
export function deleteQuestion(node: TreeNode, after: number): string | null {
  if (!after) return null;
  const what = node.action?.kind === "move" ? "move" : "position";
  return `Delete this ${what} and the ${after === 1 ? "one" : after} after it?`;
}
