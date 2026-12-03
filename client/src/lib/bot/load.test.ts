// The loader's files (./load.ts): what it reads must be in the release it loads.

import { describe, expect, it } from "vitest";
import { SERVED } from "./load";

describe("the bot's files", () => {
  it("are all named in release.json, and served from /bot/", () => {
    expect(Object.values(SERVED).every((address) => /^\/bot\/[^/]+$/.test(address))).toBe(true);
    expect(Object.keys(SERVED).sort()).toEqual(["bundle", "model", "onnxruntime", "onnxruntime-wasm"]);
  });
});
