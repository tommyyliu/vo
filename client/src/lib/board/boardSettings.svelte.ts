// How this browser's viewer likes boards to behave, kept in this browser: for now only the
// experimental zoomable board (BoardView.svelte), switched on in the header's You menu.

import { browser } from "$app/env";

/** Where the choice is kept. */
const ZOOMABLE = "vo.zoomable";

class BoardSettings {
  /** Whether a board can be zoomed in and moved about: an experiment, off unless chosen. */
  zoomable = $state(browser && localStorage.getItem(ZOOMABLE) === "1");

  /** Makes boards zoomable, or not, here and on the next visit. */
  setZoomable(on: boolean): void {
    this.zoomable = on;
    if (on) localStorage.setItem(ZOOMABLE, "1");
    else localStorage.removeItem(ZOOMABLE);
  }
}

export const boardSettings = new BoardSettings();
