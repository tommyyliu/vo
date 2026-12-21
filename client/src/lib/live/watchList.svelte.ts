// What the Watch page shows: the games being played, each with its board as it stands, the reviews
// going on, each with its board where its leader is, and the games finished lately, each with its
// board as it ended. The list is asked for again every 15
// seconds while the page is in view, and at once when it comes back into view. Each game's board
// is drawn once the rules are here, and again when its position or last move changes.
//
// Kept apart from the page, which only shows it, so it can be tested without one: asking the
// server, and whether the page is in view, are passed in, and stood in for in the tests. Drawing a
// board needs the rules, so the page hands over a way to draw once they've loaded.

import type { BoardScene } from "../board/scene";
import { call } from "./api";
import type { FinishedGame, WatchedGame, WatchedReview, Watching } from "./wire";

/** A game Watch draws a board for: one being played, or one finished lately. */
export type ListedGame = WatchedGame | FinishedGame;

export const REFRESH_MS = 15_000;

export interface WatchListOptions {
  /** Asks the server for the list: the API, unless stood in for. */
  ask?: () => Promise<Watching>;
  /** Whether the page is in view: `document.visibilityState`, unless stood in for. */
  inView?: () => boolean;
}

/** How the page draws each board, once it has the rules: a game's, and a review's, if it lists them. */
export interface Drawing {
  game(game: ListedGame): BoardScene;
  review?(review: WatchedReview): BoardScene;
}

/** A board drawn, or none if it couldn't be, and what it was drawn from. */
interface Drawn {
  readonly drawnFrom: string;
  readonly scene: BoardScene | undefined;
}

export class WatchList {
  watching = $state.raw<Watching | null>(null);
  failed = $state("");
  /** Each game's board and each review's, by "game <id>" or "review <key>", with the data it was drawn from. */
  #boards = $state.raw(new Map<string, Drawn>());

  readonly #ask: () => Promise<Watching>;
  readonly #inView: () => boolean;
  #draw: Drawing | null = null;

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
  drawWith(draw: Drawing): void {
    this.#draw = draw;
    this.#drawBoards();
  }

  /** A game's board, once drawn. */
  board(game: number): BoardScene | undefined {
    return this.#boards.get(`game ${game}`)?.scene;
  }

  /** A review's board, where its leader is, once drawn. */
  reviewBoard(review: string): BoardScene | undefined {
    return this.#boards.get(`review ${review}`)?.scene;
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

  /** Draws the boards whose position or last move changed, or whose review's tree or leader moved. */
  #drawBoards(): void {
    const draw = this.#draw;
    if (!draw || !this.watching) return;
    const next = new Map<string, Drawn>();
    const keep = (key: string, drawnFrom: string, drawn: () => BoardScene) => {
      const kept = this.#boards.get(key);
      next.set(key, kept?.drawnFrom === drawnFrom ? kept : { drawnFrom, scene: unlessBroken(key, drawn) });
    };
    for (const game of [...this.watching.live, ...this.watching.finished]) {
      keep(`game ${game.id}`, JSON.stringify([game.position, game.last]), () => draw.game(game));
    }
    const drawReview = draw.review;
    for (const review of drawReview ? this.watching.reviewing : []) {
      keep(`review ${review.review}`, JSON.stringify([review.tree, review.at]), () => drawReview!(review));
    }
    this.#boards = next;
  }
}

/**
 * The board `draw` draws, or none if it can't: a review's tree is whatever its leader's browser sent,
 * and one that can't be drawn mustn't take the other boards with it.
 */
function unlessBroken(key: string, draw: () => BoardScene): BoardScene | undefined {
  try {
    return draw();
  } catch (e) {
    console.error(`Couldn't draw ${key}:`, e);
    return undefined;
  }
}
