// A review at a glance, as Watch lists it: its board where its leader is, with the stones agreed
// dead crossed when that's the game's end. Only the moves that lead there are played, not the whole
// tree: Watch draws every review going on, and nobody chose to open any of them.

import { indicesOf, stepWith, type AnalysisRules } from "../analysis/analysisBoard.svelte";
import { gameLine, readRecord, SgfError, type SgfRecord } from "../analysis/sgf";
import type { Spot } from "../analysis/tree.svelte";
import { glanceOf } from "../board/marking";
import { emptyPosition, type Position } from "../board/rules";
import type { BoardScene } from "../board/scene";
import type { WatchedReview } from "../live/wire";

/**
 * The board where the review's leader is: among the game's own moves, if its tree can't be read, or
 * empty for a review with no game.
 */
export function reviewGlance(rules: AnalysisRules, review: WatchedReview): BoardScene {
  const read = readTree(rules, review);
  if (!read) return glanceOf(rules, emptyPosition(1 / 18, 0), null, []);
  const { position, last } = follow(rules, read, review.at);
  return glanceOf(rules, position, last?.move ?? null, deadAt(review, read, position));
}

/** The review's tree: its game's own moves when it has none, or it can't be read. Null when it has no game either. */
function readTree(rules: AnalysisRules, { record, tree }: WatchedReview): SgfRecord | null {
  const game = record && gameLine(record);
  if (tree === null) return game;
  try {
    const read = readRecord(tree);
    return rules.analyze(read.position).playable ? read : game;
  } catch (e) {
    if (!(e instanceof SgfError)) throw e;
    return game;
  }
}

/** The board `path` leads to from the start of `tree`, or as far along it as there are nodes the rules will play. */
function follow(rules: AnalysisRules, tree: SgfRecord, path: WatchedReview["at"]): Spot {
  const step = stepWith(rules);
  let spot: Spot = { position: tree.position, last: null };
  let { children } = tree;
  for (const child of path) {
    const node = children[child];
    const next = node && step(spot, node.action);
    if (!next) break;
    spot = next;
    children = node.children;
  }
  return spot;
}

/** The stones agreed dead on the board where the leader is, `position`: none but at the end of the game. */
function deadAt({ record, at }: WatchedReview, tree: SgfRecord, position: Position): readonly number[] {
  const onMainLine = at.every((child) => child === 0);
  if (!onMainLine) return [];
  if (record) return at.length === record.moves.length ? record.dead : [];
  return at.length === tree.dead?.along ? (indicesOf(tree.dead.stones, position) ?? []) : [];
}
