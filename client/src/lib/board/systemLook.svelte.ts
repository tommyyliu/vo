// The look a page draws its boards in: the default for the system's light or dark setting, kept up
// to date for as long as the component that asked for it is on the page.

import { defaultLook, followSystemLook, type Look } from "./looks";

/** The look for the system's setting, as it changes. Call it as a component starts, since it follows the setting with an effect. */
export function systemLook(): { readonly current: Look } {
  let look = $state.raw(defaultLook(false));
  $effect(() => followSystemLook((followed) => (look = followed)));
  return {
    get current() {
      return look;
    },
  };
}
