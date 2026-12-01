// Across a server restart: a game being played ends as interrupted, and both its pages say so; a Play
// page that was searching reconnects and searches again by itself; and a game the rules no longer
// replay as it was played says it can't be shown. Needs ./run.mjs, which restarts the server when asked.

import { execFileSync } from "node:child_process";
import {
  DB, SITE, api, becomeGuest, check, clickBoard, done, host, lookFor, newPage, person, restartServer, stones,
} from "./lib.mjs";

// A game with one move played.
const black = await person("black"), white = await person("white");
await becomeGuest(black);
await becomeGuest(white);
const { id } = JSON.parse((await api(black, "POST", "/challenges", { size: 9, color: "B" })).text);
await host(black, id);
const { game } = JSON.parse((await api(white, "POST", `/challenges/${id}/accept`)).text);
await black.goto(`${SITE}/game/${game}`);
await white.goto(`${SITE}/game/${game}`);
await black.getByText("Your move").waitFor();
await clickBoard(black, 0.5, 0.5);
await white.getByText("Your move").waitFor();

// And a game whose first move, as saved, no longer matches what the rules make of it, as if the rules
// had changed since: its saved fingerprint is altered behind the server's back.
const before = await person("black"), after = await person("white");
await becomeGuest(before);
await becomeGuest(after);
const changed = JSON.parse((await api(before, "POST", "/challenges", { size: 9, color: "B" })).text);
await host(before, changed.id);
const { game: changedGame } = JSON.parse((await api(after, "POST", `/challenges/${changed.id}/accept`)).text);
await before.goto(`${SITE}/game/${changedGame}`);
await before.getByText("Your move").waitFor();
await clickBoard(before, 0.5, 0.5);
await before.getByText("Waiting for").waitFor();
execFileSync("psql", ["-d", DB, "-qc", `update move set fingerprint = '0000000000000000' where game = ${changedGame}`]);

// And a search, with someone watching Open games.
const searcher = await person("searcher"), watcher = await person("watcher");
await lookFor(searcher, 13);
await watcher.locator("li", { hasText: "board 13" }).waitFor();

await restartServer();

for (const [who, page] of [["black", black], ["white", white]]) {
  await page.getByText("interrupted").waitFor({ timeout: 30_000 });
  const line = (await page.locator("body").innerText()).split("\n").find((l) => l.includes("interrupted"));
  check(line.startsWith("The game was interrupted when the server restarted"), `${who}'s page says the game was interrupted: "${line}"`);
}
check((await stones(black)) === 1, "the board keeps its stone");

await watcher.getByText("Reconnecting…").waitFor({ state: "hidden", timeout: 30_000 });
await searcher.getByText("Reconnecting…").waitFor({ state: "hidden", timeout: 30_000 });
const listed = await watcher.locator("li", { hasText: /board 13 · waiting 0:0\d/ }).waitFor({ timeout: 10_000 }).then(() => true, () => false);
check(listed, "the searching page reconnects and searches again, listed afresh");
check(await searcher.getByText("Looking for a game on a board 13").isVisible(), "and still says it's looking");

const reader = await newPage("reader");
await reader.goto(`${SITE}/game/${changedGame}`);
const unreadable = await reader.getByText("This game can't be shown").waitFor({ timeout: 10_000 }).then(() => true, () => false);
check(unreadable && (await reader.locator("body").innerText()).includes("from move 1"), "a game the rules no longer replay says it can't be shown, from which move");
await reader.waitForTimeout(3000);
check(!(await reader.getByText("Reconnecting…").isVisible()) && (await reader.locator(".board").count()) === 0, "and it stops there, rather than trying again and again");

await done();
