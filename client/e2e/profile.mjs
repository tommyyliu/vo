// A player's profile: the games they're playing now, their games won and finished games once a
// game ends, names that lead from one profile to another, the header's way to your own, older
// games a page at a time, and a name nobody has.

import { execFileSync } from "node:child_process";
import { DB, SITE, api, check, clickBoard, done, guestGame, newPage, pathOf } from "./lib.mjs";

/** A profile's finished games, each as its size, side, opponent and result. */
const rows = (page) =>
  page.locator(".games > li").evaluateAll((items) =>
    items.map((item) => [
      item.querySelector(".size").innerText.trim(),
      item.querySelector(".stone").getAttribute("aria-label"),
      item.querySelector(".vs a").innerText.trim(),
      item.querySelector(".result").innerText.trim(),
    ]),
  );
/** Text with each run of spaces, of any kind, made one plain space. */
const plain = (text) => text.replace(/\s+/g, " ").trim();
/** The line under a profile's name. */
const line = async (page) => plain(await page.locator("header p").innerText());
const profileOf = (name) => `${SITE}/player/${encodeURIComponent(name)}`;

const { black, white, game, blackName, whiteName } = await guestGame();

// ---- While they play ----
{
  const watcher = await newPage("watcher");
  await watcher.goto(profileOf(blackName));
  await watcher.getByRole("heading", { name: "Playing now" }).waitFor();
  const now = watcher.locator(".playing li");
  // The board, not the guest's tag beside a name.
  await now.locator('svg[viewBox="0 0 1 1"]').waitFor();
  const said = plain(await now.innerText());
  check(said.includes(`vs ${whiteName}`) && said.includes("Size 9 · no moves yet"), `the profile shows the game being played, with its board: "${said}"`);
  await now.getByRole("link", { name: "Watch" }).click();
  await watcher.waitForURL(`${SITE}/game/${game}`);
  check(true, "and Watch opens it");
  await watcher.goto(profileOf(blackName));
  await watcher.getByText("No finished games yet.").waitFor();
  check(true, "a game being played isn't among the finished ones");
}

// ---- Once it's over ----
await clickBoard(black, 0.5, 0.5);
await white.getByText("Your move").waitFor();
white.once("dialog", (dialog) => dialog.accept());
await white.getByRole("button", { name: "Resign" }).click();
await black.getByText("won by resignation").waitFor();
check((await black.locator(".seat").getByRole("link", { name: whiteName }).count()) === 1, "once the game is over, its players' names link to their profiles");

await black.getByRole("link", { name: blackName }).first().click();
await black.waitForURL(profileOf(blackName));
check(true, "the header's name leads to your own profile");
check((await black.getByRole("navigation", { name: "Pages" }).locator("[aria-current=page]").count()) === 0, "and no page in the header is marked as the one you're on");
await black.getByRole("heading", { name: /^Games/ }).waitFor();
check((await line(black)) === "A guest · 1 game, 1 won", `the winner's line has the win: "${await line(black)}"`);
const [row] = await rows(black);
check(row.join(" | ") === `Size 9 | Black | ${whiteName} | Won by resignation`, `the game is listed: ${row.join(" | ")}`);
check((await black.getByRole("heading", { name: "Playing now" }).count()) === 0, "and no longer as being played");
check((await black.getByRole("link", { name: "Review" }).getAttribute("href")) === `/analysis?game=${game}`, "with a link to review it");

await black.locator(".games").getByRole("link", { name: whiteName }).click();
await black.waitForURL(profileOf(whiteName));
await black.getByRole("heading", { name: whiteName }).waitFor();
await black.locator(".games > li").first().waitFor();
const [theirs] = await rows(black);
check(theirs[1] === "White" && theirs[2] === blackName && theirs[3] === "Lost by resignation", "the opponent's name leads to their profile, where it's their loss");
check((await line(black)) === "A guest · 1 game, 0 won", "and their line has no win");

// ---- Older games, a page at a time ----
{
  // 31 more games, won by Black at size 13, written straight into the database.
  const quoted = (text) => `'${text.replaceAll("'", "''")}'`;
  execFileSync("psql", ["-d", DB, "-qc", `
    insert into game (black, white, size, komi, base_ms, increment_ms, rated, ended, ended_by, winner)
    select b.id, w.id, 13, 0.04, 600000, 10000, false, now(), 'resignation', 'B'
    from player b, player w, generate_series(1, 31)
    where b.name = ${quoted(blackName)} and w.name = ${quoted(whiteName)}`]);
  await black.goto(profileOf(blackName));
  await black.locator(".games > li").first().waitFor();
  check((await rows(black)).length === 30, "thirty games show at first");
  check(
    (await line(black)) === "A guest · 32 games, 32 won" && (await black.getByRole("heading", { name: /^Games\s32$/ }).count()) === 1,
    "the line and the heading count them all",
  );
  await black.getByRole("button", { name: "Show more" }).click();
  await black.waitForFunction(() => document.querySelectorAll(".games > li").length > 30);
  const all = await rows(black);
  check(all.length === 32 && all.at(-1)[0] === "Size 9", "Show more brings the rest, the oldest last");
  check((await black.getByRole("button", { name: "Show more" }).count()) === 0, "and goes once there are no more");
}

// ---- Names ----
{
  const anyone = await newPage("anyone");
  await anyone.goto(profileOf(blackName.toUpperCase()));
  await anyone.getByRole("heading", { name: blackName }).waitFor();
  check(pathOf(anyone) === new URL(profileOf(blackName.toUpperCase())).pathname, "a name finds its player whatever its case");
  await anyone.goto(`${SITE}/player/nobody-at-all`);
  await anyone.getByText("There's no player by that name.").waitFor();
  check(true, "a name nobody has says so");
}

await done();
