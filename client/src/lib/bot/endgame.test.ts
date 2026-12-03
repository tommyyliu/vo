// When the bot passes a lost game to counting, and when it resigns (./endgame.ts).

import { describe, expect, it } from "vitest";
import { PASS_WHEN_LOST_BELOW, RESIGN_AFTER_MOVES, RESIGN_BELOW, verdict } from "./endgame";

/** The bot's values at `count` turns, all `value`. */
const turns = (count: number, value: number | null) => Array.from({ length: count }, () => value);

describe("verdict", () => {
  it("passes a lost game to counting once its opponent has passed", () => {
    expect(verdict([0.1, PASS_WHEN_LOST_BELOW], true)).toBe("pass");
    expect(verdict([0.1, PASS_WHEN_LOST_BELOW + 0.01], true)).toBe("play");
  });

  it("plays on in a lost game while its opponent is still playing", () => {
    expect(verdict([-0.97], false)).toBe("play");
  });

  it("resigns only after a long run of hopeless moves", () => {
    expect(verdict(turns(RESIGN_AFTER_MOVES - 1, RESIGN_BELOW), false)).toBe("play");
    expect(verdict(turns(RESIGN_AFTER_MOVES, RESIGN_BELOW), false)).toBe("resign");
    expect(verdict([0.5, ...turns(RESIGN_AFTER_MOVES, -1)], false)).toBe("resign");
  });

  it("starts the run again after one move that isn't hopeless, or that has no value", () => {
    for (const between of [RESIGN_BELOW + 0.01, null]) {
      const values = [...turns(3, -1), between, ...turns(RESIGN_AFTER_MOVES - 1, -1)];
      expect(verdict(values, false)).toBe("play");
    }
  });

  it("plays a move that has no value as the search chose it", () => {
    expect(verdict([null], true)).toBe("play");
  });
});
