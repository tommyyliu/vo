// The heartbeat, from both ends. A connection whose page has gone silent without closing, as when a
// phone locks, is dropped by the server. And a page whose connection has gone silent, as when a network
// vanishes quietly, notices, reconnects, and searches again.

import net from "node:net";
import { PORT, check, done, lookFor, newPage, person, SITE } from "./lib.mjs";

// ---- The server drops a silent page ----
{
  const watcher = await person("watcher");
  const here = async () => Number((await watcher.getByText("on this page now").innerText()).match(/^(\d+)/)[1]);
  const before = await here();
  // A raw connection to the lobby that hears the server's pings and never answers them.
  let closedAt = null, pings = 0;
  const opened = Date.now();
  const silent = net.connect(PORT, "127.0.0.1", () =>
    silent.write(
      `GET /ws/lobby HTTP/1.1\r\nHost: localhost:${PORT}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n` +
        "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n",
    ),
  );
  silent.on("data", (data) => data.includes('"ping"') && pings++);
  silent.on("close", () => (closedAt = Date.now()));

  const count = (n) => `${n === 1 ? "1 person" : `${n} people`} on this page now`;
  await watcher.waitForFunction((words) => document.body.innerText.includes(words), count(before + 1));
  check(true, `the silent connection counts as someone here: ${before} → ${before + 1}`);
  await watcher.waitForFunction((words) => document.body.innerText.includes(words), count(before), { timeout: 40_000 });
  const gone = (Date.now() - opened) / 1000;
  await new Promise((resolve) => setTimeout(resolve, 500));
  check(gone >= 19 && gone <= 25 && pings >= 1 && closedAt !== null, `the server drops it after ${gone.toFixed(1)} s of silence, having pinged it ${pings} times`);
  silent.destroy();
}

// ---- A page notices its silent connection ----
{
  const fay = await newPage("fay");
  // Fay's lobby socket runs through a proxy that, on cue, stops passing anything either way, and
  // keeps the server's closing from reaching her: she's left holding a silent socket.
  let latest = 0, frozen = 0;
  await fay.routeWebSocket(/\/ws\/lobby/, (ws) => {
    const id = ++latest;
    const server = ws.connectToServer();
    ws.onMessage((message) => id !== frozen && server.send(message));
    server.onMessage((message) => id !== frozen && ws.send(message));
    server.onClose(() => id !== frozen && ws.close());
  });
  await fay.goto(`${SITE}/`);
  await fay.getByText("on this page now").waitFor();
  await lookFor(fay, 13);
  const gil = await person("gil");
  await gil.locator("li", { hasText: "board 13" }).waitFor();

  frozen = latest;
  const at = Date.now();
  await fay.getByText("Reconnecting…").waitFor({ timeout: 40_000 });
  const noticed = (Date.now() - at) / 1000;
  check(noticed >= 24 && noticed <= 30, `the page notices its silent connection after ${noticed.toFixed(1)} s`);
  const dropped = await gil.getByText("Nobody else is waiting right now.").waitFor({ timeout: 30_000 }).then(() => true, () => false);
  check(dropped, "meanwhile the server drops it, and its search leaves Open games");
  const back = await gil.locator("li", { hasText: /board 13 · waiting 0:0\d/ }).waitFor({ timeout: 15_000 }).then(() => true, () => false);
  check(back, "the page reconnects and searches again");
}

await done();
