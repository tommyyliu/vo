// The site's words for a game, said the same way on every page: the sides, a share of the board,
// and how a game ended. Nothing here knows the rules, so any page or module can use it.

import type { GameResult, Side } from "./live/wire";

export const SIDE_NAME: Readonly<Record<Side, string>> = { B: "Black", W: "White" };

/** A share of the board as a percentage, to at most one decimal place. */
export function percent(share: number): string {
  return `${+(100 * share).toFixed(1)}%`;
}

/** How a game ended: "Odd Otter won by 6.7%", "A tie", "Called off". `names` names each side. */
export function ending(result: GameResult, names: Readonly<Record<Side, string>>): string {
  if (result.winner) return `${names[result.winner]} won${how(result)}`;
  switch (result.endedBy) {
    case "interrupted":
      return "Interrupted by a restart";
    case "aborted":
      return "Called off";
    default:
      return "A tie";
  }
}

/** How a game ended for the side `side`: "Won by 6.7%", "Lost on time", or as `ending` says it with no winner. */
export function outcome(result: GameResult, side: Side): string {
  if (!result.winner) return ending(result, SIDE_NAME);
  return `${result.winner === side ? "Won" : "Lost"}${how(result)}`;
}

/** How a win came about, after "won": " by 6.7%", " by resignation", " on time", " by abandonment", or nothing when not known. */
function how({ endedBy, margin }: GameResult): string {
  switch (endedBy) {
    case "passes":
      return margin === null ? "" : ` by ${percent(margin)}`;
    case "resignation":
      return " by resignation";
    case "time":
      return " on time";
    case "abandonment":
      return " by abandonment";
    default:
      return "";
  }
}
