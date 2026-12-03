// How hard the bot plays: Easy, Normal or Hard, each nothing but how much search it may spend a move.
// Cutting the search short leaves the network's own first instincts, so a weaker level is a shallower
// opponent, not an erratic one. A doubling of search is worth about 250 Elo on this engine, and the
// levels are one or two doublings apart.
//
// Hard is the most memory a search should take: about a third of a megabyte a simulation, in the tab.
// Easy stops at 200 simulations, not fewer: with fewer, vgo's newer networks may pass as White's
// second move on size 9, which loses, and only a search of a hundred or more sees it.

import type { Budget } from "./wire";

export type Level = "easy" | "normal" | "hard";

export const LEVELS: Readonly<Record<Level, Budget>> = {
  easy: { thinkMillis: 4_000, maxSimulations: 200 },
  normal: { thinkMillis: 8_000, maxSimulations: 800 },
  hard: { thinkMillis: 15_000, maxSimulations: 2_000 },
};

/** Whether a word, such as one from an address, names a level. */
export function isLevel(word: string): word is Level {
  return Object.hasOwn(LEVELS, word);
}
