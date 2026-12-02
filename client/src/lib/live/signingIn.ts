// Coming back after signing in: the header's Log in and Sign up links carry the page they were
// followed from, as `?next=`, and both pages go there once they're done, or to the front page.
// Only a page on this site is gone back to, so a link can't send someone elsewhere after they
// sign in.

/** The pages that sign someone in. */
export type SigningIn = "/login" | "/signup";

const SIGNING_IN: readonly string[] = ["/login", "/signup"] satisfies SigningIn[];

/** What's read of a page's address: a URL, or SvelteKit's read-only `page.url`. */
type Address = Pick<URL, "origin" | "pathname" | "search" | "hash"> & {
  readonly searchParams: Pick<URLSearchParams, "get">;
};

/** The address of `to`, for coming back to the page at `here` afterwards. */
export function signInLink(to: SigningIn, here: Address): string {
  // From one sign-in page to the other, the page to come back to stays the same.
  const back = SIGNING_IN.includes(here.pathname) ? afterSigningIn(here) : here.pathname + here.search + here.hash;
  return back === "/" ? to : `${to}?next=${encodeURIComponent(back)}`;
}

/** Where a sign-in page at `here` goes once it's done: its `next`, if that's a page on this site. */
export function afterSigningIn(here: Address): string {
  const next = here.searchParams.get("next");
  if (!next) return "/";
  // Read against this site, an address elsewhere ("//evil.example", "https://…") keeps its own origin.
  const to = new URL(next, here.origin);
  if (to.origin !== here.origin || SIGNING_IN.includes(to.pathname)) return "/";
  return to.pathname + to.search + to.hash;
}
