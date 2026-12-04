// A review at a glance, as Watch lists it: its board where its leader is.

import { AnalysisBoard, type AnalysisRules } from "../analysis/analysisBoard.svelte";
import { SgfError } from "../analysis/sgf";
import { nodeAt } from "../analysis/tree.svelte";
import { glanceScene } from "../board/model";
import type { BoardScene } from "../board/scene";
import type { WatchedReview } from "../live/wire";

/** The board where the review's leader is; at the game's end, if its tree can't be read. */
export function reviewGlance(rules: AnalysisRules, review: WatchedReview): BoardScene {
  let board: AnalysisBoard;
  try {
    board = AnalysisBoard.ofReview(rules, review.review, review.game, review.record, review.tree);
  } catch (e) {
    if (!(e instanceof SgfError)) throw e;
    board = AnalysisBoard.ofReview(rules, review.review, review.game, review.record, null);
  }
  const { position, analysis, last } = board.boardAt(nodeAt(board.tree.root, review.at) ?? board.current);
  return glanceScene(position, analysis, last?.move ?? null);
}
