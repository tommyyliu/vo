// The sizes a board can have (./sizes.ts).

import { describe, expect, it } from "vitest";
import { komiForSize, sizeAsked } from "./sizes";

describe("sizeAsked", () => {
  const asked = (query: string, otherwise?: number) => sizeAsked(new URLSearchParams(query), otherwise);

  it("takes any whole size from 9 to 19", () => {
    expect([asked("size=9"), asked("size=11"), asked("size=19")]).toEqual([9, 11, 19]);
  });

  it("falls back to the standard size for a size a board can't have, or none", () => {
    for (const query of ["size=8", "size=20", "size=11.5", "size=big", "size=", ""]) expect(asked(query)).toBe(12);
    expect(asked("size=20", 13)).toBe(13);
  });
});

describe("komiForSize", () => {
  it("is 28 r², a whole percent of the board, as the server's", () => {
    expect([9, 11, 12, 13, 19].map(komiForSize)).toEqual([0.09, 0.06, 0.05, 0.04, 0.02]);
  });
});
