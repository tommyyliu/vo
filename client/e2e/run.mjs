// Runs the end-to-end tests: `npm run e2e` from client/, or `npm run e2e -- matchmaking recovery` for
// some of them. Needs Postgres running and Chrome installed.
//
// It builds the client and the server, then runs the server on port 3100 with a database of its own,
// vo_test, made the first time, so the dev server on 3000 and its data are left alone. Each test file
// runs as its own process, one after another, and may ask for the server to be restarted (see
// restartServer in ./lib.mjs). E2E_NO_BUILD=1 skips building the client, for when it's built already.

import { execFileSync, fork, spawn } from "node:child_process";
import { readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const PORT = 3100;
const SITE = `http://localhost:${PORT}`;
const DB = "vo_test";

const every = readdirSync(here)
  .filter((file) => file.endsWith(".mjs") && file !== "lib.mjs" && file !== "run.mjs")
  .map((file) => file.slice(0, -".mjs".length))
  .sort();
const asked = process.argv.slice(2);
for (const name of asked) {
  if (!every.includes(name)) throw new Error(`there's no test called ${name}: there are ${every.join(", ")}`);
}
const tests = asked.length > 0 ? asked : every;

if (!process.env.E2E_NO_BUILD) {
  execFileSync("npm", ["run", "build"], { cwd: path.join(root, "client"), stdio: "inherit" });
}
execFileSync("cargo", ["build", "-q", "-p", "vo-server"], { cwd: root, stdio: "inherit" });
try {
  execFileSync("psql", ["-d", DB, "-c", ""], { stdio: "ignore" });
} catch {
  execFileSync("createdb", [DB]);
}

let server;

async function startServer(env = {}) {
  server = spawn(path.join(root, "target/debug/vo-server"), {
    cwd: root,
    env: { ...process.env, ...env, DATABASE_URL: `postgres://localhost/${DB}`, VO_ADDR: `127.0.0.1:${PORT}`, RUST_LOG: "warn" },
    stdio: ["ignore", "inherit", "inherit"],
  });
  for (let tries = 0; ; tries++) {
    try {
      if ((await fetch(SITE)).ok) return;
    } catch {
      // Not listening yet.
    }
    if (tries === 100) throw new Error("the server didn't start");
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

async function stopServer() {
  const exited = new Promise((resolve) => server.once("exit", resolve));
  server.kill("SIGTERM");
  await exited;
}

/** Runs one test file, restarting the server whenever it asks. Answers whether it passed. */
function run(test) {
  return new Promise((resolve) => {
    const child = fork(path.join(here, `${test}.mjs`), { env: { ...process.env, E2E_SITE: SITE, E2E_DB: DB } });
    child.on("message", async (message) => {
      if (message.type !== "restart") return;
      await stopServer();
      await startServer(message.env);
      child.send({ type: "restarted" });
    });
    child.on("exit", (code) => resolve(code === 0));
  });
}

await startServer();
const results = [];
for (const test of tests) {
  console.log(`\n== ${test}`);
  const started = Date.now();
  const passed = await run(test);
  results.push({ test, passed, seconds: (Date.now() - started) / 1000 });
}
await stopServer();

console.log("\n== Summary");
for (const { test, passed, seconds } of results) {
  console.log(`${passed ? "ok  " : "FAIL"} ${test} (${seconds.toFixed(0)} s)`);
}
process.exitCode = results.every(({ passed }) => passed) ? 0 : 1;
