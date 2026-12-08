// The heartbeat, from both ends. A connection whose page has gone silent without closing, as when a
// phone locks, is dropped by the server. And a page whose connection has gone silent, as when a network
// vanishes quietly, notices, reconnects, and searches again.

import net from "node:net";
import { PORT, check, done, lookFor, newPage, person, play, SITE, wait } from "./lib.mjs";

// ---- The server drops a silent page ----
{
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

  await Promise.race([new Promise((resolve) => silent.on("close", resolve)), wait(40_000)]);
  const gone = closedAt === null ? Infinity : (closedAt - opened) / 1000;
  // Pinged at 10 s and given 5 to answer (server/src/sockets.rs).
  check(gone >= 14 && gone <= 18 && pings >= 1, `the server drops it after ${gone.toFixed(1)} s of silence, having pinged it ${pings} times`);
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
  await lookFor(fay, 13);

  frozen = latest;
  const at = Date.now();
  await fay.getByText("Reconnecting…").waitFor({ timeout: 40_000 });
  const noticed = (Date.now() - at) / 1000;
  // 15 s without hearing anything (SILENT_MS in client/src/lib/live/socket.ts).
  check(noticed >= 14 && noticed <= 20, `the page notices its silent connection after ${noticed.toFixed(1)} s`);
  await fay.getByText("Reconnecting…").waitFor({ state: "hidden", timeout: 15_000 });
  // Had the server kept the silent connection's search, the older one, Gil would be paired with it,
  // and Fay's page, which no longer hears that connection, wouldn't follow him.
  const gil = await person("gil");
  await play(gil, 13);
  await gil.waitForURL(/\/game\/\d+$/);
  const back = await fay.waitForURL(gil.url(), { timeout: 5000 }).then(() => true, () => false);
  check(back, "meanwhile the server drops it; the page reconnects and searches again, and is paired from there");
}

await done();
