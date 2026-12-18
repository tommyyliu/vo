// The problems: each is read from the set, with its task and a question's answer, and starts on a
// board the real rules allow, Black to play. The rules are the WebAssembly the client build makes
// (rules/wasm/build.sh). And the board they're tried on: either side in turn, taken back, started over.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isStep, loadRules } from "../board/rules";
import { FreePlay } from "./freePlay.svelte";
import { PROBLEMS, taskOf } from "./problems";

const rules = loadRules(readFileSync(new URL("../board/wasm/rules_wasm_bg.wasm", import.meta.url)));

describe("taskOf", () => {
  it("keeps a question's answer back from its task", () => {
    expect(taskOf("Is this alive? [It is.]")).toEqual({ task: "Is this alive?", answer: "It is." });
    expect(taskOf(" Black to kill ")).toEqual({ task: "Black to kill", answer: null });
  });
});

describe("the set", () => {
  it("reads every problem, each on a board the rules allow, Black to play", () => {
    expect(PROBLEMS.map((p) => p.task)).toEqual([
      "Black to kill",
      "Black to kill",
      "Is this alive?",
      "Black to live",
      "Black to kill",
    ]);
    expect(PROBLEMS[2]!.answer).toBe("It is.");
    for (const problem of PROBLEMS) {
      expect(problem.start.toMove).toBe("B");
      expect(isStep(rules.play(problem.start, { kind: "pass" }))).toBe(true);
    }
  });
});

describe("FreePlay", () => {
  it("plays either side in turn, takes moves back, and starts over", () => {
    const start = PROBLEMS[0]!.start;
    const play = new FreePlay(rules, start);
    play.pass();
    expect(play.board.position.toMove).toBe("W");
    expect(play.moved).toBe(true);
    play.undo();
    expect(play.board.position).toBe(start);
    expect(play.moved).toBe(false);
    play.pass();
    play.pass();
    expect(play.ended).toBe(true);
    play.undo();
    expect(play.ended).toBe(false);
    play.restart();
    expect(play.board.position).toBe(start);
    expect(play.moved).toBe(false);
  });
});
