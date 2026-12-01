// Where a page gets the rules, and the two settings a board's size decides.
//
// The rules are rules/wasm, built by its build.sh into `./wasm` and reached only through the rules
// door (`rules.ts`). Vite emits the wasm as one content-hashed file; it is fetched once per page load
// and instantiated from its bytes.

import { loadRules as instantiate, type Rules } from "./rules";
import wasmUrl from "./wasm/rules_wasm_bg.wasm?url";

let loading: Promise<Rules> | null = null;

/** The rules, fetched on first use. A failed fetch is forgotten, so the next call tries again. */
export function loadRules(): Promise<Rules> {
  if (loading === null) {
    loading = fetch(wasmUrl)
      .then((response) => {
        if (!response.ok) throw new Error(`couldn't load the rules (${response.status})`);
        return response.arrayBuffer();
      })
      .then((bytes) => instantiate(bytes));
    loading.catch(() => {
      loading = null;
    });
  }
  return loading;
}

/** The stone radius on a board `size` stones across. The rules measure in a unit square. */
export function radiusForSize(size: number): number {
  return 1 / (2 * size);
}

/**
 * White's compensation, as a share of the board: 28 r², the coefficient vgo's training uses, rounded
 * to a whole percentage as the design's defaults are (9% on size 9, 4% on 13, 2% on 19). For games
 * played here; an online game's komi is the server's, `komi` in server/src/games.rs, the same rule.
 */
export function komiForSize(size: number): number {
  const r = radiusForSize(size);
  return Math.round(2800 * r * r) / 100;
}
