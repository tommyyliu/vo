// The site's words for a game, said the same way on every page: the sides, a share of the board,
// how a game ended, and ratings. Nothing here knows the rules, so any page or module can use it.

import type { Estimate, GameResult, Side, SideRating } from "./live/wire";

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

/**
 * How a game ended, for a page that shows who won another way: "By 6.7%", "Out of time", "A tie".
 * Out of time rather than on time, which on its own reads as punctual.
 */
export function endedHow(result: GameResult): string {
  if (!result.winner) return ending(result, SIDE_NAME);
  if (result.endedBy === "time") return "Out of time";
  const words = how(result).trim();
  return words ? words[0]!.toUpperCase() + words.slice(1) : "Won";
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

/** A rating, in whole points, with a question mark while it's provisional: "1612", "1500?". */
export function rating({ rating, provisional }: Estimate): string {
  return `${Math.round(rating)}${provisional ? "?" : ""}`;
}

/** The clock every game online has, in words: Clock::STANDARD in server/src/games.rs. */
export const STANDARD_CLOCK = "10 min + 10 s a move";

/** Where a game left a side's rating, and how it moved: "1621, up 9". Null before it's rated. */
export function ratingMoved({ before, after }: SideRating): string | null {
  if (!after) return null;
  const change = Math.round(after.rating) - Math.round(before.rating);
  const moved = change > 0 ? `up ${change}` : change < 0 ? `down ${-change}` : "unchanged";
  return `${rating(after)}, ${moved}`;
}
