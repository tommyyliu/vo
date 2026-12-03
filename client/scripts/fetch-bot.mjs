#!/usr/bin/env node
// Puts the bot's files in static/bot/<tag>/, which the build copies to where the server serves them:
// the release src/lib/bot/release.json pins, each checked against its size and hash, with their
// compressed copies (see ./botFiles.mjs). They aren't committed: they're about 40 MB, and a new
// model would add as much again each time.
//
// Run by the client's build (npm's prebuild), which stops if a file can't be had.

import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { syncBotFiles } from "./botFiles.mjs";

const client = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const release = JSON.parse(await readFile(path.join(client, "src/lib/bot/release.json"), "utf8"));
try {
  await syncBotFiles(release, path.join(client, "static/bot"));
} catch (e) {
  console.error(`bot: ${e instanceof Error ? e.message : e}`);
  process.exit(1);
}
