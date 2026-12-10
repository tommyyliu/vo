// Who this browser plays as: an account, a guest, or nobody yet. One for the whole site, so every
// page, and every part of one, sees the same. See server/src/auth.rs.
//
// The browser's tabs share one cookie, so when one tab signs in, signs out or becomes a guest, it
// tells the others, and they ask again. A Play page waiting as someone else would otherwise go on
// searching as them.

import { browser } from "$app/env";
import { call } from "./api";
import type { Me, PlayerName } from "./wire";

export const me = $state<{
  /** Who this browser plays as, or null for nobody. */
  player: PlayerName | null;
  /** The email address they've yet to confirm, if they're an account that has one. */
  unconfirmed: string | null;
  /** Whether `player` has been asked of the server yet. */
  known: boolean;
}>({ player: null, unconfirmed: null, known: false });

/** This browser's other tabs. Not while the site is being built, where there are none. */
const otherTabs = browser ? new BroadcastChannel("vo-player") : null;
otherTabs?.addEventListener("message", () => void whoAmI());

/** How long to wait before asking again, when the server didn't answer who this browser plays as. */
const ASK_AGAIN_MS = 3000;

/**
 * Asks the server who this browser plays as. A 401 is nobody. Anything else that isn't an answer,
 * such as the proxy's error while the server restarts, or no answer at all, leaves who it was as it
 * was, and asks again a little later: it's never taken for signing out.
 */
export async function whoAmI(): Promise<void> {
  let found: Me | null;
  try {
    const response = await fetch("/api/me");
    if (response.status === 401) found = null;
    else if (response.ok) found = await response.json();
    else throw new Error(`/api/me answered ${response.status}`);
  } catch {
    setTimeout(() => void whoAmI(), ASK_AGAIN_MS);
    return;
  }
  me.player = found && { name: found.name, guest: found.guest };
  me.unconfirmed = found?.unconfirmed ?? null;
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
  if (changed) me.unconfirmed = null;
  me.player = player;
  me.known = true;
  if (changed) playerChanged();
  return player;
}

/** Signs out, so this browser is nobody again. */
export async function logOut(): Promise<void> {
  await call("POST", "/logout");
  me.player = null;
  me.unconfirmed = null;
  playerChanged();
}
