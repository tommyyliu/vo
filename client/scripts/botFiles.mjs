// Keeps a folder holding exactly the bot's files that a release pins (src/lib/bot/release.json), in
// a folder of the release's own (bot/bot-v1.1/), each checked against the size and hash the release
// gives, with its compressed copies beside it (./compress.mjs). scripts/fetch-bot.mjs runs it for the
// build. A release's files are never changed under the same name, so a browser may keep them for good.
//
// A file already there with the right hash is kept, so the network is needed only for a file that's
// missing or has changed. Its copies are written before it, and written again for a file kept
// without them all, such as after a change to what copies there are: a file left without its
// copies still works, sent as it is, so nothing else would say they're missing.
// Anything else in the folder, such as an older release or a download cut short, is removed. The
// network, the pause between attempts and what's said along the way can be passed in, so this can be
// tested without any of them.

import { createHash } from "node:crypto";
import { access, mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { COPIES, writeCompressed } from "./compress.mjs";

/** How many times a file is asked for before giving up, when the trouble might pass. */
const ATTEMPTS = 3;
/** How long one attempt may take: the largest file is about 22 MB. */
const ATTEMPT_MS = 120_000;

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Makes `folder` hold the files `release` pins, in its own folder, and nothing else. Says what it did
 * with each, and throws, after trying them all, if any couldn't be had.
 *
 * @param {{ repository: string, tag: string, files: { name: string, size: number, sha256: string }[] }} release
 * @param {string} folder
 */
export async function syncBotFiles(release, folder, { fetch = globalThis.fetch, wait = sleep, say = console.log } = {}) {
  const here = path.join(folder, release.tag);
  await mkdir(here, { recursive: true });
  await sweep(folder, new Set([release.tag]), say);
  await sweep(here, new Set(release.files.flatMap(({ name }) => [name, ...COPIES.map((ending) => name + ending)])), say);

  const from = `${release.repository}/releases/download/${release.tag}`;
  const missing = [];
  for (const file of release.files) {
    try {
      say(`bot: ${await ensure(file, from, here, { fetch, wait })} ${file.name}`);
    } catch (e) {
      missing.push(file.name);
      say(`bot: couldn't get ${file.name}: ${e instanceof Error ? e.message : e}`);
    }
  }
  if (missing.length > 0) throw new Error(`the bot's files aren't all here: ${missing.join(", ")}`);
}

/** Removes everything in `folder` but what's `kept`, by name. */
async function sweep(folder, kept, say) {
  for (const name of await readdir(folder)) {
    if (kept.has(name)) continue;
    await rm(path.join(folder, name), { recursive: true });
    say(`bot: removed ${name}, which the release doesn't pin`);
  }
}

/**
 * Makes the file the release pins under `name` stand in `folder`, with its compressed copies,
 * fetching it unless it's there already.
 */
async function ensure({ name, size, sha256: wanted }, from, folder, network) {
  const file = path.join(folder, name);
  const there = await contentsOf(file);
  if (there && sha256(there) === wanted) {
    if (await hasCopies(file)) return "kept";
    // A copy not worth writing, of a file that hardly compresses, is written again each time: the
    // bot's files all compress.
    await writeCompressed(file, there);
    return "kept, with its copies written again,";
  }
  const url = `${from}/${name}`;
  const bytes = await download(url, network);
  if (bytes.length !== size) throw new Error(`${url} has ${bytes.length} bytes, not the pinned ${size}`);
  const got = sha256(bytes);
  if (got !== wanted) throw new Error(`${url} has sha256 ${got}, not the pinned ${wanted}`);
  // A file left from before goes first, so it can't stand beside copies that aren't its own.
  await rm(file, { force: true });
  await writeCompressed(file, bytes);
  // Written beside it, then moved into place, so a write cut short never stands as the file.
  await writeFile(`${file}.part`, bytes);
  await rename(`${file}.part`, file);
  return "fetched";
}

/** What's at `file` now, or null when there's nothing. */
async function contentsOf(file) {
  try {
    return await readFile(file);
  } catch {
    return null;
  }
}

/** Whether every compressed copy of `file` stands beside it. */
async function hasCopies(file) {
  const there = await Promise.all(COPIES.map((ending) => access(file + ending).then(() => true, () => false)));
  return there.every(Boolean);
}

/**
 * The bytes at `url`. A dropped connection or the server's own trouble (a 5xx) is tried again, a
 * little later each time; a refusal, such as a 404, won't change on asking again, so it fails at once.
 */
async function download(url, { fetch, wait }) {
  for (let attempt = 1; ; attempt += 1) {
    let response = null;
    let failure = null;
    try {
      response = await fetch(url, { signal: AbortSignal.timeout(ATTEMPT_MS) });
      if (response.ok) return Buffer.from(await response.arrayBuffer());
    } catch (e) {
      failure = new Error(`${url}: ${e instanceof Error ? e.message : e}`);
    }
    if (!failure && response.status < 500) throw new Error(`HTTP ${response.status} from ${url}`);
    failure ??= new Error(`HTTP ${response.status} from ${url}`);
    if (attempt === ATTEMPTS) throw failure;
    await wait(attempt * 1000);
  }
}
