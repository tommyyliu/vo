// Challenges, over REST: make one, look one up, accept or cancel it. See server/src/challenges.rs.

import { call } from "./api";
import { ensurePlayer } from "./me.svelte";
import type { PlayerName } from "./wire";

/** The side the challenger takes. */
export type ColorChoice = "random" | "B" | "W";

export interface Challenge {
  readonly id: string;
  readonly challenger: PlayerName;
  readonly size: number;
  readonly color: ColorChoice;
  readonly status: "open" | "accepted" | "cancelled";
  /** The game it became, once accepted. */
  readonly game: number | null;
  /** Whether this browser's player made it. */
  readonly yours: boolean;
}

/** Makes a challenge, as a guest if nobody's signed in, and gives back its id for the link. */
export async function makeChallenge(size: number, color: ColorChoice): Promise<{ readonly id: string }> {
  await ensurePlayer();
  return call("POST", "/challenges", { size, color });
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
