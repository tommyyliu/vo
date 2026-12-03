// The bot's levels (./levels.ts).

import { describe, expect, it } from "vitest";
import { LEVELS, isLevel } from "./levels";

describe("levels", () => {
  it("names only the three levels, nothing an object has of its own", () => {
    expect(["easy", "normal", "hard"].every(isLevel)).toBe(true);
    expect(isLevel("expert")).toBe(false);
    expect(isLevel("toString")).toBe(false);
  });

  it("gives each harder level more of both time and simulations, so it's harder on any machine", () => {
    const [easy, normal, hard] = [LEVELS.easy, LEVELS.normal, LEVELS.hard];
    expect(easy.thinkMillis < normal.thinkMillis && normal.thinkMillis < hard.thinkMillis).toBe(true);
    expect(easy.maxSimulations < normal.maxSimulations && normal.maxSimulations < hard.maxSimulations).toBe(true);
  });
});
