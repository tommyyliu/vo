// The Watch page's list with the server, the page's view and drawing stood in for, and time faked:
// when it asks, and which boards it draws. See ./watchList.svelte.ts.

import { afterEach, describe, expect, it, vi } from "vitest";
import type { BoardScene } from "../board/scene";
import { REFRESH_MS, WatchList } from "./watchList.svelte";
import type { WatchedGame, Watching } from "./wire";

afterEach(() => {
  vi.useRealTimers();
});

/** A live game with a different board at each move count. */
function game(id: number, played: number, x = played / 10): WatchedGame {
  const point = { x, y: 0.5 };
  return {
    id,
    played,
    black: { name: "Odd Otter", guest: true },
    white: { name: "Bold Bee", guest: true },
    size: 9,
    position: { radius: 1 / 18, komi: 0.09, stones: played ? [{ ...point, c: "B" }] : [], toMove: "B", passes: 0 },
    last: played ? { kind: "place", ...point } : null,
    ratings: null,
  };
}

/** A list whose server answers with `answers` in turn, the last again and again. */
function listFor(answers: Watching[], { inView = (): boolean => true }: { inView?: () => boolean } = {}) {
  let asked = 0;
  const ask = vi.fn(async () => answers[Math.min(asked++, answers.length - 1)]!);
  const list = new WatchList({ ask, inView });
  /** Each board drawn, as the game and moves it was drawn for. */
  const drawn: string[] = [];
  const draw = (watched: WatchedGame): BoardScene => {
    drawn.push(`${watched.id}:${watched.played}`);
    return { radius: 0, stones: [], land: { B: [], W: [] }, front: [], settled: [], last: null, removed: [] };
  };
  return { list, ask, draw, drawn };
}

describe("WatchList", () => {
  it("asks at once, then every 15 seconds while the page is in view", async () => {
    vi.useFakeTimers();
    let inView = true;
    const { list, ask } = listFor([{ live: [], finished: [] }], { inView: () => inView });
    const stop = list.start();
    expect(ask).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(REFRESH_MS);
    expect(ask).toHaveBeenCalledTimes(2);

    inView = false;
    await vi.advanceTimersByTimeAsync(3 * REFRESH_MS);
    expect(ask).toHaveBeenCalledTimes(2);
    list.cameIntoView();
    expect(ask).toHaveBeenCalledTimes(3);

    stop();
    inView = true;
    await vi.advanceTimersByTimeAsync(3 * REFRESH_MS);
    expect(ask).toHaveBeenCalledTimes(3);
  });

  it("draws the boards once it can, and again only for a game that has moved", async () => {
    const { list, draw, drawn } = listFor([
      { live: [game(1, 0), game(2, 4)], finished: [] },
      { live: [game(1, 0), game(2, 5)], finished: [] },
      { live: [game(2, 5)], finished: [] },
    ]);
    await list.refresh();
    expect(list.board(1)).toBeUndefined();
    list.drawWith(draw);
    expect(drawn).toEqual(["1:0", "2:4"]);

    await list.refresh();
    expect(drawn).toEqual(["1:0", "2:4", "2:5"]);
    await list.refresh();
    expect(list.board(1), "a game no longer live has no board").toBeUndefined();
    expect(list.board(2)).toBeDefined();
  });

  it("redraws a replacement move even when the move count stays the same", async () => {
    const { list, draw, drawn } = listFor([
      { live: [game(1, 1, 0.25)], finished: [] },
      { live: [game(1, 1, 0.75)], finished: [] },
    ]);
    list.drawWith(draw);
    await list.refresh();
    const original = list.board(1);
    await list.refresh();
    expect(drawn).toEqual(["1:1", "1:1"]);
    expect(list.board(1)).not.toBe(original);
  });

  it("says why it couldn't ask, and forgets it once it can", async () => {
    let up = false;
    const list = new WatchList({
      ask: async () => {
        if (!up) throw new Error("There's no server.");
        return { live: [], finished: [] };
      },
      inView: () => true,
    });
    await list.refresh();
    expect(list.failed).toBe("There's no server.");
    up = true;
    await list.refresh();
    expect(list.failed).toBe("");
    expect(list.watching).toEqual({ live: [], finished: [] });
  });
});
