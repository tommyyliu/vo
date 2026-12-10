// A review at a glance, as Watch lists it: its board where its leader is, with the stones agreed
// dead crossed when that's the game's end.

import { AnalysisBoard, type AnalysisRules } from "../analysis/analysisBoard.svelte";
import { SgfError } from "../analysis/sgf";
import { nodeAt } from "../analysis/tree.svelte";
import { glanceOf } from "../board/marking";
import { emptyPosition } from "../board/rules";
import type { BoardScene } from "../board/scene";
import type { WatchedReview } from "../live/wire";

/** The board where the review's leader is; at the game's end, if its tree can't be read, or empty for a review with no game. */
export function reviewGlance(rules: AnalysisRules, review: WatchedReview): BoardScene {
  let board: AnalysisBoard;
  try {
    board = AnalysisBoard.ofReview(rules, review.review, review.game, review.record, review.tree);
  } catch (e) {
    if (!(e instanceof SgfError)) throw e;
    // A review with no game has nothing else to show: an empty board stands in for its own.
    if (!review.record) return glanceOf(rules, emptyPosition(1 / 18, 0), null, []);
    board = AnalysisBoard.ofReview(rules, review.review, review.game, review.record, null);
  }
  const node = nodeAt(board.tree.root, review.at) ?? board.current;
  const { position, last } = node.state;
  return glanceOf(rules, position, last?.move ?? null, board.deadAt(node));
}
