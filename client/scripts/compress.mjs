// Compressed copies of a file, written beside it for the server to send in its place to a browser
// that takes them (server/src/main.rs: ServeDir's precompressed files): name.br, Brotli at its best,
// and name.gz, gzip, for a browser without Brotli. A copy is written only when it's at least SAVING
// smaller: a file that hardly compresses, such as an image, is served as it is.
//
// Compressed once, when the file is made, not each time a browser asks: Brotli at its best takes
// about half a minute on the bot's largest file.

import { readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import zlib from "node:zlib";

const SAVING = 0.05;
const brotli = promisify(zlib.brotliCompress);
const gzip = promisify(zlib.gzip);

/** What a compressed copy's name adds to its file's. */
export const COPIES = [".br", ".gz"];

/**
 * Writes the compressed copies of `bytes`, which are or will be `file`, beside it, in place of any
 * there were. Answers the endings of those it wrote.
 */
export async function writeCompressed(file, bytes) {
  const copies = {
    ".br": await brotli(bytes, {
      params: {
        [zlib.constants.BROTLI_PARAM_QUALITY]: zlib.constants.BROTLI_MAX_QUALITY,
        // The largest window a browser takes, which matters for the bot's files of many megabytes.
        [zlib.constants.BROTLI_PARAM_LGWIN]: 24,
        [zlib.constants.BROTLI_PARAM_SIZE_HINT]: bytes.length,
      },
    }),
    ".gz": await gzip(bytes, { level: zlib.constants.Z_BEST_COMPRESSION }),
  };
  const written = [];
  for (const [ending, copy] of Object.entries(copies)) {
    const name = `${file}${ending}`;
    if (copy.length > bytes.length * (1 - SAVING)) {
      await rm(name, { force: true });
      continue;
    }
    // Written beside it, then moved into place, so a write cut short never stands as the copy.
    await writeFile(`${name}.part`, copy);
    await rename(`${name}.part`, name);
    written.push(ending);
  }
  return written;
}

/**
 * Writes the compressed copies of every file in `folder`, at any depth, but those under its
 * subfolders named in `skip`, and the copies themselves. Answers how many files it took.
 */
export async function compressFolder(folder, { skip = [] } = {}) {
  const skipped = skip.map((name) => path.join(folder, name) + path.sep);
  const files = (await readdir(folder, { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(entry.parentPath, entry.name))
    .filter((file) => !skipped.some((prefix) => file.startsWith(prefix)) && !COPIES.some((ending) => file.endsWith(ending)));
  await Promise.all(files.map(async (file) => writeCompressed(file, await readFile(file))));
  return files.length;
}
