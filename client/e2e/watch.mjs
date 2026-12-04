// Watch, and the nav bar that leads to it: a game being played is listed with its board as it
// stands, and opens to watch; the list catches up when the page comes back into view; once the
// game is over it's listed as finished, with its board as it ended and its winner standing out, to
// review, while games called off, interrupted, or ended before a move aren't. The nav bar's pages go where they say, and mark the one you're on.

import { execFileSync } from "node:child_process";
import { DB, SITE, check, clickBoard, done, guestGame, newPage, pathOf } from "./lib.mjs";

const { black, white, game, blackName, whiteName } = await guestGame();
const watcher = await newPage("watcher");
await watcher.goto(`${SITE}/watch`);
/** This test's game on the Watch page: other tests' games may be listed too. */
const card = () => watcher.locator(".live li", { hasText: blackName });

/** Shows more of a list, while there's more, until `listed` is among it. */
async function showUntil(listed, list) {
  const more = watcher.getByRole("region", { name: list }).getByRole("button", { name: "Show more" });
  while ((await listed().count()) === 0 && (await more.count()) > 0) await more.click();
}

// ---- Live ----
await watcher.getByRole("heading", { name: /^Live now/ }).waitFor();
await showUntil(card, /^Live now/);
await card().waitFor();
check((await card().innerText()).includes(whiteName) && (await card().innerText()).includes("No moves yet"), "a game being played is listed, with its players");
check((await card().locator(".board svg circle").count()) === 0, "with its board, empty before the first move");

await clickBoard(black, 0.5, 0.5);
await white.getByText("Your move").waitFor();
// As if the page had been in another tab, and come back.
await watcher.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
await card().getByText("Size 9 · Move 1").waitFor();
check((await card().locator(".board svg circle").count()) >= 1, "coming back into view, the list catches up: the board shows the stone");
const toPlay = await card().locator(".player:has(.to-play)").innerText();
check(toPlay.includes(whiteName) && toPlay.includes("to play"), "and rings the stone of the side to play");

await card().getByRole("link", { name: "Watch" }).click();
await watcher.waitForURL(`${SITE}/game/${game}`);
await watcher.getByText(/ to play\./).waitFor();
check(true, "Watch opens the game to watch");

// ---- Finished ----
white.once("dialog", (dialog) => dialog.accept());
await white.getByRole("button", { name: "Resign" }).click();
await black.getByText("Resigned", { exact: true }).waitFor();
// And games between the same two that were called off, interrupted by a restart, or resigned before a move.
const quoted = (text) => `'${text.replaceAll("'", "''")}'`;
execFileSync("psql", ["-d", DB, "-qc", `
  insert into game (black, white, size, komi, base_ms, increment_ms, rated, ended, ended_by, winner)
  select b.id, w.id, 9, 0.09, 600000, 10000, false, now(), ended_by,
         case when ended_by = 'resignation' then 'B' end
  from player b, player w, unnest(array['aborted', 'interrupted', 'resignation']) as ended_by
  where b.name = ${quoted(blackName)} and w.name = ${quoted(whiteName)}`]);
await watcher.goto(`${SITE}/watch`);
const finished = watcher.locator(".finished li", { hasText: blackName });
await watcher.getByRole("heading", { name: "Finished lately" }).waitFor();
await showUntil(() => finished, "Finished lately");
await finished.waitFor();
check((await finished.innerText()).includes("Size 9 · By resignation"), "once over, it's listed as finished, with how it ended");
const lost = await finished.locator(".player.lost").innerText();
check(lost.includes(whiteName) && !lost.includes(blackName), "the loser quiet, so the winner stands out");
await finished.locator(".board svg circle").first().waitFor();
check(true, "and its board as it ended");
check((await finished.getByRole("link", { name: "Review" }).getAttribute("href")) === `/analysis?game=${game}`, "to review");
check((await card().count()) === 0, "and no longer as being played");
check((await watcher.locator(".finished li", { hasText: blackName }).count()) === 1, "games called off, interrupted, or ended before a move aren't listed as finished");

// ---- The nav bar ----
const nav = watcher.getByRole("navigation", { name: "Pages" });
check((await nav.getByRole("link", { name: "Watch" }).getAttribute("aria-current")) === "page", "the nav bar marks the page you're on");
await nav.getByRole("link", { name: "Analysis" }).click();
await watcher.getByRole("heading", { name: "The start" }).waitFor();
check(pathOf(watcher) === "/analysis" && (await nav.getByRole("link", { name: "Analysis" }).getAttribute("aria-current")) === "page", "Analysis opens an empty board");
await nav.getByRole("link", { name: "Play" }).click();
await watcher.getByRole("button", { name: "Play online" }).waitFor();
check(pathOf(watcher) === "/", "Play goes home");

await done();
