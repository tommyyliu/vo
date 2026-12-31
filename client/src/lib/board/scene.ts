// What the painter draws: a board's stones and land as plain data, in board units (the board is
// the unit square, x to the right and y down). The engine side works all of it out; the painter
// decides nothing and only draws it.

export type Color = "B" | "W";
export interface Point { readonly x: number; readonly y: number }
export interface Stone { readonly x: number; readonly y: number; readonly c: Color }

/** Points in order, as [x, y] pairs. */
export type Polyline = readonly (readonly [number, number])[];
/** A closed shape: a polyline drawn with an edge from its last point back to its first. Repeating the first point at the end is allowed but not needed. */
export type Loop = Polyline;

export interface BoardScene {
  /** Every stone's radius. */
  readonly radius: number;
  readonly stones: readonly Stone[];
  /** Each side's cells: the land nearest its stones. */
  readonly land: Readonly<Record<Color, readonly Loop[]>>;
  /**
   * Where the two sides' land meets, as lines to stroke. Stop each line at a junction.
   * A ring around a surrounded group repeats its first point. If that point is also
   * the endpoint of another line, the two ends meet at a sharp junction.
   */
  readonly front: readonly Polyline[];
  /**
   * Land no stone can take from its owner, as loops filled with the nonzero rule. Every outer loop
   * must wind the same way and every hole the other way; where two loops wound opposite ways
   * overlap, they cancel into a hole.
   */
  readonly settled: readonly Loop[];
  /** The stone just played, ringed. Null when there is none, or it was taken as it landed. */
  readonly last: Stone | null;
  /** What the last move took, drawn fading out. */
  readonly removed: readonly Stone[];
  /**
   * Stones marked dead once both players passed, drawn faded and crossed over the board as it
   * stands without them (./marking.ts). `stones` doesn't hold them.
   */
  readonly dead?: readonly Stone[];
}

/** A move being aimed, drawn over the scene of the board as it would stand after it. */
export interface AimMarks {
  /** Where the stone would go, once snapped to a legal point. */
  readonly at: Point;
  readonly color: Color;
  /** What it would take, faded and crossed. Holds the aimed stone itself if it would be taken straight back. */
  readonly takes: readonly Stone[];
  /** Front the move would add, dashed. */
  readonly frontMoved: readonly Polyline[];
  /** The board's last move, still ringed while aiming unless this move would take it. */
  readonly last: Stone | null;
}
