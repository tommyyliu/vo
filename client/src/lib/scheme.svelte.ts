// Light or dark: the system's setting, unless this browser's viewer chose one. The page's colours
// follow `color-scheme` on the root element (app.css writes each with light-dark()), and boards
// follow `scheme.dark` (lib/board/siteLook.svelte.ts). The choice is kept in this browser, and
// app.html applies it before the page is first drawn, so a dark page never flashes light.

import { browser } from "$app/env";

export type SchemeChoice = "system" | "light" | "dark";

/** The choices in the order a press steps through them. */
export const SCHEME_CHOICES: readonly SchemeChoice[] = ["system", "light", "dark"];

/** Where the choice is kept. app.html reads the same key. */
const KEY = "vo.scheme";
const SYSTEM_DARK = "(prefers-color-scheme: dark)";

class Scheme {
  choice = $state<SchemeChoice>(browser ? kept() : "system");
  /** Whether the system's setting is dark, as it changes. */
  systemDark = $state(browser && matchMedia(SYSTEM_DARK).matches);

  /** Whether the site is dark, by the choice or else by the system. */
  get dark(): boolean {
    return this.choice === "system" ? this.systemDark : this.choice === "dark";
  }

  /** Makes `choice` the site's, here and on the next visit. */
  choose(choice: SchemeChoice): void {
    this.choice = choice;
    if (choice === "system") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, choice);
    document.documentElement.style.colorScheme = choice === "system" ? "" : choice;
  }

  /** Keeps `systemDark` up to date with the system. Returns a function that stops it. */
  follow(): () => void {
    const query = matchMedia(SYSTEM_DARK);
    const update = () => (this.systemDark = query.matches);
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }
}

/** The choice this browser keeps, or the system's when there's none. */
function kept(): SchemeChoice {
  const stored = localStorage.getItem(KEY);
  return stored === "light" || stored === "dark" ? stored : "system";
}

export const scheme = new Scheme();
