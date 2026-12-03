// The look a page draws its boards in: the default for the site's light or dark (#lib/scheme.svelte.ts),
// as it changes.

import { scheme } from "../scheme.svelte";
import { defaultLook, type Look } from "./looks";

/** The look for the site's light or dark, read through `current` as it changes. */
export function siteLook(): { readonly current: Look } {
  return {
    get current() {
      return defaultLook(scheme.dark);
    },
  };
}
