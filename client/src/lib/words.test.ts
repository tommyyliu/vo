// How a game's end is said. See ./words.ts.

import { describe, expect, it } from "vitest";
import type { GameResult } from "./live/wire";
import { ending, outcome, percent } from "./words";

const NAMES = { B: "Odd Otter", W: "Bold Bee" };
const won = (endedBy: GameResult["endedBy"], margin: number | null = null): GameResult => ({ endedBy, winner: "B", margin });
const unwon = (endedBy: GameResult["endedBy"]): GameResult => ({ endedBy, winner: null, margin: null });

describe("percent", () => {
  it("says a share to a tenth of a percent at most", () => {
    expect(percent(0.067)).toBe("6.7%");
    expect(percent(0.09)).toBe("9%");
    expect(percent(0.12345)).toBe("12.3%");
  });
});

describe("ending", () => {
  it("names the winner, and how they won", () => {
    expect(ending(won("passes", 0.067), NAMES)).toBe("Odd Otter won by 6.7%");
    expect(ending(won("resignation"), NAMES)).toBe("Odd Otter won by resignation");
    expect(ending(won("time"), NAMES)).toBe("Odd Otter won on time");
    expect(ending(won("abandonment"), NAMES)).toBe("Odd Otter won by abandonment");
    expect(ending(won("passes"), NAMES)).toBe("Odd Otter won");
  });

  it("says when nobody won, and why", () => {
    expect(ending({ endedBy: "passes", winner: null, margin: 0 }, NAMES)).toBe("A tie");
    expect(ending(unwon("interrupted"), NAMES)).toBe("Interrupted by a restart");
    expect(ending(unwon("aborted"), NAMES)).toBe("Called off");
  });
});

describe("outcome", () => {
  it("says it from one side", () => {
    expect(outcome(won("passes", 0.067), "B")).toBe("Won by 6.7%");
    expect(outcome(won("time"), "W")).toBe("Lost on time");
    expect(outcome(unwon("aborted"), "W")).toBe("Called off");
  });
});
