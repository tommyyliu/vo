// The loader's files (./load.ts): what it reads must be in the release it loads.

import { describe, expect, it } from "vitest";
import { SERVED } from "./load";
import release from "./release.json";

describe("the bot's files", () => {
  it("are all named in release.json, and served from the release's own folder", () => {
    expect(Object.keys(SERVED).sort()).toEqual(["bundle", "model", "onnxruntime", "onnxruntime-wasm"]);
    for (const { address, size } of Object.values(SERVED)) {
      expect(address).toMatch(new RegExp(`^/bot/${release.tag}/[^/]+$`));
      expect(size).toBeGreaterThan(0);
    }
  });
});
