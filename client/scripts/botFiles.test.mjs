// The bot's files kept in step with their release (./botFiles.mjs), in a folder of the test's own,
// with a stand-in for the network: each test says what each address answers.

import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { brotliDecompressSync, gunzipSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { syncBotFiles } from "./botFiles.mjs";

const FROM = "https://example.test/vgo/releases/download/bot-v1";
const sha256 = (text) => createHash("sha256").update(text).digest("hex");
/** The files: a bundle too short to compress, and a model that compresses well. */
const CONTENTS = { "bundle.js": "the bundle", "model.onnx": "the model ".repeat(100) };
/** A release of the two, each pinned to its contents' size and hash. */
const RELEASE = {
  repository: "https://example.test/vgo",
  tag: "bot-v1",
  files: Object.entries(CONTENTS).map(([name, text]) => ({ name, size: text.length, sha256: sha256(text) })),
};

/** The folder synced, and the release's own folder in it. */
let folder, here;
beforeEach(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "bot-files-"));
  here = path.join(folder, RELEASE.tag);
});
afterEach(async () => {
  await rm(folder, { recursive: true, force: true });
});

/**
 * A network where each address answers as `answers` says, in turn: a string is a file sent whole, a
 * number an HTTP status, an Error a connection that drops. An address with no answers left sends the
 * release's own file. Every address asked for is kept, in order.
 */
function network(answers = {}) {
  const asked = [];
  const fetch = async (url) => {
    asked.push(url);
    const answer = answers[url]?.shift() ?? CONTENTS[path.basename(url)];
    if (answer instanceof Error) throw answer;
    if (typeof answer === "number") return new Response(null, { status: answer });
    return new Response(answer);
  };
  const waits = [];
  const said = [];
  return { asked, waits, said, options: { fetch, wait: async (ms) => waits.push(ms), say: (line) => said.push(line) } };
}

const read = (name) => readFile(path.join(here, name), "utf8");

describe("syncBotFiles", () => {
  it("fetches what's missing, and keeps it next time without asking again", async () => {
    const first = network();
    await syncBotFiles(RELEASE, folder, first.options);
    expect(first.asked).toEqual([`${FROM}/bundle.js`, `${FROM}/model.onnx`]);
    expect(await read("model.onnx")).toBe(CONTENTS["model.onnx"]);

    const again = network();
    await syncBotFiles(RELEASE, folder, again.options);
    expect(again.asked).toEqual([]);
  });

  it("fetches a file again when what's there isn't what the release pins", async () => {
    await syncBotFiles(RELEASE, folder, network().options);
    await writeFile(path.join(here, "model.onnx"), "damaged");
    const again = network();
    await syncBotFiles(RELEASE, folder, again.options);
    expect(again.asked).toEqual([`${FROM}/model.onnx`]);
    expect(await read("model.onnx")).toBe(CONTENTS["model.onnx"]);
  });

  it("writes compressed copies of a file that compresses, and none of one that doesn't", async () => {
    await syncBotFiles(RELEASE, folder, network().options);
    expect((await readdir(here)).sort()).toEqual(["bundle.js", "model.onnx", "model.onnx.br", "model.onnx.gz"]);
    const copy = (ending) => readFile(path.join(here, `model.onnx${ending}`));
    expect(brotliDecompressSync(await copy(".br")).toString()).toBe(CONTENTS["model.onnx"]);
    expect(gunzipSync(await copy(".gz")).toString()).toBe(CONTENTS["model.onnx"]);
  });

  it("writes the copies again for a file kept without them, without fetching it", async () => {
    await syncBotFiles(RELEASE, folder, network().options);
    await rm(path.join(here, "model.onnx.br"));
    const again = network();
    await syncBotFiles(RELEASE, folder, again.options);
    expect(again.asked).toEqual([]);
    expect(again.said).toContain("bot: kept, with its copies written again, model.onnx");
    expect(brotliDecompressSync(await readFile(path.join(here, "model.onnx.br"))).toString()).toBe(CONTENTS["model.onnx"]);
  });

  it("refuses a file whose size or hash isn't the pinned one, and leaves nothing of it behind", async () => {
    const wrong = "the modem ".repeat(100);
    for (const [sent, why] of [[CONTENTS["model.onnx"] + "!", "bytes, not the pinned"], [wrong, "sha256"]]) {
      const net = network({ [`${FROM}/model.onnx`]: [sent] });
      await expect(syncBotFiles(RELEASE, folder, net.options)).rejects.toThrow("model.onnx");
      expect(net.said.some((line) => line.includes(why))).toBe(true);
      expect(await readdir(here)).toEqual(["bundle.js"]);
    }
  });

  it("removes whatever the release doesn't pin: an older release, an older model, a download cut short", async () => {
    await mkdir(path.join(folder, "bot-v0"), { recursive: true });
    await writeFile(path.join(folder, "bot-v0", "model.onnx"), "an older release's model");
    await mkdir(here, { recursive: true });
    await writeFile(path.join(here, "model-old.onnx"), "an older model");
    await writeFile(path.join(here, "model.onnx.part"), "half a mod");
    await syncBotFiles(RELEASE, folder, network().options);
    expect(await readdir(folder)).toEqual([RELEASE.tag]);
    expect((await readdir(here)).sort()).toEqual(["bundle.js", "model.onnx", "model.onnx.br", "model.onnx.gz"]);
  });

  it("asks again, a little later each time, when the trouble might pass", async () => {
    const net = network({ [`${FROM}/model.onnx`]: [new Error("socket hang up"), 503] });
    await syncBotFiles(RELEASE, folder, net.options);
    expect(net.asked.filter((url) => url.endsWith("model.onnx"))).toHaveLength(3);
    expect(net.waits).toEqual([1000, 2000]);
    expect(await read("model.onnx")).toBe(CONTENTS["model.onnx"]);
  });

  it("gives up after three tries", async () => {
    const net = network({ [`${FROM}/model.onnx`]: [503, 503, 503] });
    await expect(syncBotFiles(RELEASE, folder, net.options)).rejects.toThrow("model.onnx");
    expect(net.asked.filter((url) => url.endsWith("model.onnx"))).toHaveLength(3);
  });

  it("doesn't ask again when refused, since a refusal won't change", async () => {
    const net = network({ [`${FROM}/bundle.js`]: [404] });
    await expect(syncBotFiles(RELEASE, folder, net.options)).rejects.toThrow("bundle.js");
    expect(net.asked).toEqual([`${FROM}/bundle.js`, `${FROM}/model.onnx`]);
    expect(net.waits).toEqual([]);
  });

  it("tries every file before failing, so one missing doesn't hide another", async () => {
    const net = network({ [`${FROM}/bundle.js`]: [404], [`${FROM}/model.onnx`]: [404] });
    await expect(syncBotFiles(RELEASE, folder, net.options)).rejects.toThrow("bundle.js, model.onnx");
  });
});
