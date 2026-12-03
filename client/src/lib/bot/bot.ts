// The bot, as a page holds it: asked for a move on a position, it answers from its own worker
// (./bot.worker.ts), so a search of several seconds never holds up the page. Making one starts loading
// it, so a page makes it when a bot game opens, in the browser, and closes it when the game does.

import type { Position } from "../board/rules";
import type { Answer, Budget, FromBot, Status, ToBot } from "./wire";

/** What the bot needs of a worker: given in tests, where there's none. */
export type WorkerLike = Pick<Worker, "postMessage" | "addEventListener" | "terminate">;

interface Waiting {
  resolve(answer: Answer): void;
  reject(reason: unknown): void;
}

export class Bot {
  readonly #worker: WorkerLike;
  readonly #told: (status: Status) => void;
  /** The moves asked for and not yet answered, by request. */
  readonly #waiting = new Map<number, Waiting>();
  #requests = 0;
  /** Why the bot can't answer any more, once its worker has failed or it's been closed. */
  #gone: Error | null = null;

  /** @param told how loading goes, from the start: the bot's files are about 19 MB to download, compressed, the first time. */
  constructor(
    told: (status: Status) => void,
    worker: () => WorkerLike = () => new Worker(new URL("./bot.worker.ts", import.meta.url), { type: "module" })
  ) {
    this.#told = told;
    this.#worker = worker();
    this.#worker.addEventListener("message", (event) => this.#receive((event as MessageEvent<FromBot>).data));
    // A worker that couldn't start, or a reply that couldn't be read, would otherwise leave every move
    // waiting forever, a bot that just never plays.
    this.#worker.addEventListener("error", (event) => this.#fail((event as ErrorEvent).message || "the bot couldn't start"));
    this.#worker.addEventListener("messageerror", () => this.#fail("the bot's answer couldn't be read"));
    this.#send({ kind: "warm" });
  }

  /** The bot's move on `position`, searched within `budget`. Rejects when `signal` aborts, or the search fails. */
  move(position: Position, budget: Budget, signal?: AbortSignal): Promise<Answer> {
    if (signal?.aborted) return Promise.reject(signal.reason);
    // A worker that's gone would never answer.
    if (this.#gone) return Promise.reject(this.#gone);
    const id = ++this.#requests;
    return new Promise<Answer>((resolve, reject) => {
      const abort = () => {
        this.#waiting.delete(id);
        this.#send({ kind: "cancel", id });
        reject(signal?.reason);
      };
      const done = () => signal?.removeEventListener("abort", abort);
      this.#waiting.set(id, {
        resolve: (answer) => (done(), resolve(answer)),
        reject: (reason) => (done(), reject(reason)),
      });
      signal?.addEventListener("abort", abort, { once: true });
      this.#send({ kind: "move", id, position: plain(position), budget });
    });
  }

  /** Stops the bot for good, with any move it was asked for. */
  close(): void {
    this.#worker.terminate();
    this.#end(new Error("the bot was closed"));
  }

  #send(request: ToBot): void {
    this.#worker.postMessage(request);
  }

  #receive(reply: FromBot): void {
    if (reply.kind === "status") {
      this.#tell(reply.status);
      return;
    }
    const waiting = this.#waiting.get(reply.id);
    // A move no longer waited for, cancelled meanwhile, is dropped.
    if (!waiting) return;
    this.#waiting.delete(reply.id);
    if (reply.kind === "move") waiting.resolve(reply.answer);
    else waiting.reject(new Error(reply.message));
  }

  #fail(message: string): void {
    this.#tell({ phase: "failed", message });
    this.#end(new Error(message));
  }

  /** Tells the page how loading goes; why it failed goes to the console, the page saying only that it did. */
  #tell(status: Status): void {
    if (status.phase === "failed") console.error(`The bot couldn't load: ${status.message}.`);
    this.#told(status);
  }

  /** Fails every move waiting, and every one asked for from now on, for `reason`. */
  #end(reason: Error): void {
    this.#gone ??= reason;
    for (const waiting of this.#waiting.values()) waiting.reject(reason);
    this.#waiting.clear();
  }
}

/**
 * The position as plain data, copied: it's cloned into the worker, and a position held in page state
 * could be a proxy, which can't be, or carry more than the engine reads.
 */
function plain(position: Position): Position {
  const { radius, komi, toMove, passes } = position;
  return { radius, komi, toMove, passes, stones: position.stones.map(({ x, y, c }) => ({ x, y, c })) };
}
