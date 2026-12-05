// The rules lesson, played under the real rules: each step's way through is done, and a move
// beside the point fails it, as the step says. The rules are the WebAssembly the client build makes
// (rules/wasm/build.sh), which these tests need built first.

import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { aim, boardModel } from "../board/model";
import { boardOf, loadRules, type Point } from "../board/rules";
import { ANSWER_MS, LessonPlay } from "./lessonPlay.svelte";
import { RULES_LESSON } from "./rulesLesson";

const rules = loadRules(readFileSync(new URL("../board/wasm/rules_wasm_bg.wasm", import.meta.url)));
const [land, groups, wayOut, capturing, theEnd] = RULES_LESSON;

/** Plays the player's stone at the legal point nearest `at`, and lets the other side answer. */
function placeNear(play: LessonPlay, at: Point): void {
  const model = boardModel(play.board);
  const snapped = rules.snap(play.board.position, at);
  const aimed = snapped && aim(rules, model, snapped);
  if (!aimed) throw new Error(`no stone fits near ${at.x}, ${at.y}`);
  play.place(aimed);
  vi.advanceTimersByTime(ANSWER_MS);
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("the rules lesson", () => {
  it("starts every step on a board the rules allow", () => {
    for (const step of RULES_LESSON) expect(boardOf(rules, step.start).analysis.playable).toBe(true);
  });

  it("Land: a stone beside Black's takes the bigger side; one in a corner doesn't", () => {
    const beside = new LessonPlay(rules, land);
    placeNear(beside, { x: 0.48, y: 0.56 });
    expect(beside.verdict).toEqual({ done: expect.stringMatching(/^White holds 5\d/) });

    const corner = new LessonPlay(rules, land);
    placeNear(corner, { x: 0.9, y: 0.1 });
    expect(corner.verdict).toHaveProperty("failed");
  });

  it("Groups: one stone in the middle splits White and joins Black", () => {
    const middle = new LessonPlay(rules, groups);
    placeNear(middle, { x: 0.5, y: 0.5 });
    expect(middle.verdict).toEqual({ done: "One stone did both." });

    const aside = new LessonPlay(rules, groups);
    placeNear(aside, { x: 0.1, y: 0.1 });
    expect(aside.verdict).toEqual({ failed: "White's still one group, and Black's still two." });
  });

  it("A way out: a stone in the opening gets out; one elsewhere, and White shuts them in", () => {
    const out = new LessonPlay(rules, wayOut);
    placeNear(out, { x: 0.5, y: 0.5 });
    expect(out.verdict).toEqual({ done: "Out, and joined to their friends." });

    const elsewhere = new LessonPlay(rules, wayOut);
    placeNear(elsewhere, { x: 0.1, y: 0.1 });
    expect(elsewhere.verdict).toEqual({ failed: "White shut them in." });
    expect(elsewhere.board.last?.removed).toHaveLength(2);
  });

  it("Capturing: a stone in the opening takes both; one elsewhere, and they get out", () => {
    const shut = new LessonPlay(rules, capturing);
    placeNear(shut, { x: 0.5, y: 0.5 });
    expect(shut.verdict).toEqual({ done: "Shut in, and both taken." });
    expect(shut.board.last?.removed).toHaveLength(2);

    const elsewhere = new LessonPlay(rules, capturing);
    placeNear(elsewhere, { x: 0.1, y: 0.1 });
    expect(elsewhere.verdict).toEqual({ failed: "They got out." });
  });

  it("The end: passing at once loses; a stone in the opening on the front, then a pass, wins", () => {
    const passed = new LessonPlay(rules, theEnd);
    passed.pass();
    expect(passed.verdict).toEqual({ failed: "Black wins by 1.2%." });

    // Anywhere in the opening: its corners, and its middle.
    for (const at of [{ x: 0.46, y: 0.54 }, { x: 0.65, y: 0.52 }, { x: 0.55, y: 0.53 }]) {
      const front = new LessonPlay(rules, theEnd);
      placeNear(front, at);
      expect(front.verdict).toBeNull();
      expect(front.board.last?.move).toEqual({ kind: "pass", color: "B" });
      front.pass();
      expect(front.verdict).toEqual({ done: expect.stringMatching(/^White wins by/) });
    }
  });

  it("starts a step over, an answer on its way called off", () => {
    const play = new LessonPlay(rules, wayOut);
    const model = boardModel(play.board);
    play.place(aim(rules, model, rules.snap(play.board.position, { x: 0.1, y: 0.1 })!)!);
    expect(play.answering).toBe(true);
    play.restart();
    vi.advanceTimersByTime(ANSWER_MS);
    expect(play.board.position).toBe(wayOut.start);
    expect(play.verdict).toBeNull();
    expect(play.yourTurn).toBe(true);
  });
});
