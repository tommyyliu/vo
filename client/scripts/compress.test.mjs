// Compressed copies of files (./compress.mjs), written in a folder of the test's own.

import { randomBytes } from "node:crypto";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { brotliDecompressSync, gunzipSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { compressFolder, writeCompressed } from "./compress.mjs";

/** Text that compresses well, and bytes that don't compress at all. */
const TEXT = Buffer.from("the same words again and again, ".repeat(200));
const NOISE = randomBytes(4096);

let folder;
beforeEach(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "compress-"));
});
afterEach(async () => {
  await rm(folder, { recursive: true, force: true });
});

const at = (name) => path.join(folder, name);
/** Everything in the test's folder, at any depth, by its path in it. */
const everything = async () => (await readdir(folder, { recursive: true, withFileTypes: true })).filter((e) => e.isFile()).map((e) => path.relative(folder, path.join(e.parentPath, e.name))).sort();

describe("writeCompressed", () => {
  it("writes a Brotli and a gzip copy beside a file that compresses, each the file again once undone", async () => {
    expect(await writeCompressed(at("page.html"), TEXT)).toEqual([".br", ".gz"]);
    expect(brotliDecompressSync(await readFile(at("page.html.br")))).toEqual(TEXT);
    expect(gunzipSync(await readFile(at("page.html.gz")))).toEqual(TEXT);
  });

  it("writes no copy of a file that doesn't compress, and takes away any it had", async () => {
    await writeFile(at("photo.jpg.br"), "a copy from before");
    expect(await writeCompressed(at("photo.jpg"), NOISE)).toEqual([]);
    expect(await everything()).toEqual([]);
  });

  it("puts new copies in place of old ones, leaving nothing half-written beside them", async () => {
    await writeFile(at("page.html.br"), "a copy of what the file was");
    await writeCompressed(at("page.html"), TEXT);
    expect(brotliDecompressSync(await readFile(at("page.html.br")))).toEqual(TEXT);
    expect(await everything()).toEqual(["page.html.br", "page.html.gz"]);
  });
});

describe("compressFolder", () => {
  it("compresses every file at any depth, but under the folders skipped, and never a copy", async () => {
    await mkdir(at("_app/immutable"), { recursive: true });
    await mkdir(at("bot/bot-v1"), { recursive: true });
    await writeFile(at("index.html"), TEXT);
    await writeFile(at("_app/immutable/app.js"), TEXT);
    await writeFile(at("bot/bot-v1/model.onnx"), TEXT);
    // A copy already there isn't a file to compress again.
    await writeFile(at("old.js.br"), TEXT);
    expect(await compressFolder(folder, { skip: ["bot"] })).toBe(2);
    expect(await everything()).toEqual([
      "_app/immutable/app.js",
      "_app/immutable/app.js.br",
      "_app/immutable/app.js.gz",
      "bot/bot-v1/model.onnx",
      "index.html",
      "index.html.br",
      "index.html.gz",
      "old.js.br",
    ]);
  });
});
