// The server's board sizes, written by `cargo test` from server/src/games.rs: edit them there.

/** The smallest board a game can have. Any whole size from it to the largest will do. */
export const SMALLEST = 9;
/** The largest board a game can have. */
export const LARGEST = 19;
/** The size every way of playing starts at, and most games are played at: any other is custom. */
export const STANDARD_SIZE = 12;
/** The sizes ratings are kept and ranked at: only games at these are rated. */
export const LADDER_SIZES: readonly number[] = [12];
