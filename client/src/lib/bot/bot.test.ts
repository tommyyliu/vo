// The bot as a page holds it (./bot.ts), over a stand-in worker that keeps what it's sent and replies
// as each test says.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Position } from "../board/rules";
import { Bot, type WorkerLike } from "./bot";
import { LEVELS } from "./levels";
import type { FromBot, ToBot, Status } from "./wire";

const POSITION: Position = { radius: 1 / 18, komi: 0.09, toMove: "B", passes: 0, stones: [{ x: 0.25, y: 0.25, c: "W" }] };

function harness() {
  const sent: ToBot[] = [];
  const told: Status[] = [];
  const target = new EventTarget();
  let terminated = false;
  const worker: WorkerLike = {
    postMessage: (request: ToBot) => sent.push(request),
    addEventListener: target.addEventListener.bind(target),
    terminate: () => (terminated = true),
  } as WorkerLike;
  const bot = new Bot((status) => told.push(status), () => worker);
  const reply = (data: FromBot) => target.dispatchEvent(new MessageEvent("message", { data }));
  const moves = () => sent.filter((r) => r.kind === "move");
  return { bot, sent, told, reply, moves, target, terminated: () => terminated };
}

describe("Bot", () => {
  // A bot that couldn't load says why in the console.
  let logged: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    logged = vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    logged.mockRestore();
  });

  it("starts loading as soon as it's made", () => {
    expect(harness().sent).toEqual([{ kind: "warm" }]);
  });

  it("asks for a move on a plain copy of the position, and answers with the bot's", async () => {
    const { bot, reply, moves } = harness();
    const extra = { ...POSITION, held: "by a page" } as Position;
    const answer = bot.move(extra, LEVELS.normal);
    const [asked] = moves();
    expect(asked).toEqual({ kind: "move", id: 1, position: POSITION, budget: LEVELS.normal });
    reply({ kind: "move", id: 1, answer: { point: { x: 0.5, y: 0.5 }, value: 0.1 } });
    await expect(answer).resolves.toEqual({ point: { x: 0.5, y: 0.5 }, value: 0.1 });
  });

  it("rejects a move the search couldn't answer", async () => {
    const { bot, reply } = harness();
    const answer = bot.move(POSITION, LEVELS.easy);
    reply({ kind: "error", id: 1, message: "the engine rejected this position" });
    await expect(answer).rejects.toThrow("the engine rejected this position");
  });

  it("tells how loading goes", () => {
    const { told, reply } = harness();
    reply({ kind: "status", status: { phase: "ready" } });
    expect(told).toEqual([{ phase: "ready" }]);
  });

  it("cancels the search when the move is no longer wanted, and drops its late answer", async () => {
    const { bot, sent, reply } = harness();
    const stop = new AbortController();
    const answer = bot.move(POSITION, LEVELS.easy, stop.signal);
    stop.abort(new Error("taken back"));
    await expect(answer).rejects.toThrow("taken back");
    expect(sent.at(-1)).toEqual({ kind: "cancel", id: 1 });
    reply({ kind: "move", id: 1, answer: { point: null, value: null } });
  });

  it("doesn't ask at all when the move is already unwanted", async () => {
    const { bot, moves } = harness();
    await expect(bot.move(POSITION, LEVELS.easy, AbortSignal.abort(new Error("gone")))).rejects.toThrow("gone");
    expect(moves()).toEqual([]);
  });

  it("fails every move waiting, and every one after, and says so, when the worker can't go on", async () => {
    const { bot, told, target } = harness();
    const answer = bot.move(POSITION, LEVELS.easy);
    // Node has no ErrorEvent: an event with its message is what the bot reads of one.
    target.dispatchEvent(Object.assign(new Event("error"), { message: "the script couldn't load" }));
    await expect(answer).rejects.toThrow("the script couldn't load");
    expect(told).toEqual([{ phase: "failed", message: "the script couldn't load" }]);
    expect(logged).toHaveBeenCalledWith("The bot couldn't load: the script couldn't load.");
    await expect(bot.move(POSITION, LEVELS.easy)).rejects.toThrow("the script couldn't load");
  });

  it("stops the worker for good when closed, failing what it was asked and anything after", async () => {
    const { bot, terminated } = harness();
    const answer = bot.move(POSITION, LEVELS.easy);
    bot.close();
    await expect(answer).rejects.toThrow("the bot was closed");
    expect(terminated()).toBe(true);
    await expect(bot.move(POSITION, LEVELS.easy)).rejects.toThrow("the bot was closed");
  });
});
