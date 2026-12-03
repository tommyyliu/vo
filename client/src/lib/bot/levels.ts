// How hard the bot plays: Easy, Normal or Hard, each nothing but how much search it may spend a move.
// Cutting the search short leaves the network's own first instincts, so a weaker level is a shallower
// opponent, not an erratic one. A doubling of search is worth about 250 Elo on this engine, and the
// levels are one or two doublings apart.
//
// Hard is the most memory a search should take: about a third of a megabyte a simulation, in the tab.

import type { Budget } from "./wire";

/** The levels, easiest first. */
export const LEVELS = ["easy", "normal", "hard"] as const;

export type Level = (typeof LEVELS)[number];

/** What each level may spend on a move. */
export const BUDGET: Readonly<Record<Level, Budget>> = {
  easy: { thinkMillis: 4_000, maxSimulations: 200 },
  normal: { thinkMillis: 8_000, maxSimulations: 800 },
  hard: { thinkMillis: 15_000, maxSimulations: 2_000 },
};

/** Each level as a page names it. */
export const LEVEL_NAME: Readonly<Record<Level, string>> = { easy: "Easy", normal: "Normal", hard: "Hard" };

/** Whether a word, such as one from an address, names a level. */
export function isLevel(word: string): word is Level {
  return (LEVELS as readonly string[]).includes(word);
}
