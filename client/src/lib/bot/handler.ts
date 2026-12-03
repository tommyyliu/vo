// The bot's side of its worker: it loads the engine once, and answers each move asked for with the
// move the search chose and the search's value for it. Kept apart from the worker's own file
// (./bot.worker.ts), which only joins it to the page's messages, so it's tested with a stand-in engine.

import type { Point } from "../board/rules";
import type { Chosen, Engine, Loader } from "./load";
import type { Answer, Reply, Request } from "./wire";

/** How much more must arrive before the page hears of it: the download is about 40 MB, in small chunks. */
const PROGRESS_STEP = 256 * 1024;

export class Handler {
  readonly #post: (reply: Reply) => void;
  readonly #load: Loader;
  /** The engine, loading or loaded. Kept even when it fails: a missing or unrunnable model fails the same way again. */
  #engine: Promise<Engine> | null = null;
  readonly #searching = new Map<number, AbortController>();
  /** The searches, one after another: two on one engine share its network and spoil each other, without a word. */
  #queue: Promise<void> = Promise.resolve();

  constructor(post: (reply: Reply) => void, load: Loader) {
    this.#post = post;
    this.#load = load;
  }

  handle(request: Request): void {
    switch (request.kind) {
      case "warm":
        // A failure is told as a status; a move asked for fails on its own.
        this.#loaded().catch(() => {});
        return;
      case "move": {
        const stop = new AbortController();
        this.#searching.set(request.id, stop);
        this.#queue = this.#queue.then(async () => {
          await this.#search(request, stop.signal);
          this.#searching.delete(request.id);
        });
        return;
      }
      case "cancel":
        this.#searching.get(request.id)?.abort();
        return;
    }
  }

  /** Answers one move. Never throws, so the queue goes on after a search that failed. */
  async #search({ id, position, budget }: Extract<Request, { kind: "move" }>, signal: AbortSignal): Promise<void> {
    try {
      const engine = await this.#loaded();
      const chosen = await engine.chooseMove(position, { ...budget, signal, includeCandidates: true });
      this.#post({ kind: "move", id, answer: answerOf(chosen, position.toMove) });
    } catch (e) {
      this.#post({ kind: "error", id, message: e instanceof Error ? e.message : String(e) });
    }
  }

  #loaded(): Promise<Engine> {
    this.#engine ??= this.#start();
    return this.#engine;
  }

  async #start(): Promise<Engine> {
    this.#post({ kind: "status", status: { phase: "loading", loaded: 0, total: null } });
    let told = 0;
    try {
      const engine = await this.#load((loaded, total) => {
        if (loaded - told < PROGRESS_STEP && loaded !== total) return;
        told = loaded;
        this.#post({ kind: "status", status: { phase: "loading", loaded, total } });
      });
      this.#post({ kind: "status", status: { phase: "ready" } });
      return engine;
    } catch (e) {
      this.#post({ kind: "status", status: { phase: "failed", message: e instanceof Error ? e.message : String(e) } });
      throw e;
    }
  }
}

/**
 * The search's move, with its value for the side that made it: the value of that move among those the
 * search weighed, which are from Black's side, so White's is turned round. Null when the move isn't
 * among them, rather than a guess.
 */
function answerOf(chosen: Chosen, toMove: "B" | "W"): Answer {
  const point: Point | null = chosen.pass || chosen.x === undefined || chosen.y === undefined ? null : { x: chosen.x, y: chosen.y };
  const weighed = chosen.candidates?.find((c) => (point ? c.x === point.x && c.y === point.y : c.x == null));
  const value = weighed && Number.isFinite(weighed.value) ? (toMove === "B" ? weighed.value : -weighed.value) : null;
  return { point, value };
}
