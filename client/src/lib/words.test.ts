// How a game's end, and where in it something was said, are said. See ./words.ts.

import { describe, expect, it } from "vitest";
import type { GameResult } from "./live/wire";
import { endedHow, ending, outcome, percent, rating, ratingAt, saidAt, seatResult } from "./words";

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

describe("endedHow", () => {
  it("says how a game ended, without who won", () => {
    expect(endedHow(won("passes", 0.067))).toBe("By 6.7%");
    expect(endedHow(won("resignation"))).toBe("By resignation");
    expect(endedHow(won("time"))).toBe("Out of time");
    expect(endedHow(won("passes"))).toBe("Won");
    expect(endedHow({ endedBy: "passes", winner: null, margin: 0 })).toBe("A tie");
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

describe("seatResult", () => {
  it("gives the winner the margin, and says how it ended for the loser", () => {
    expect(seatResult(won("passes", 0.067), "B")).toBe("Won by 6.7%");
    expect(seatResult(won("passes", 0.067), "W")).toBe("Lost");
    expect(seatResult(won("resignation"), "B")).toBe("Won");
    expect(seatResult(won("resignation"), "W")).toBe("Resigned");
    expect(seatResult(won("time"), "W")).toBe("Out of time");
    expect(seatResult(won("abandonment"), "W")).toBe("Left");
  });

  it("says the same for both sides when nobody won", () => {
    expect(seatResult(unwon("aborted"), "B")).toBe("Called off");
    expect(seatResult(unwon("interrupted"), "W")).toBe("Interrupted");
  });
});

describe("outcome", () => {
  it("says it from one side", () => {
    expect(outcome(won("passes", 0.067), "B")).toBe("Won by 6.7%");
    expect(outcome(won("time"), "W")).toBe("Lost on time");
    expect(outcome(unwon("aborted"), "W")).toBe("Called off");
  });
});

describe("ratings", () => {
  const settled = (value: number) => ({ rating: value, deviation: 60, provisional: false });
  it("are whole points, with a question mark while provisional", () => {
    expect(rating(settled(1611.6))).toBe("1612");
    expect(rating({ rating: 1500, deviation: 350, provisional: true })).toBe("1500?");
  });

  it("say where a game left them, and how they moved", () => {
    expect(ratingAt({ before: settled(1612), after: settled(1621.2) })).toBe("1621 +9");
    expect(ratingAt({ before: settled(1612), after: settled(1603) })).toBe("1603 −9");
    expect(ratingAt({ before: settled(1612), after: settled(1612.3) })).toBe("1612 ±0");
    expect(ratingAt({ before: settled(1612), after: null })).toBe("1612");
  });
});

describe("saidAt", () => {
  it("counts moves as the analysis page's headings do, and names the start and a line tried", () => {
    expect(saidAt(14)).toEqual({ mark: "14", words: "Said after move 14" });
    expect(saidAt(14, true)).toEqual({ mark: "14", words: "Said after move 14, tried" });
    expect(saidAt(0)).toEqual({ mark: "Start", words: "Said at the start" });
  });
});
