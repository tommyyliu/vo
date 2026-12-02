// Who this browser plays as: an account, a guest, or nobody yet. One for the whole site, so every
// page, and every part of one, sees the same. See server/src/auth.rs.
//
// The browser's tabs share one cookie, so when one tab signs in, signs out or becomes a guest, it
// tells the others, and they ask again. A Play page waiting as someone else would otherwise go on
// searching as them.

import { browser } from "$app/env";
import { call } from "./api";
import type { PlayerName } from "./wire";

export const me = $state<{
  /** Who this browser plays as, or null for nobody. */
  player: PlayerName | null;
  /** Whether `player` has been asked of the server yet. */
  known: boolean;
}>({ player: null, known: false });

/** This browser's other tabs. Not while the site is being built, where there are none. */
const otherTabs = browser ? new BroadcastChannel("vo-player") : null;
otherTabs?.addEventListener("message", () => void whoAmI());

/** Asks the server who this browser plays as. */
export async function whoAmI(): Promise<void> {
  const response = await fetch("/api/me");
  me.player = response.ok ? await response.json() : null;
  me.known = true;
}

/** Tells this browser's other tabs that who it plays as has changed. */
export function playerChanged(): void {
  otherTabs?.postMessage("changed");
}

/** After signing in or up: asks who this tab now plays as, and tells the others to ask too. */
export async function signedIn(): Promise<void> {
  await whoAmI();
  playerChanged();
}

/**
 * Makes this browser a guest if it's nobody yet. Called before anything that needs a player, such as
 * making or accepting a challenge. The server keeps whoever the browser already plays as, so this is
 * safe to call without asking `whoAmI` first.
 */
export async function ensurePlayer({ refresh = false, signal }: {
  refresh?: boolean;
  signal?: AbortSignal;
} = {}): Promise<PlayerName> {
  if (me.player && !refresh) return me.player;

  const player = await call<PlayerName>("POST", "/guest", undefined, signal);
  const changed = me.player?.name !== player.name;
  me.player = player;
  me.known = true;
  if (changed) playerChanged();
  return player;
}

/** Signs out, so this browser is nobody again. */
export async function logOut(): Promise<void> {
  await call("POST", "/logout");
  me.player = null;
  playerChanged();
}
