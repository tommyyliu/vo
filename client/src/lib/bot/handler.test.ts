// The bot's side of its worker (./handler.ts), with a stand-in engine: each test says how it answers.

import { describe, expect, it } from "vitest";
import type { Position } from "../board/rules";
import { Handler } from "./handler";
import { LEVELS } from "./levels";
import type { Chosen, Engine, Loader } from "./load";
import type { FromBot, ToBot } from "./wire";

const POSITION: Position = { radius: 1 / 18, komi: 0.09, toMove: "W", passes: 0, stones: [{ x: 0.25, y: 0.25, c: "B" }] };
const ask = (id: number, position = POSITION): ToBot => ({ kind: "move", id, position, budget: LEVELS.easy });

/** An engine that answers as `answer` says, keeping what it was asked. */
function engine(answer: (signal?: AbortSignal) => Chosen | Promise<Chosen> = () => ({ pass: false, x: 0.5, y: 0.5 })) {
  const asked: Parameters<Engine["chooseMove"]>[] = [];
  const stand: Engine = {
    chooseMove: async (position, options) => {
      asked.push([position, options]);
      return answer(options.signal);
    },
  };
  return { stand, asked };
}

/** A handler over `load`, keeping everything it would have posted. */
function harness(load: Loader) {
  const replies: FromBot[] = [];
  const handler = new Handler((reply) => replies.push(reply), load);
  const moves = () => replies.filter((r) => r.kind !== "status");
  const statuses = () => replies.flatMap((r) => (r.kind === "status" ? [r.status] : []));
  return { handler, replies, moves, statuses };
}

/** Lets the handler's promises run to their end. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

describe("Handler", () => {
  it("answers a move with the point the search chose", async () => {
    const { stand, asked } = engine();
    const { handler, moves } = harness(async () => stand);
    handler.handle(ask(7));
    await settle();
    expect(moves()).toEqual([{ kind: "move", id: 7, answer: { point: { x: 0.5, y: 0.5 }, value: null } }]);
    expect(asked[0][0]).toEqual(POSITION);
    expect(asked[0][1]).toMatchObject({ ...LEVELS.easy, includeCandidates: true });
  });

  it("answers a pass with no point", async () => {
    const { stand } = engine(() => ({ pass: true }));
    const { handler, moves } = harness(async () => stand);
    handler.handle(ask(1));
    await settle();
    expect(moves()).toEqual([{ kind: "move", id: 1, answer: { point: null, value: null } }]);
  });

  it("gives the move's value for the side that made it, the engine's being Black's", async () => {
    const candidates = [
      { x: 0.5, y: 0.5, value: 0.75 },
      { x: null, y: null, value: -0.9 },
    ];
    const { stand } = engine(() => ({ pass: false, x: 0.5, y: 0.5, candidates }));
    const { handler, moves } = harness(async () => stand);
    handler.handle(ask(1, { ...POSITION, toMove: "W" }));
    handler.handle(ask(2, { ...POSITION, toMove: "B" }));
    await settle();
    expect(moves().map((r) => r.kind === "move" && r.answer.value)).toEqual([-0.75, 0.75]);
  });

  it("finds a pass's value by its missing point, and gives none for a move that wasn't weighed", async () => {
    let chosen: Chosen = { pass: true, candidates: [{ x: 0.1, y: 0.1, value: 0.2 }, { value: -0.4 }] };
    const { stand } = engine(() => chosen);
    const { handler, moves } = harness(async () => stand);
    handler.handle(ask(1, { ...POSITION, toMove: "B" }));
    await settle();
    chosen = { pass: false, x: 0.3, y: 0.3, candidates: [{ x: 0.1, y: 0.1, value: 0.2 }] };
    handler.handle(ask(2));
    await settle();
    expect(moves().map((r) => r.kind === "move" && r.answer.value)).toEqual([-0.4, null]);
  });

  it("says a search failed, never passes for it, and answers the next", async () => {
    let failing = true;
    const { stand } = engine(() => {
      if (failing) throw new Error("the engine rejected this position");
      return { pass: false, x: 0.7, y: 0.7 };
    });
    const { handler, moves } = harness(async () => stand);
    handler.handle(ask(1));
    await settle();
    failing = false;
    handler.handle(ask(2));
    await settle();
    expect(moves()).toEqual([
      { kind: "error", id: 1, message: "the engine rejected this position" },
      { kind: "move", id: 2, answer: { point: { x: 0.7, y: 0.7 }, value: null } },
    ]);
  });

  it("tells how loading goes, then that the bot is ready", async () => {
    const { stand } = engine();
    const { handler, statuses } = harness(async (progress) => {
      progress(100, 40_000_000); // too little to tell
      progress(16_000_000, 40_000_000);
      progress(40_000_000, 40_000_000); // the end, told however little came since
      return stand;
    });
    handler.handle({ kind: "warm" });
    await settle();
    expect(statuses()).toEqual([
      { phase: "loading", loaded: 0, total: null },
      { phase: "loading", loaded: 16_000_000, total: 40_000_000 },
      { phase: "loading", loaded: 40_000_000, total: 40_000_000 },
      { phase: "ready" },
    ]);
  });

  it("loads once however much it's asked, and fails each move when loading fails", async () => {
    let loads = 0;
    const { handler, moves, statuses } = harness(async () => {
      loads += 1;
      throw new Error("couldn't load /bot/model.onnx (404)");
    });
    handler.handle({ kind: "warm" });
    handler.handle(ask(1));
    handler.handle(ask(2));
    await settle();
    expect(loads).toBe(1);
    expect(statuses().at(-1)).toEqual({ phase: "failed", message: "couldn't load /bot/model.onnx (404)" });
    expect(moves().map((r) => r.kind)).toEqual(["error", "error"]);
  });

  it("searches one move at a time", async () => {
    let finish = () => {};
    let running = 0;
    let most = 0;
    const { stand } = engine(async () => {
      running += 1;
      most = Math.max(most, running);
      await new Promise<void>((resolve) => (finish = resolve));
      running -= 1;
      return { pass: true };
    });
    const { handler, moves } = harness(async () => stand);
    handler.handle(ask(1));
    handler.handle(ask(2));
    await settle();
    finish();
    await settle();
    finish();
    await settle();
    expect(most).toBe(1);
    expect(moves().map((r) => r.id)).toEqual([1, 2]);
  });

  it("stops the search a cancel names", async () => {
    let seen: AbortSignal | undefined;
    const { stand } = engine(
      (signal) =>
        new Promise((_, reject) => {
          seen = signal;
          signal?.addEventListener("abort", () => reject(new Error("the search was aborted")));
        })
    );
    const { handler, moves } = harness(async () => stand);
    handler.handle(ask(5));
    await settle();
    handler.handle({ kind: "cancel", id: 5 });
    await settle();
    expect(seen?.aborted).toBe(true);
    expect(moves()).toEqual([{ kind: "error", id: 5, message: "the search was aborted" }]);
  });
});
