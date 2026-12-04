// Across a server restart: a game being played ends as interrupted, and both its pages say so; a Play
// page that was searching reconnects and searches again by itself; a finished game's clocks stay as
// they stopped, and Watch lists it with its board; and a game the rules no longer replay as it was
// played says it can't be shown. Needs ./run.mjs, which restarts the server when asked.

import { execFileSync } from "node:child_process";
import {
  DB, SITE, api, becomeGuest, bySide, check, clickBoard, done, host, lookFor, newPage, person, play, restartServer, stones,
} from "./lib.mjs";

/** The clocks the server sends `page` as it opens game `game`, as Black's and White's milliseconds: a finished game's page doesn't show them. */
async function clocksSent(page, game) {
  const sent = new Promise((resolve) =>
    page.on("websocket", (socket) =>
      socket.on("framereceived", ({ payload }) => {
        const message = JSON.parse(payload);
        if (message.type === "game") resolve(`${message.clocks.blackMs} ${message.clocks.whiteMs}`);
      }),
    ),
  );
  await page.goto(`${SITE}/game/${game}`);
  return sent;
}

/** A game by link between two new guests, and their pages as Black's and White's. */
async function linkGame() {
  const maker = await person("maker"), friend = await person("friend");
  await becomeGuest(maker);
  await becomeGuest(friend);
  const { id } = JSON.parse((await api(maker, "POST", "/challenges", { size: 9 })).text);
  await host(maker, id);
  const { game } = JSON.parse((await api(friend, "POST", `/challenges/${id}/accept`)).text);
  const [black, white] = await bySide(game, maker, friend);
  return { game, black, white };
}

// A game with one move played.
const { game, black, white } = await linkGame();
await black.goto(`${SITE}/game/${game}`);
await white.goto(`${SITE}/game/${game}`);
await black.getByText("Your move").waitFor();
await clickBoard(black, 0.5, 0.5);
await white.getByText("Your move").waitFor();

// And a game whose first move, as saved, no longer matches what the rules make of it, as if the rules
// had changed since: its saved fingerprint is altered behind the server's back.
const { game: changedGame, black: before } = await linkGame();
await before.goto(`${SITE}/game/${changedGame}`);
await before.getByText("Your move").waitFor();
await clickBoard(before, 0.5, 0.5);
await before.getByText("Waiting for").waitFor();
execFileSync("psql", ["-d", DB, "-qc", `update move set fingerprint = '0000000000000000' where game = ${changedGame}`]);

// And a game Black resigned while Black's clock ran, so it stopped short of what Black's last move left.
const { game: resigned, black: quitter, white: stayer } = await linkGame();
await quitter.goto(`${SITE}/game/${resigned}`);
await stayer.goto(`${SITE}/game/${resigned}`);
await quitter.getByText("Your move").waitFor();
await clickBoard(quitter, 0.5, 0.5);
await stayer.getByText("Your move").waitFor();
await clickBoard(stayer, 0.3, 0.3);
await quitter.getByText("Your move").waitFor();
await quitter.waitForTimeout(2500);
quitter.once("dialog", (dialog) => dialog.accept());
await quitter.getByRole("button", { name: "Resign" }).click();
await quitter.getByText("Resigned", { exact: true }).waitFor();
const clocksBefore = await clocksSent(quitter, resigned);
// Its pages closed, so nothing opens the game again after the restart before Watch is asked for it.
await quitter.close();
await stayer.close();

// And a search.
const searcher = await person("searcher");
await lookFor(searcher, 13);

await restartServer();

const watcher = await newPage("watcher");
await watcher.goto(`${SITE}/watch`);
const listed = watcher.locator(".finished li", { has: watcher.locator(`a[href="/analysis?game=${resigned}"]`) });
const more = watcher.getByRole("region", { name: "Finished lately" }).getByRole("button", { name: "Show more" });
await watcher.getByRole("heading", { name: "Finished lately" }).waitFor();
while ((await listed.count()) === 0 && (await more.count()) > 0) await more.click();
await listed.locator(".board svg circle").nth(1).waitFor({ timeout: 10_000 });
check(true, "Watch lists a game finished before the restart, with its board as it ended");

for (const [who, page] of [["black", black], ["white", white]]) {
  await page.getByText("Interrupted by a restart").waitFor({ timeout: 30_000 });
  const line = (await page.locator("body").innerText()).split("\n").find((l) => l.includes("Interrupted by a restart"));
  check(line.startsWith("Interrupted by a restart."), `${who}'s page says the game was interrupted: "${line}"`);
}
check((await stones(black)) === 1, "the board keeps its stone");

await searcher.getByText("Reconnecting…").waitFor({ state: "hidden", timeout: 30_000 });
check(await searcher.getByText("Looking for a size 13 game").isVisible(), "the searching page reconnects, and still says it's looking");
const another = await person("another");
await play(another, 13);
await another.waitForURL(/\/game\/\d+$/);
const paired = await searcher.waitForURL(another.url(), { timeout: 5000 }).then(() => true, () => false);
check(paired, "and it searched again: someone searching the same size is paired with it");

const later = await newPage("later");
const clocksAfter = await clocksSent(later, resigned);
check(clocksAfter === clocksBefore && clocksBefore !== "600000 600000", `a finished game's clocks are as they stopped, after a restart too (${clocksAfter})`);

const reader = await newPage("reader");
await reader.goto(`${SITE}/game/${changedGame}`);
const unreadable = await reader.getByText("This game can't be shown").waitFor({ timeout: 10_000 }).then(() => true, () => false);
check(unreadable && (await reader.locator("body").innerText()).includes("from move 1"), "a game the rules no longer replay says it can't be shown, from which move");
await reader.waitForTimeout(3000);
check(!(await reader.getByText("Reconnecting…").isVisible()) && (await reader.locator(".board").count()) === 0, "and it stops there, rather than trying again and again");

await done();
