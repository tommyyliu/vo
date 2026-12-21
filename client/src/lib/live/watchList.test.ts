// The Watch page's list with the server, the page's view and drawing stood in for, and time faked:
// when it asks, and which boards it draws. See ./watchList.svelte.ts.

import { afterEach, describe, expect, it, vi } from "vitest";
import type { BoardScene } from "../board/scene";
import { REFRESH_MS, WatchList, type Drawing } from "./watchList.svelte";
import type { FinishedGame, WatchedGame, WatchedReview, Watching } from "./wire";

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
    dead: [],
    ratings: null,
  };
}

/** A game finished lately, its board as it ended. */
function finished(id: number): FinishedGame {
  const { black, white, size, position, last, ratings } = game(id, 1);
  return { id, black, white, size, position, last, dead: [], ratings, result: { endedBy: "resignation", winner: "B", margin: null } };
}

/** A review going on, its leader at `at`. */
function review(key: string, at: number[]): WatchedReview {
  const { black, white, size, ratings } = game(1, 0);
  const record = { black, white, size, radius: 1 / 18, komi: 0.09, moves: [], result: { endedBy: "resignation" as const, winner: "B" as const, margin: null }, dead: [], ratings };
  return { review: key, title: "Odd Otter vs Bold Bee", game: 1, record, tree: null, at, here: { people: [black], leader: black.name } };
}

/** A list whose server answers with `answers` in turn, the last again and again. */
function listFor(answers: Watching[], { inView = (): boolean => true }: { inView?: () => boolean } = {}) {
  let asked = 0;
  const ask = vi.fn(async () => answers[Math.min(asked++, answers.length - 1)]!);
  const list = new WatchList({ ask, inView });
  /** Each board drawn, as the game and moves it was drawn for, or that it's over; or the review and where its leader was. */
  const drawn: string[] = [];
  const blank = (): BoardScene => ({ radius: 0, stones: [], land: { B: [], W: [] }, front: [], settled: [], last: null, removed: [] });
  const draw: Drawing = {
    game: (listed) => {
      drawn.push(`${listed.id}:${"played" in listed ? listed.played : "over"}`);
      return blank();
    },
    review: (review) => {
      drawn.push(`${review.review}@${review.at.join(".")}`);
      return blank();
    },
  };
  return { list, ask, draw, drawn };
}

describe("WatchList", () => {
  it("asks at once, then every 15 seconds while the page is in view", async () => {
    vi.useFakeTimers();
    let inView = true;
    const { list, ask } = listFor([{ live: [], reviewing: [], finished: [] }], { inView: () => inView });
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
      { live: [game(1, 0), game(2, 4)], reviewing: [], finished: [] },
      { live: [game(1, 0), game(2, 5)], reviewing: [], finished: [] },
      { live: [game(2, 5)], reviewing: [], finished: [] },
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

  it("draws a finished game's board once, as it ended", async () => {
    const { list, draw, drawn } = listFor([
      { live: [game(1, 3)], reviewing: [], finished: [finished(2)] },
      { live: [], reviewing: [], finished: [finished(1), finished(2)] },
    ]);
    list.drawWith(draw);
    await list.refresh();
    expect(drawn).toEqual(["1:3", "2:over"]);
    await list.refresh();
    expect(drawn, "the game that ended is drawn as it ended; the other is kept").toEqual(["1:3", "2:over", "1:over"]);
    expect(list.board(2)).toBeDefined();
  });

  it("draws a review's board again only when its leader goes elsewhere", async () => {
    const { list, draw, drawn } = listFor([
      { live: [], reviewing: [review("k1", [0])], finished: [] },
      { live: [], reviewing: [review("k1", [0])], finished: [] },
      { live: [], reviewing: [review("k1", [0, 0])], finished: [] },
    ]);
    list.drawWith(draw);
    await list.refresh();
    await list.refresh();
    await list.refresh();
    expect(drawn).toEqual(["k1@0", "k1@0.0"]);
    expect(list.reviewBoard("k1")).toBeDefined();
  });

  it("lists a review whose board can't be drawn without one, and draws the others", async () => {
    const { list, draw } = listFor([{ live: [game(1, 1)], reviewing: [review("broken", []), review("k1", [])], finished: [] }]);
    const said = vi.spyOn(console, "error").mockImplementation(() => {});
    const { review: drawReview } = draw;
    list.drawWith({
      ...draw,
      review: (shown) => {
        if (shown.review === "broken") throw new RangeError("Maximum call stack size exceeded");
        return drawReview!(shown);
      },
    });
    await list.refresh();
    expect(list.reviewBoard("broken")).toBeUndefined();
    expect(list.reviewBoard("k1")).toBeDefined();
    expect(list.board(1)).toBeDefined();
    expect(list.failed).toBe("");
    expect(said).toHaveBeenCalledOnce();
    said.mockRestore();
  });

  it("redraws a replacement move even when the move count stays the same", async () => {
    const { list, draw, drawn } = listFor([
      { live: [game(1, 1, 0.25)], reviewing: [], finished: [] },
      { live: [game(1, 1, 0.75)], reviewing: [], finished: [] },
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
        return { live: [], reviewing: [], finished: [] };
      },
      inView: () => true,
    });
    await list.refresh();
    expect(list.failed).toBe("There's no server.");
    up = true;
    await list.refresh();
    expect(list.failed).toBe("");
    expect(list.watching).toEqual({ live: [], reviewing: [], finished: [] });
  });
});
