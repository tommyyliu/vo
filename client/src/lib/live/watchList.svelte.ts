// What the Watch page shows: the games being played, each with its board as it stands, and the
// games finished lately. The list is asked for again every 15 seconds while the page is in view,
// and at once when it comes back into view. Each live game's board is drawn once the rules are
// here, and again only when the game has moved.
//
// Kept apart from the page, which only shows it, so it can be tested without one: asking the
// server, and whether the page is in view, are passed in, and stood in for in the tests. Drawing a
// board needs the rules, so the page hands over a way to draw once they've loaded.

import type { BoardScene } from "../board/scene";
import { call } from "./api";
import type { WatchedGame, Watching } from "./wire";

export const REFRESH_MS = 15_000;

export interface WatchListOptions {
  /** Asks the server for the list: the API, unless stood in for. */
  ask?: () => Promise<Watching>;
  /** Whether the page is in view: `document.visibilityState`, unless stood in for. */
  inView?: () => boolean;
}

export class WatchList {
  watching = $state.raw<Watching | null>(null);
  failed = $state("");
  /** Each live game's board, by game, and how many moves it had when drawn. */
  #boards = $state.raw(new Map<number, { played: number; scene: BoardScene }>());

  readonly #ask: () => Promise<Watching>;
  readonly #inView: () => boolean;
  #draw: ((game: WatchedGame) => BoardScene) | null = null;

  constructor(options: WatchListOptions = {}) {
    this.#ask = options.ask ?? (() => call<Watching>("GET", "/watch"));
    this.#inView = options.inView ?? (() => document.visibilityState === "visible");
  }

  /** Asks for the list now, and every `REFRESH_MS` while the page is in view. Answers how to stop. */
  start(): () => void {
    void this.refresh();
    const timer = setInterval(() => {
      if (this.#inView()) void this.refresh();
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }

  /** The page is back in view: the list is asked for at once, rather than at the next refresh. */
  cameIntoView(): void {
    void this.refresh();
  }

  /** Draws the boards from now on, with the rules: until then the games are listed without them. */
  drawWith(draw: (game: WatchedGame) => BoardScene): void {
    this.#draw = draw;
    this.#drawBoards();
  }

  /** A live game's board, once drawn. */
  board(game: number): BoardScene | undefined {
    return this.#boards.get(game)?.scene;
  }

  async refresh(): Promise<void> {
    try {
      this.watching = await this.#ask();
      this.failed = "";
      this.#drawBoards();
    } catch (e) {
      this.failed = e instanceof Error ? e.message : String(e);
    }
  }

  /** Draws each live game's board. One that hasn't moved since keeps the board it has. */
  #drawBoards(): void {
    const draw = this.#draw;
    if (!draw || !this.watching) return;
    const next = new Map<number, { played: number; scene: BoardScene }>();
    for (const game of this.watching.live) {
      const kept = this.#boards.get(game.id);
      next.set(game.id, kept?.played === game.played ? kept : { played: game.played, scene: draw(game) });
    }
    this.#boards = next;
  }
}
