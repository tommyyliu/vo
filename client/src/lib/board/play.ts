// What a press on the board plays, and how a game reads in words: shared by every page with a game on it.

import type { Aimer } from "./aimer";
import type { Aim, BoardModel } from "./model";
import { countedAsPass, type Color, type Point } from "./rules";

export const SIDE_NAME: Readonly<Record<Color, string>> = { B: "Black", W: "White" };

/** The move a press at `at` would play, or why it plays nothing, in words for the player. */
export function pressed(aimer: Aimer, model: BoardModel, at: Point): { aim: Aim } | { refusal: string } {
  const aim = aimer.at(model, at);
  if (!aim) return { refusal: "No stone fits there." };
  // The rules would count it as a pass, and a pass is made on purpose, with Pass.
  if (countedAsPass(aim.step)) return { refusal: "That stone would be taken straight back. To pass, press Pass." };
  return { aim };
}

/** A share of the board as a percentage, to at most one decimal place. */
export function percent(share: number): string {
  return `${+(100 * share).toFixed(1)}%`;
}
