// Where a page gets the rules.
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
