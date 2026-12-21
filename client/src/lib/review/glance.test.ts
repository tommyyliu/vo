// The board Watch shows for a review, with the rules stood in for: where its leader is, and only the
// moves there played. See ./glance.ts.

import { describe, expect, it, vi } from "vitest";
import type { Analysis, Move, Position } from "../board/rules";
import { standInRules } from "../board/standInRules";
import type { GameRecord, WatchedReview } from "../live/wire";
import { reviewGlance } from "./glance";

/** Every stone with no land: nothing here looks at it. */
const landless = (position: Position) => ({ playable: true, cells: position.stones.map(() => ({ polygon: [] })) }) as unknown as Analysis;
const rules = { ...standInRules(), analyze: landless };

const at = (x: number): Move => ({ kind: "place", x, y: 0.5 });
const PASS: Move = { kind: "pass" };
const black = { name: "Odd Otter", guest: true }, white = { name: "Bold Bee", guest: true };
/** A finished game: two stones and two passes, White's stone agreed dead. */
const record: GameRecord = {
  black, white, size: 9, radius: 1 / 18, komi: 0.09,
  moves: [at(0.1), at(0.2), PASS, PASS],
  result: { endedBy: "passes", winner: "B", margin: 0.9 },
  dead: [1],
  ratings: null,
};

/** The `x` of each stone the review's board shows, and of each it crosses as dead. */
function shown(review: Pick<WatchedReview, "record" | "tree" | "at">): { stones: number[]; dead: number[] } {
  const scene = reviewGlance(rules, { review: "k", title: "", game: review.record && 1, here: { people: [], leader: null }, ...review });
  return { stones: scene.stones.map(({ x }) => x), dead: (scene.dead ?? []).map(({ x }) => x) };
}

describe("reviewGlance", () => {
  it("shows a game's review where its leader is, and the stones agreed dead only at the game's end", () => {
    expect(shown({ record, tree: null, at: [0] })).toEqual({ stones: [0.1], dead: [] });
    expect(shown({ record, tree: null, at: [0, 0, 0, 0] })).toEqual({ stones: [0.1], dead: [0.2] });
  });

  it("follows the leader into a variation", () => {
    const tree = "(;GM[VO]RA[0.05]KM[0.09];B[0.1,0.5](;W[0.2,0.5];B[];W[])(;W[0.3,0.5];B[0.4,0.5];W[]))";
    expect(shown({ record, tree, at: [0, 1, 0] })).toEqual({ stones: [0.1, 0.3, 0.4], dead: [] });
    expect(shown({ record, tree, at: [0, 1, 0, 0] }), "as far along as the game's end, but not there").toEqual({ stones: [0.1, 0.3, 0.4], dead: [] });
    expect(shown({ record, tree, at: [0, 5] }), "a node the tree doesn't have").toEqual({ stones: [0.1], dead: [] });
  });

  it("shows a review with no game from its tree alone, crossing the stones the tree says are dead", () => {
    const tree = "(;GM[VO]RA[0.05];B[0.1,0.5];W[0.2,0.5];B[];W[]VD[0.2,0.5])";
    expect(shown({ record: null, tree, at: [0, 0] })).toEqual({ stones: [0.1, 0.2], dead: [] });
    expect(shown({ record: null, tree, at: [0, 0, 0, 0] })).toEqual({ stones: [0.1], dead: [0.2] });
  });

  it("falls back on the game's own moves when the tree can't be read, or an empty board with no game", () => {
    expect(shown({ record, tree: "(;GM[1])", at: [0, 0] })).toEqual({ stones: [0.1, 0.2], dead: [] });
    expect(shown({ record: null, tree: "(;GM[1])", at: [0] })).toEqual({ stones: [], dead: [] });
  });

  it("plays only the moves to where the leader is", () => {
    const play = vi.fn(rules.play);
    const tree = `(;GM[VO]RA[0.05];B[0.1,0.5]${"(;W[0.2,0.5])".repeat(500)})`;
    reviewGlance({ ...rules, play }, { review: "k", title: "", game: null, record: null, tree, at: [0, 3], here: { people: [], leader: null } });
    expect(play).toHaveBeenCalledTimes(2);
  });
});
