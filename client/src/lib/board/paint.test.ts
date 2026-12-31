import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { slate } from "./looks";
import { aim, aimMarks, boardModel, boardScene } from "./model";
import { paintAim, paintBoard, paintFront } from "./paint";
import { boardOf, loadRules, type Stone } from "./rules";
import type { BoardScene, Polyline } from "./scene";

const rules = loadRules(readFileSync(new URL("./wasm/rules_wasm_bg.wasm", import.meta.url)));
const view = { id: "test", px: 720 };
const square: Stone[] = [
  { x: 0.375, y: 0.375, c: "B" },
  { x: 0.625, y: 0.375, c: "W" },
  { x: 0.625, y: 0.625, c: "B" },
  { x: 0.375, y: 0.625, c: "W" },
];

function model(stones: Stone[]) {
  return boardModel(boardOf(rules, { stones, radius: 1 / 24, komi: 0.05, passes: 0, toMove: "W" }));
}

describe("crosscuts", () => {
  it.each(["0123", "0321", "1032"])("keeps all four arms at the exact point in order %s", (order) => {
    const scene = boardScene(model(Array.from(order, (i) => square[Number(i)]!)));
    const svg = paintFront(scene, slate.front, view);
    expect(svg).not.toContain("Q");
    expect(svg.match(/[ML]0\.5 0\.5/g)).toHaveLength(4);
  });

  it("keeps the junction sharp even when only two arms are new in the preview", () => {
    const before = model(square.slice(0, 3));
    const move = aim(rules, before, square[3]!)!;
    const after = boardModel(move.after);
    const svg = paintAim(boardScene(after), aimMarks(move, before, after), slate, view);
    expect(move.frontAdded).toHaveLength(2);
    expect(svg).toContain(`stroke="${slate.aim.ink}"`);
    expect(svg).not.toContain("Q0.5 0.5 ");
  });

  it.each(["0123", "0321", "1032"])("respects a point contact when cells disagree slightly in order %s", (order) => {
    const stones = [{ ...square[0]!, x: 0.3750001 }, ...square.slice(1)];
    const board = model(Array.from(order, (i) => stones[Number(i)]!));
    expect(new Set(board.analysis.group).size).toBe(4);
    expect(board.front).toHaveLength(4);
    expect(paintFront(boardScene(board), slate.front, view)).not.toContain("Q");
  });

  it("keeps a crossing sharp when Black connects around the outside", () => {
    const board = model([...square,
      { x: 0.375, y: 0.175, c: "B" }, { x: 0.625, y: 0.175, c: "B" },
      { x: 0.825, y: 0.175, c: "B" }, { x: 0.825, y: 0.375, c: "B" },
      { x: 0.825, y: 0.625, c: "B" },
    ]);
    expect(board.analysis.group[0]).toBe(board.analysis.group[2]);
    const svg = paintFront(boardScene(board), slate.front, view);
    expect(svg).not.toContain("Q0.5 0.5 ");
    expect(svg.match(/[ML]0\.5 0\.5(?=[MLQZ"])/g)).toHaveLength(4);
  });

  it.each([-0.0001, 0.0001])("rounds both bends for a real connection (offset %f)", (dx) => {
    const board = model([{ ...square[0]!, x: square[0]!.x + dx }, ...square.slice(1)]);
    const groups = board.analysis.group;
    expect(groups[0] === groups[2]).toBe(dx > 0);
    expect(groups[1] === groups[3]).toBe(dx < 0);
    expect(paintFront(boardScene(board), slate.front, view).match(/Q/g)).toHaveLength(2);
  });

  it("ends a new arm's dashes halfway around a bend shared with an old arm", () => {
    const before = model([{ ...square[0]!, x: 0.37499 }, ...square.slice(1, 3)]);
    const move = aim(rules, before, square[3]!)!;
    const after = boardModel(move.after);
    const svg = paintAim(boardScene(after), aimMarks(move, before, after), slate, view);
    const moved = svg.match(/<path d="([^"]+)"[^>]*stroke-dasharray/)![1]!;
    expect(moved.match(/Q/g)).toHaveLength(2);
    expect(moved).not.toContain("0.5 0.5M");
    // The first arm runs up from the bottom. Its bend turns right at (0.5, 0.5).
    const offset = Math.SQRT2 * (3.75 + 2.5) / (4 * view.px);
    expect(moved).toContain(`${(0.5 + offset).toFixed(5)} ${(0.5 + offset).toFixed(5)}`);
  });
});

describe("uniform front rounding", () => {
  const bend: Polyline = [[0, 0.5], [0.5, 0.5], [0.5, 1]];
  const scene: BoardScene = { ...boardScene(model(square)), front: [bend] };

  it.each([[312, 2], [600, 3.125], [720, 3.75], [1440, 4]])(
    "uses the same 2.5 px right-angle gap target at %i px", (px, weight) => {
      const svg = paintFront(scene, slate.front, { ...view, px });
      const width = Number(svg.match(/stroke-width="([^"]+)"/)![1]) * px;
      const inset = (0.5 - Number(svg.match(/L([\d.]+) 0.5Q/)![1])) * px;
      expect(Math.abs(width - weight)).toBeLessThan(0.01);
      expect(Math.abs(inset / Math.SQRT2 - width - 2.5)).toBeLessThan(0.02);
    },
  );

  it("uses the stroke's curve for both fills and both settled clips", () => {
    const board = boardScene(model(square.slice(0, 3)));
    const svg = paintBoard(board, slate, view);
    const curve = paintFront(board, slate.front, view).match(/Q[\d. ]+/)![0];
    expect(svg.split(curve).length - 1).toBe(5);
    expect(svg.match(/fill-rule="evenodd"/g)).toHaveLength(2);
    expect(svg.match(/clip-rule="evenodd"/g)).toHaveLength(2);
  });

  it("limits both cuts to half a short edge and skips collapsed edges", () => {
    const short: Polyline = [[0, 0.5], [0.5, 0.5], [0.5, 0.5], [0.5, 0.502], [1, 0.502]];
    const svg = paintFront({ ...scene, front: [short] }, slate.front, view);
    expect(svg).toContain("L0.499 0.5Q0.5 0.5 0.5 0.501L0.5 0.501Q0.5 0.502 0.501 0.502");
  });

  it("rounds the seam of a ring unless it returns to a junction", () => {
    const ring: Polyline = [[0.5, 0.5], [0.8, 0.5], [0.8, 0.8], [0.5, 0.8], [0.5, 0.5]];
    const alone = paintFront({ ...scene, front: [ring] }, slate.front, view);
    expect(alone.match(/Q/g)).toHaveLength(4);
    const touching = paintFront({ ...scene, front: [ring, [[0, 0.5], [0.5, 0.5]], [[0.5, 0], [0.5, 0.5]]] }, slate.front, view);
    expect(touching.match(/Q/g)).toHaveLength(3);
    expect(touching).not.toContain("Q0.5 0.5 ");
  });
});
