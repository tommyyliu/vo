// Keeping a tree as a review of this player's own, with no game: an SGF file's, moves tried on an
// empty board, or a game played on one device or against the bot. It starts private, so only they
// can open it until they make it public (server/src/reviews.rs).

import { call } from "../live/api";
import { ensurePlayer } from "../live/me.svelte";
import type { PlayerName, SavedReview, TreeToReview } from "../live/wire";

/**
 * Keeps what `made` makes as a review, for this browser's player, made a guest if it's nobody yet,
 * whom `made` is given, to name if it likes. Answers the review's key: it's at /review/<key>.
 */
export async function saveAsReview(made: (me: PlayerName) => TreeToReview): Promise<string> {
  const me = await ensurePlayer();
  const { review } = await call<SavedReview>("POST", "/reviews", made(me));
  return review;
}
