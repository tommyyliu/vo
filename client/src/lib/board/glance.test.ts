// A board drawn small: its land by side, and the last move ringed only while its stone stands. See
// `glanceScene` in ./model.ts.

import { describe, expect, it } from "vitest";
import { glanceScene } from "./model";
import type { Analysis, Position } from "./rules";

const position: Position = {
  radius: 0.05,
  komi: 0.09,
  stones: [
    { x: 0.25, y: 0.5, c: "B" },
    { x: 0.75, y: 0.5, c: "W" },
  ],
  toMove: "B",
  passes: 0,
};
/** Each stone's cell: the board's left half and right half. Nothing else of an analysis is read. */
const analysis = {
  cells: [
    { polygon: [{ x: 0, y: 0 }, { x: 0.5, y: 0 }, { x: 0.5, y: 1 }, { x: 0, y: 1 }] },
    { polygon: [{ x: 0.5, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0.5, y: 1 }] },
  ],
} as unknown as Analysis;

describe("glanceScene", () => {
  it("gives each side its stones' land, with no front or settled shading", () => {
    const scene = glanceScene(position, analysis, null);
    expect(scene.land.B).toEqual([[[0, 0], [0.5, 0], [0.5, 1], [0, 1]]]);
    expect(scene.land.W).toHaveLength(1);
    expect(scene.front).toEqual([]);
    expect(scene.settled).toEqual([]);
    expect(scene.last).toBeNull();
  });

  it("rings the last move's stone, and nothing for a pass or a stone since taken", () => {
    expect(glanceScene(position, analysis, { kind: "place", x: 0.75, y: 0.5 }).last).toEqual({ x: 0.75, y: 0.5, c: "W" });
    expect(glanceScene(position, analysis, { kind: "pass" }).last).toBeNull();
    expect(glanceScene(position, analysis, { kind: "place", x: 0.1, y: 0.1 }).last).toBeNull();
  });
});
