// When the bot passes a lost game to counting, and when it resigns (./endgame.ts).

import { describe, expect, it } from "vitest";
import { Endgame, PASS_WHEN_LOST_BELOW, RESIGN_AFTER_MOVES, RESIGN_BELOW } from "./endgame";

/** The bot's turns: every other one, from `first`. */
const turns = (count: number, first = 1) => Array.from({ length: count }, (_, k) => first + 2 * k);

describe("Endgame", () => {
  it("passes a lost game to counting once its opponent has passed", () => {
    const endgame = new Endgame();
    expect(endgame.decide(9, PASS_WHEN_LOST_BELOW, true)).toBe("pass");
    expect(endgame.decide(11, PASS_WHEN_LOST_BELOW + 0.01, true)).toBe("move");
  });

  it("plays on in a lost game while its opponent is still playing", () => {
    expect(new Endgame().decide(9, -0.97, false)).toBe("move");
  });

  it("resigns only after a long run of hopeless moves", () => {
    const endgame = new Endgame();
    const run = turns(RESIGN_AFTER_MOVES);
    for (const turn of run.slice(0, -1)) expect(endgame.decide(turn, RESIGN_BELOW, false)).toBe("move");
    expect(endgame.decide(run.at(-1)!, RESIGN_BELOW, false)).toBe("resign");
  });

  it("starts the run again after one move that isn't hopeless", () => {
    const endgame = new Endgame();
    turns(RESIGN_AFTER_MOVES + 1).forEach((turn, k) => {
      expect(endgame.decide(turn, k === 1 ? RESIGN_BELOW + 0.01 : RESIGN_BELOW, false)).toBe("move");
    });
  });

  it("counts a turn without a value as a break in the run", () => {
    const endgame = new Endgame();
    turns(RESIGN_AFTER_MOVES + 1).forEach((turn, k) => {
      expect(endgame.decide(turn, k === 2 ? null : -1, false)).toBe("move");
    });
  });

  it("reads the run off the game as it stands after moves are taken back", () => {
    const endgame = new Endgame();
    const run = turns(RESIGN_AFTER_MOVES);
    run.slice(0, -1).forEach((turn) => endgame.decide(turn, -1, false));
    // Back to the third turn, played differently: the bot isn't losing there now, and each turn after
    // it is searched again.
    expect(endgame.decide(run[2], 0.2, false)).toBe("move");
    for (const turn of run.slice(3)) expect(endgame.decide(turn, -1, false)).toBe("move");
  });
});
