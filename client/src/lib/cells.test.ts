// A player's cells: the same picture for the same name, cells that fill the square between them, and
// both sides in every picture. See ./cells.ts.

import { describe, expect, it } from "vitest";
import { cellOf, cellsOf, type Vertex } from "./cells";

/** A shape's area, by the shoelace formula. */
function area(corners: readonly Vertex[]): number {
  let twice = 0;
  corners.forEach(([x, y], i) => {
    const [nx, ny] = corners[(i + 1) % corners.length];
    twice += x * ny - nx * y;
  });
  return Math.abs(twice) / 2;
}

const NAMES = ["kai", "Fluffy Finch 48", "a", "Zz", "someone_with_20chars", "ünïcödé"];

describe("cellOf", () => {
  it("cuts the square halfway between two points", () => {
    const left: Vertex = [0.25, 0.5];
    const right: Vertex = [0.75, 0.5];
    expect(cellOf(left, [left, right])).toEqual([[0, 0], [0.5, 0], [0.5, 1], [0, 1]]);
  });

  it("is the whole square for a point alone", () => {
    const only: Vertex = [0.3, 0.6];
    expect(area(cellOf(only, [only]))).toBe(1);
  });
});

describe("cellsOf", () => {
  it("gives the same picture for the same name", () => {
    for (const name of NAMES) expect(cellsOf(name)).toEqual(cellsOf(name));
  });

  it("gives different names different pictures", () => {
    expect(cellsOf("kai")).not.toEqual(cellsOf("kay"));
  });

  it("fills the square, every cell a real shape", () => {
    for (const name of NAMES) {
      const cells = cellsOf(name);
      for (const { corners } of cells) {
        expect(corners.length).toBeGreaterThanOrEqual(3);
        for (const [x, y] of corners) {
          expect(x).toBeGreaterThanOrEqual(0);
          expect(x).toBeLessThanOrEqual(1);
          expect(y).toBeGreaterThanOrEqual(0);
          expect(y).toBeLessThanOrEqual(1);
        }
      }
      const total = cells.reduce((sum, { corners }) => sum + area(corners), 0);
      expect(total).toBeCloseTo(1, 9);
    }
  });

  it("shows both sides", () => {
    for (const name of NAMES) {
      const sides = new Set(cellsOf(name).map(({ side }) => side));
      expect(sides).toEqual(new Set(["B", "W"]));
    }
  });
});
