// Rules to stand in for the real ones in tests of what plays moves without judging them: a stone
// goes where it's asked, nothing is ever taken, and the sides take turns. A move taken back takes
// its stone off. A stone fits wherever it's put. A position has no analysis, and its fingerprint is its stones and side to move.
// Only stones at `refusedX`, if it's given, are refused.

import type { Analysis, Rules, Step } from "./rules";

const NO_ANALYSIS = { playable: true } as Analysis;

export function standInRules(refusedX?: number): Pick<Rules, "version" | "analyze" | "snap" | "play" | "unplay" | "fingerprint"> {
  return {
    version: "stand-in",
    analyze: () => NO_ANALYSIS,
    snap: (_, at) => at,
    play: (position, move) => {
      if (move.kind === "place" && move.x === refusedX) return { refused: "illegal-placement" };
      const color = position.toMove;
      const stones = move.kind === "place" ? [...position.stones, { x: move.x, y: move.y, c: color }] : position.stones;
      const passes = move.kind === "pass" ? position.passes + 1 : 0;
      const after = { ...position, stones, passes, toMove: color === "B" ? "W" : "B" } as const;
      const undo = { mover: color, passes: position.passes, placed: move.kind === "place", taken: [] };
      const step: Step = { after, move: { ...move, color }, finished: false, removed: [], undo };
      return step;
    },
    unplay: (position, undo) => ({
      ...position,
      stones: undo.placed ? position.stones.slice(0, -1) : position.stones,
      toMove: undo.mover,
      passes: undo.passes,
    }),
    fingerprint: (position) => JSON.stringify([position.stones, position.toMove]),
  };
}
