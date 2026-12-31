// Local board experiments, off unless chosen in the header's You menu.

import { browser } from "$app/env";

/** Where the choice is kept. */
const ZOOMABLE = "vo.zoomable";
const TETHER = "vo.tether";

class BoardSettings {
  tether = $state(browser && localStorage.getItem(TETHER) === "1");

  setTether(on: boolean): void {
    this.tether = on;
    if (on) localStorage.setItem(TETHER, "1");
    else localStorage.removeItem(TETHER);
  }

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
