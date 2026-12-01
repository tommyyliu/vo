// What a press on the board plays: shared by every page with a board to play on. How a game reads
// in words is in ../words.ts.

import type { Aimer } from "./aimer";
import type { Aim, BoardModel } from "./model";
import { countedAsPass, type Point } from "./rules";

/** The move a press at `at` would play, or why it plays nothing, in words for the player. */
export function pressed(aimer: Aimer, model: BoardModel, at: Point): { aim: Aim } | { refusal: string } {
  const aim = aimer.at(model, at);
  if (!aim) return { refusal: "No stone fits there." };
  // The rules would count it as a pass, and a pass is made on purpose, with Pass.
  if (countedAsPass(aim.step)) return { refusal: "That stone would be taken straight back. To pass, press Pass." };
  return { aim };
}
