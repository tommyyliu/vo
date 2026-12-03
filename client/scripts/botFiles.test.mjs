// The bot's files kept in step with their release (./botFiles.mjs), in a folder of the test's own,
// with a stand-in for the network: each test says what each address answers.

import { createHash } from "node:crypto";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { syncBotFiles } from "./botFiles.mjs";

const FROM = "https://example.test/bot-v1";
const sha256 = (text) => createHash("sha256").update(text).digest("hex");
/** A release of two files, each pinned to its contents' hash. */
const RELEASE = {
  release: FROM,
  files: [
    { name: "bundle.js", sha256: sha256("the bundle") },
    { name: "model.onnx", sha256: sha256("the model") },
  ],
};
const CONTENTS = { "bundle.js": "the bundle", "model.onnx": "the model" };

let folder;
beforeEach(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "bot-files-"));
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
  return { asked, waits, options: { fetch, wait: async (ms) => waits.push(ms), say: () => {} } };
}

const read = (name) => readFile(path.join(folder, name), "utf8");

describe("syncBotFiles", () => {
  it("fetches what's missing, and keeps it next time without asking again", async () => {
    const first = network();
    await syncBotFiles(RELEASE, folder, first.options);
    expect(first.asked).toEqual([`${FROM}/bundle.js`, `${FROM}/model.onnx`]);
    expect(await read("model.onnx")).toBe("the model");

    const again = network();
    await syncBotFiles(RELEASE, folder, again.options);
    expect(again.asked).toEqual([]);
  });

  it("fetches a file again when what's there isn't what the release pins", async () => {
    await syncBotFiles(RELEASE, folder, network().options);
    await writeFile(path.join(folder, "model.onnx"), "damaged");
    const again = network();
    await syncBotFiles(RELEASE, folder, again.options);
    expect(again.asked).toEqual([`${FROM}/model.onnx`]);
    expect(await read("model.onnx")).toBe("the model");
  });

  it("refuses a file whose hash isn't the pinned one, and leaves nothing of it behind", async () => {
    const net = network({ [`${FROM}/model.onnx`]: ["not the model"] });
    await expect(syncBotFiles(RELEASE, folder, net.options)).rejects.toThrow("model.onnx");
    expect(await readdir(folder)).toEqual(["bundle.js"]);
  });

  it("removes whatever the release doesn't pin, an older model or a download cut short", async () => {
    await writeFile(path.join(folder, "model-old.onnx"), "an older model");
    await writeFile(path.join(folder, "model.onnx.part"), "half a mod");
    await syncBotFiles(RELEASE, folder, network().options);
    expect((await readdir(folder)).sort()).toEqual(["bundle.js", "model.onnx"]);
  });

  it("asks again, a little later each time, when the trouble might pass", async () => {
    const net = network({ [`${FROM}/model.onnx`]: [new Error("socket hang up"), 503] });
    await syncBotFiles(RELEASE, folder, net.options);
    expect(net.asked.filter((url) => url.endsWith("model.onnx"))).toHaveLength(3);
    expect(net.waits).toEqual([1000, 2000]);
    expect(await read("model.onnx")).toBe("the model");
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
