#!/usr/bin/env node
// Writes the compressed copies of the client's build (see ./compress.mjs), for the server to send:
// every file but the bot's, which come with theirs from static/bot (./botFiles.mjs). Run by the
// build (npm's postbuild).

import path from "node:path";
import { fileURLToPath } from "node:url";
import { compressFolder } from "./compress.mjs";

const build = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../build");
console.log(`compressed the build's ${await compressFolder(build, { skip: ["bot"] })} files`);
