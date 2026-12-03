#!/usr/bin/env node
// Writes the compressed copies of the client's build (see ./compress.mjs), for the server to send:
// every file but the bot's, which come with theirs from static/bot (./botFiles.mjs). Run by the
// build (npm's postbuild).

import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { COPIES, writeCompressed } from "./compress.mjs";

const build = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../build");
const files = (await readdir(build, { recursive: true, withFileTypes: true }))
  .filter((entry) => entry.isFile())
  .map((entry) => path.join(entry.parentPath, entry.name))
  .filter((file) => !file.startsWith(path.join(build, "bot") + path.sep) && !COPIES.some((ending) => file.endsWith(ending)));
await Promise.all(files.map(async (file) => writeCompressed(file, await readFile(file))));
console.log(`compressed the build's ${files.length} files`);
