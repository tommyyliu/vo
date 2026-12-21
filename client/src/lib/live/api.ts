// Calls to this site's API: server/src/auth.rs, server/src/confirming.rs,
// server/src/resetting.rs, server/src/challenges.rs and server/src/games.rs. When it says no, it says
// why as a kind (server/src/errors.rs), and this puts the kind into words, as the pages do for the
// refusals that come over sockets.

import type { ApiError } from "./wire";

/** Each of the API's refusals, in words. */
export const API_ERRORS: Record<ApiError, string> = {
  badName: "A username is 2 to 20 letters, digits, - or _.",
  badEmail: "That doesn't look like an email address.",
  badPassword: "A password is 8 to 128 characters.",
  nameTaken: "That username is taken.",
  emailTaken: "That email already has an account.",
  wrongLogin: "The email or the password is wrong.",
  notSignedIn: "You're not signed in.",
  badSize: "A board is 9, 13 or 19 stones across.",
  noSuchChallenge: "There's no such challenge.",
  ownChallenge: "This is your own challenge.",
  acceptedByOther: "Someone else accepted this challenge.",
  cancelled: "This challenge was cancelled.",
  notWaiting: "They aren't waiting right now. The link works again once they reopen it.",
  notCancellable: "This challenge can't be cancelled now.",
  noSuchGame: "There's no such game.",
  noSuchPlayer: "There's no player by that name.",
  gameNotOver: "This game is still being played. It can be reviewed once it's over.",
  badLink: "This link has been used or has expired.",
  nothingToConfirm: "Your email address is confirmed already.",
  tooSoon: "An email went a moment ago. Wait a minute before asking for another.",
  tooOften: "That's too many tries for now. Wait a while, then try again.",
  otherSite: "That can only be done from Vo's own pages.",
  badTitle: "A review's title is 1 to 80 characters.",
  badTree: "This is too large to keep as a review.",
  internal: "Something went wrong on the server. Try again.",
};

/** The API said no: `kind` is why, and the message says it in words. */
export class ApiRefusal extends Error {
  constructor(readonly kind: ApiError) {
    super(API_ERRORS[kind]);
  }
}

/** Calls the API, and throws an `ApiRefusal` when it says no. */
export async function call<T>(method: string, path: string, body?: object, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`/api${path}`, {
    method,
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    signal,
  });
  if (!response.ok) throw new ApiRefusal(await refusalIn(response));
  return response.status === 204 ? (undefined as T) : response.json();
}

/** The kind a refusal names, or `internal` for one that names none, as from a proxy in between. */
async function refusalIn(response: Response): Promise<ApiError> {
  const body: unknown = await response.json().catch(() => null);
  const kind = (body as { error?: unknown } | null)?.error;
  return typeof kind === "string" && kind in API_ERRORS ? (kind as ApiError) : "internal";
}
