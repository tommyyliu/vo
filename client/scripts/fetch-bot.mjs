#!/usr/bin/env node
// Puts the bot's files in static/bot/, which the build copies to where the server serves them: the
// release src/lib/bot/release.json pins, each file checked against the hash it gives. They aren't
// committed: they're about 40 MB, and a new model would add as much again each time.
//
// A file already there with the right hash is kept, so this needs the network only for a file
// that's missing or has changed, as on a fresh checkout or a new release. Anything else in
// static/bot/, such as an older release's model, is removed, so the build doesn't ship it.
//
// Run by the client's build (npm's prebuild), which stops if a file can't be had.

import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const client = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const release = JSON.parse(await readFile(path.join(client, "src/lib/bot/release.json"), "utf8"));
const folder = path.join(client, "static/bot");

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

/** The hash of what's at `file` now, or null when there's nothing. */
async function hashOf(file) {
  try {
    return sha256(await readFile(file));
  } catch {
    return null;
  }
}

/** Makes `name` the file the release pins, fetching it unless it's already there. */
async function ensure({ name, sha256: wanted }) {
  const file = path.join(folder, name);
  if ((await hashOf(file)) === wanted) return "kept";
  const url = `${release.release}/${name}`;
  const response = await fetch(url, { signal: AbortSignal.timeout(120_000) });
  if (!response.ok) throw new Error(`HTTP ${response.status} from ${url}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  const got = sha256(bytes);
  if (got !== wanted) throw new Error(`${url} has sha256 ${got}, not the pinned ${wanted}`);
  // Written beside it, then moved into place, so a download cut short never stands as the file.
  await writeFile(`${file}.part`, bytes);
  await rename(`${file}.part`, file);
  return "fetched";
}

await mkdir(folder, { recursive: true });
const pinned = new Set(release.files.map((f) => f.name));
for (const name of await readdir(folder)) {
  if (!pinned.has(name)) {
    await rm(path.join(folder, name), { recursive: true });
    console.log(`bot: removed ${name}, which the release doesn't pin`);
  }
}

let failed = false;
for (const file of release.files) {
  try {
    console.log(`bot: ${await ensure(file)} ${file.name}`);
  } catch (e) {
    failed = true;
    console.error(`bot: couldn't get ${file.name}: ${e instanceof Error ? e.message : e}`);
  }
}
if (failed) process.exit(1);
