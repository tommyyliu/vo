// The sizes a board can have, in stones across, and the two settings its size decides. The same as
// the server's, in server/src/games.rs.

/** The smallest board a game can have. Any whole size from it to the largest will do. */
export const SMALLEST = 9;
/** The largest board a game can have. */
export const LARGEST = 19;

/** The sizes ratings are kept and ranked at, the server's LADDER_SIZES, and the ones a page offers. */
export const LADDER_SIZES: readonly number[] = [9, 13, 19];

/** The size an address asks for (?size=11) when a board can have it, and `otherwise` when not. */
export function sizeAsked(address: URLSearchParams, otherwise = 9): number {
  const asked = Number(address.get("size"));
  return Number.isInteger(asked) && asked >= SMALLEST && asked <= LARGEST ? asked : otherwise;
}

/** The stone radius on a board `size` stones across. The rules measure in a unit square. */
export function radiusForSize(size: number): number {
  return 1 / (2 * size);
}

/**
 * White's compensation, as a share of the board: 28 r², the coefficient vgo's training uses, rounded
 * to a whole percentage as the design's defaults are (9% on size 9, 4% on 13, 2% on 19). For games
 * played here; an online game's komi is the server's, `komi` in server/src/games.rs, the same rule.
 */
export function komiForSize(size: number): number {
  const r = radiusForSize(size);
  return Math.round(2800 * r * r) / 100;
}
