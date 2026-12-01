// Rules to stand in for the real ones in tests of what plays moves without judging them: a stone
// goes where it's asked, nothing is ever taken, and the sides take turns. A position has no
// analysis, and its fingerprint is its stones and side to move. Only stones at `refusedX`, if it's
// given, are refused.

import type { Analysis, Rules, Step } from "./rules";

const NO_ANALYSIS = {} as Analysis;

export function standInRules(refusedX?: number): Pick<Rules, "version" | "analyze" | "play" | "fingerprint"> {
  return {
    version: "stand-in",
    analyze: () => NO_ANALYSIS,
    play: (position, move) => {
      if (move.kind === "place" && move.x === refusedX) return { refused: "illegal-placement" };
      const color = position.toMove;
      const stones = move.kind === "place" ? [...position.stones, { x: move.x, y: move.y, c: color }] : position.stones;
      const passes = move.kind === "pass" ? position.passes + 1 : 0;
      const after = { ...position, stones, passes, toMove: color === "B" ? "W" : "B" } as const;
      const step: Step = { before: position, after, move: { ...move, color }, finished: false, removed: [], analysis: NO_ANALYSIS };
      return step;
    },
    fingerprint: (position) => JSON.stringify([position.stones, position.toMove]),
  };
}
