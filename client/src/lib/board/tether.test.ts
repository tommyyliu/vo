import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createAimer } from "./aimer";
import { boardModel } from "./model";
import { pressed } from "./play";
import { boardOf, loadRules, type Point, type Stone } from "./rules";
import { connectionRegion, guaranteedReach } from "./connection";
import { createTether } from "./tether";

const rules = loadRules(readFileSync(new URL("./wasm/rules_wasm_bg.wasm", import.meta.url)));
const anchor: Stone = { x: 0.5, y: 0.5, c: "B" };
const radius = 0.05;
const diameter = 2 * radius;
const reach = guaranteedReach(radius);
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

function board(stones: Stone[], r = radius) {
  return boardModel(boardOf(rules, { stones, radius: r, toMove: "B", komi: 0.05, passes: 0 }));
}

describe("tethered placement", () => {
  it("keeps a legal pointer in place and projects nearer and farther pointers to the two limits", () => {
    const tether = createTether(board([anchor]), anchor)!;
    expect(tether.snap({ x: 0.62, y: 0.5 })).toEqual({ x: 0.62, y: 0.5 });
    expect(tether.snap({ x: 0.51, y: 0.5 })!.x).toBeCloseTo(0.6, 10);
    expect(distance(anchor, tether.snap(anchor)!)).toBeCloseTo(diameter, 10);
    expect(distance(anchor, tether.snap({ x: 0.9, y: 0.7 })!)).toBeCloseTo(reach, 10);
    expect(reach).toBeLessThan(Math.SQRT2 * diameter);
  });

  it("slides around an obstructing stone and stays clear of it", () => {
    const blocker: Stone = { x: 0.66, y: 0.5, c: "W" };
    const tether = createTether(board([anchor, blocker]), anchor)!;
    const p = tether.snap({ x: 0.95, y: 0.55 })!;
    expect(p.y).toBeGreaterThan(anchor.y);
    expect(distance(p, anchor)).toBeGreaterThan(reach);
    expect(distance(p, blocker)).toBeGreaterThanOrEqual(diameter - 1e-10);
  });

  it("can reach the intersection with a board edge", () => {
    const edge = { ...anchor, y: 0.12 };
    const tether = createTether(board([edge]), edge)!;
    const p = tether.snap({ x: 0.7, y: 0 })!;
    expect(p.y).toBeCloseTo(radius, 10);
    expect(distance(p, edge)).toBeGreaterThan(reach);
  });

  it("leaves the same inset along a wall without extending inland", () => {
    const edge = { ...anchor, y: radius };
    const model = board([edge]);
    const region = connectionRegion(model.position, edge);
    const limit = diameter * (Math.sqrt(3) - 1 / 60);
    expect(region.accepts({ x: edge.x + limit - 0.0001, y: radius })).toBe(true);
    expect(region.accepts({ x: edge.x + limit, y: radius })).toBe(false);
    expect(region.accepts({ x: edge.x, y: radius + 1.6 * diameter })).toBe(false);
    const tether = createTether(model, edge)!;
    const p = tether.snap({ x: 0.7, y: 0 })!;
    expect(p.x - edge.x).toBeCloseTo(limit, 4);
    expect(p.y).toBeCloseTo(radius, 8);
  });

  it("keeps a longer placement only in the direction protected by a blocker", () => {
    const at = { x: 0.66, y: 0.5 };
    const model = board([anchor, { x: 0.58, y: 0.65, c: "W" }]);
    const tether = createTether(model, anchor)!;
    expect(tether.snap(at)).toEqual(at);
    expect(tether.snap({ x: 0.34, y: 0.5 })).not.toEqual({ x: 0.34, y: 0.5 });
    const aimer = createAimer(rules);
    const preview = aimer.at(model, { ...at, tether });
    expect(preview?.at).toEqual(at);
    expect(pressed(aimer, model, { ...at, tether })).toEqual({ aim: preview });
  });

  it("requires a blocker to close a gap by more than the safety margin", () => {
    // At the outer probe (0.66, 0.5) a cutter tangent to both stones
    // would sit at (0.58, 0.56). The played stone stays one inset inside.
    const at = { x: 0.66 - diameter / 60, y: 0.5 };
    function protectedBy(overlap: number) {
      const model = board([
        anchor,
        { x: 0.58, y: 0.437, c: "W" },
        { x: 0.58, y: 0.66 - overlap, c: "W" },
      ]);
      return connectionRegion(model.position, anchor).accepts(at);
    }
    expect(protectedBy(0.000002)).toBe(false);
    expect(protectedBy(0.0001)).toBe(true);
    const tight = board([anchor, { x: 0.58, y: 0.437, c: "W" }, { x: 0.58, y: 0.6599, c: "W" }]);
    expect(connectionRegion(tight.position, anchor).accepts({ x: 0.66, y: 0.5 })).toBe(false);
  });

  it("allows for a cut that fits only within the rules' overlap tolerance", () => {
    // At size 12 these two moves hit whole pixels on a 600px board.
    const start = { ...anchor, x: 0.5000001 };
    const model = board([
      start,
      { x: 340 / 600, y: 380 / 600 - 8e-8, c: "W" },
      { x: 340 / 600, y: 263 / 600, c: "W" },
    ], 1 / 24);
    const at = { x: 380 / 600, y: 300 / 600 };
    const cut = { x: 340 / 600, y: 330 / 600 };
    const aimer = createAimer(rules);
    const unsafe = aimer.at(model, at)!;
    const reply = aimer.at(aimer.after(unsafe), cut)!;
    expect(reply.at).toEqual(cut);
    expect(reply.step.removed).toHaveLength(0);
    expect(unsafe.after.analysis.group[0]).toBe(unsafe.after.analysis.group[3]);
    expect(reply.after.analysis.group[0]).not.toBe(reply.after.analysis.group[3]);

    const tether = createTether(model, start)!;
    const safe = aimer.at(model, { ...at, tether })!;
    expect(safe.at).not.toEqual(at);
    const response = aimer.at(aimer.after(safe), cut)!;
    expect(response.after.analysis.group[0]).toBe(response.after.analysis.group[3]);
  });

  it("rechecks the shared edge if the move captures a stone protecting it", () => {
    const corner = { ...anchor, x: 0.05, y: 0.05 };
    const blocker: Stone = { x: 0.06, y: 0.22, c: "W" };
    const model = board([corner, { x: 0.07, y: 0.34, c: "B" }, blocker, { x: 0.23, y: 0.31, c: "B" }]);
    const tether = createTether(model, corner)!;
    const at = { x: 0.185, y: 0.145 };
    expect(tether.snap(at)).toEqual(at);
    const aimer = createAimer(rules);
    const unsafe = aimer.at(model, at)!;
    expect(unsafe.step.removed).toContainEqual(blocker);
    expect(tether.survives(unsafe.after, at)).toBe(false);
    const safe = aimer.at(model, { ...at, tether })!;
    expect(distance(safe.at, corner)).toBeCloseTo(reach, 8);
    expect(tether.survives(safe.after, safe.at)).toBe(true);
  });

  it("won't play elsewhere when the anchor is enclosed, stale or the wrong colour", () => {
    const ring = Array.from({ length: 6 }, (_, i): Stone => ({
      c: "W", x: 0.5 + diameter * Math.cos(i * Math.PI / 3), y: 0.5 + diameter * Math.sin(i * Math.PI / 3),
    }));
    const model = board([anchor, ...ring]);
    const aimer = createAimer(rules);
    const at = { x: 0.9, y: 0.9 };
    expect(aimer.at(model, at)).not.toBeNull();
    expect(createTether(model, ring[0]!)).toBeNull();
    expect(createTether(model, { ...anchor, x: 0.3 })).toBeNull();
    for (const tether of [createTether(model, anchor)!, createTether(board([anchor]), anchor)!]) {
      expect(aimer.at(model, { ...at, tether })).toBeNull();
      expect(pressed(aimer, model, { ...at, tether })).toHaveProperty("refusal");
    }
  });

  it("refuses a placement that would remove the tethered group", () => {
    const stone: Stone = { x: 0.25, y: 0.25, c: "B" };
    const model = board([stone, { ...stone, y: 0.75 }, { ...stone, x: 0.75, y: 0.75 }], 0.25);
    const at = { x: 0.75, y: 0.25 };
    const aimer = createAimer(rules);
    expect(aimer.at(model, at)!.step.removed).toHaveLength(4);
    expect(aimer.at(model, { ...at, tether: createTether(model, stone)! })).toBeNull();
  });

  it.each([9, 12, 19])("keeps an edge even with opponents as close as possible on both sides at size %i", (size) => {
    const model = board([anchor], 1 / (2 * size));
    const aimer = createAimer(rules);
    const at = { x: 1, y: 0.5, tether: createTether(model, anchor)! };
    const preview = aimer.at(model, at)!;
    const oldLimit = Math.SQRT2 / size - 1e-5;
    expect((oldLimit - distance(anchor, preview.at)) * size).toBeCloseTo(1 / 60, 9);
    const result = pressed(aimer, model, at);
    expect("aim" in result && result.aim).toBe(preview);
    const x = (anchor.x + preview.at.x) / 2;
    const dy = Math.sqrt((1 / size) ** 2 - (x - anchor.x) ** 2);
    const surrounded = board([anchor, { ...preview.at, c: "B" },
      { x, y: anchor.y + dy, c: "W" }, { x, y: anchor.y - dy, c: "W" }], model.position.radius);
    const edge = surrounded.analysis.cells[0]!.edges.find((e) => e.across === 1)!;
    expect(distance(edge.a, edge.b) * size * 60).toBeCloseTo(1.98, 1);
  });
});
