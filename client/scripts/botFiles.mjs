// Keeps a folder holding exactly the bot's files that a release pins (src/lib/bot/release.json),
// each checked against the hash the release gives. scripts/fetch-bot.mjs runs it for the build.
//
// A file already there with the right hash is kept, so the network is needed only for a file that's
// missing or has changed. Anything else in the folder, such as an older release's model or a
// download cut short, is removed. The network, the pause between attempts and what's said along the
// way can be passed in, so this can be tested without any of them.

import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";

/** How many times a file is asked for before giving up, when the trouble might pass. */
const ATTEMPTS = 3;
/** How long one attempt may take: the largest file is about 22 MB. */
const ATTEMPT_MS = 120_000;

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Makes `folder` hold the files `release` pins, and nothing else. Says what it did with each, and
 * throws, after trying them all, if any couldn't be had.
 *
 * @param {{ release: string, files: { name: string, sha256: string }[] }} release
 * @param {string} folder
 */
export async function syncBotFiles(release, folder, { fetch = globalThis.fetch, wait = sleep, say = console.log } = {}) {
  await mkdir(folder, { recursive: true });
  const pinned = new Set(release.files.map((file) => file.name));
  for (const name of await readdir(folder)) {
    if (!pinned.has(name)) {
      await rm(path.join(folder, name), { recursive: true });
      say(`bot: removed ${name}, which the release doesn't pin`);
    }
  }

  const missing = [];
  for (const file of release.files) {
    try {
      say(`bot: ${await ensure(file, release.release, folder, { fetch, wait })} ${file.name}`);
    } catch (e) {
      missing.push(file.name);
      say(`bot: couldn't get ${file.name}: ${e instanceof Error ? e.message : e}`);
    }
  }
  if (missing.length > 0) throw new Error(`the bot's files aren't all here: ${missing.join(", ")}`);
}

/** Makes the file the release pins under `name` stand in `folder`, fetching it unless it's there already. */
async function ensure({ name, sha256: wanted }, from, folder, network) {
  const file = path.join(folder, name);
  if ((await hashOf(file)) === wanted) return "kept";
  const url = `${from}/${name}`;
  const bytes = await download(url, network);
  const got = sha256(bytes);
  if (got !== wanted) throw new Error(`${url} has sha256 ${got}, not the pinned ${wanted}`);
  // Written beside it, then moved into place, so a write cut short never stands as the file.
  await writeFile(`${file}.part`, bytes);
  await rename(`${file}.part`, file);
  return "fetched";
}

/** The hash of what's at `file` now, or null when there's nothing. */
async function hashOf(file) {
  try {
    return sha256(await readFile(file));
  } catch {
    return null;
  }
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
