// Challenges, over REST: make one, look one up, accept or cancel it. See server/src/challenges.rs.

import { call } from "./api";
import { ensurePlayer } from "./me.svelte";
import type { Estimate, PlayerName } from "./wire";

export interface Challenge {
  readonly id: string;
  readonly challenger: PlayerName;
  /** The challenger's rating at the link's size: only an account has one, at the ladder's sizes. */
  readonly rating: Estimate | null;
  readonly size: number;
  /** Open while its maker waits for their friend, and can be accepted; away once they've left. */
  readonly status: "open" | "away" | "accepted" | "cancelled";
  /** The game it became, once accepted. */
  readonly game: number | null;
  /** Whether this browser's player made it. */
  readonly yours: boolean;
}

/** Makes a challenge, as a guest if nobody's signed in, and gives back its id for the link. */
export async function makeChallenge(size: number): Promise<{ readonly id: string }> {
  await ensurePlayer();
  return call("POST", "/challenges", { size });
}

export function getChallenge(id: string): Promise<Challenge> {
  return call("GET", `/challenges/${encodeURIComponent(id)}`);
}

/** Accepts a challenge, as a guest if nobody's signed in, and gives back the game it started. */
export async function acceptChallenge(id: string): Promise<{ readonly game: number }> {
  await ensurePlayer();
  return call("POST", `/challenges/${encodeURIComponent(id)}/accept`);
}

export function cancelChallenge(id: string): Promise<void> {
  return call("POST", `/challenges/${encodeURIComponent(id)}/cancel`);
}
