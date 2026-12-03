// Setting a board up by hand. See ./setup.ts.

import { describe, expect, it } from "vitest";
import type { Position } from "./rules";
import { applySetup } from "./setup";

const before: Position = {
  radius: 0.05,
  komi: 0,
  stones: [
    { x: 0.1, y: 0.1, c: "B" },
    { x: 0.2, y: 0.2, c: "W" },
    { x: 0.3, y: 0.3, c: "B" },
  ],
  toMove: "W",
  passes: 1,
};

describe("applySetup", () => {
  it("puts stones on, over any already there, and clears points", () => {
    const after = applySetup(before, {
      add: [{ x: 0.2, y: 0.2, c: "B" }, { x: 0.4, y: 0.4, c: "W" }],
      remove: [{ x: 0.1, y: 0.1 }, { x: 0.9, y: 0.9 }],
      toMove: null,
    });
    expect(after.stones).toEqual([
      { x: 0.3, y: 0.3, c: "B" },
      { x: 0.2, y: 0.2, c: "B" },
      { x: 0.4, y: 0.4, c: "W" },
    ]);
  });

  it("keeps the turn unless it says whose it is, and starts the passes again", () => {
    expect(applySetup(before, { add: [], remove: [], toMove: null })).toMatchObject({ toMove: "W", passes: 0 });
    expect(applySetup(before, { add: [], remove: [], toMove: "B" }).toMove).toBe("B");
  });
});
