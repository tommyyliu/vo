// What the server sends of the client's build: each file compressed for a browser that takes it,
// from the copies the build wrote (scripts/compress.mjs), and for as long as a browser may keep it,
// a year for a file named for what's in it and never without asking for anything else.

import { readFile } from "node:fs/promises";
import { SITE, check, done, newPage } from "./lib.mjs";

const release = JSON.parse(await readFile(new URL("../src/lib/bot/release.json", import.meta.url), "utf8"));
const wasm = release.files.find((file) => file.role === "onnxruntime-wasm");
const KEPT = "public, max-age=31536000, immutable";

const page = await newPage("browser");
const received = [];
page.on("response", (response) => received.push(response));
await page.goto(`${SITE}/`);
await page.getByRole("button", { name: "Play online" }).waitFor();

/** The headers `path` is sent with, to a browser that takes `encodings`. */
const sent = async (path, encodings = "br, gzip") => {
  const response = await page.request.get(`${SITE}${path}`, { headers: { "Accept-Encoding": encodings } });
  return { status: response.status(), ...response.headers() };
};

const front = await sent("/");
check(front["content-encoding"] === "br" && front["cache-control"] === "no-cache", "a page goes compressed, asked about again each time");
const boot = await sent("/game/1");
check(boot["content-encoding"] === "br" && boot["cache-control"] === "no-cache", "so does the page that boots the client for a game");

const script = received.find((response) => new URL(response.url()).pathname.startsWith("/_app/immutable/") && response.url().endsWith(".js"));
check(!!script && (await script.headerValue("content-encoding")) === "br", "Chrome takes the site's scripts compressed");
check(!!script && (await script.headerValue("cache-control")) === KEPT, "and keeps them for a year, since their names change with them");

const bot = `/bot/${release.tag}/${wasm.name}`;
const brotli = await sent(bot);
check(brotli["content-encoding"] === "br" && brotli["cache-control"] === KEPT, "the bot's largest file goes compressed, kept for a year");
check(Number(brotli["content-length"]) < wasm.size / 4, `at under a quarter of its ${wasm.size} bytes: ${brotli["content-length"]}`);
check((await sent(bot, "gzip"))["content-encoding"] === "gzip", "in gzip to a browser without Brotli");
const plain = await sent(bot, "identity");
check(plain["content-encoding"] === undefined && Number(plain["content-length"]) === wasm.size, "and as it is to one that takes neither");

const missing = await sent("/_app/immutable/nothing.js");
check(missing.status === 404 && missing["cache-control"] === "no-cache", "a file that isn't there isn't kept");

await done();
