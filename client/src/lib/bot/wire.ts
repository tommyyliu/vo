// What a page and the bot's worker (./bot.worker.ts) say to each other. The page sends a position,
// in the rules' own terms, which are the engine's too: the unit square, B and W, komi as a share of
// the board, and the passes before it. The worker answers with the move the search chose.

import type { Point, Position } from "../board/rules";

/**
 * What one search may spend on a move: it stops at whichever runs out first. Which that is depends on
 * the machine: a fast GPU reaches the simulations long before the time, and a slow CPU never does.
 * So a level (./levels.ts) moves both together, or it would be the same opponent on one of them.
 */
export interface Budget {
  readonly thinkMillis: number;
  readonly maxSimulations: number;
}

/** The bot's move, and how the search rates it for the bot. */
export interface Answer {
  /** Where it plays, or null for a pass. */
  readonly point: Point | null;
  /** From −1, lost, to 1, won, or null when the search gave none: what a bot game reads to know when to give up. */
  readonly value: number | null;
}

/** How far the bot has got with loading, which it does once: its files are about 40 MB. */
export type Status =
  | { readonly phase: "loading"; readonly loaded: number; readonly total: number | null }
  | { readonly phase: "ready" }
  | { readonly phase: "failed"; readonly message: string };

/** What a page asks of the bot. */
export type ToBot =
  /** Start loading now, before a move is asked for. */
  | { readonly kind: "warm" }
  | { readonly kind: "move"; readonly id: number; readonly position: Position; readonly budget: Budget }
  /** Stop the search for that move: the page no longer wants it. */
  | { readonly kind: "cancel"; readonly id: number };

/** What the bot tells a page. */
export type FromBot =
  | { readonly kind: "status"; readonly status: Status }
  | { readonly kind: "move"; readonly id: number; readonly answer: Answer }
  /** The search couldn't answer: never a pass, which would read as the bot's own choice. */
  | { readonly kind: "error"; readonly id: number; readonly message: string };
