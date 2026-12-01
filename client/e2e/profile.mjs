// A player's profile: the games they're playing now, their record and finished games once a game
// ends, names that lead from one profile to another, the header's way to your own, older games a
// page at a time, and a name nobody has.

import { execFileSync } from "node:child_process";
import { DB, SITE, api, becomeGuest, check, clickBoard, done, host, newPage, pathOf } from "./lib.mjs";

/** The rows of a profile's table under the heading `heading`, each row's cells as text. */
const rows = (page, heading) =>
  page
    .locator(`h2:text-is("${heading}") + table tbody tr`)
    .evaluateAll((trs) => trs.map((tr) => [...tr.cells].map((td) => td.innerText.trim())));
const profileOf = (name) => `${SITE}/player/${encodeURIComponent(name)}`;

// Two guests, and a game by link between them, Black to move.
const black = await newPage("black"), white = await newPage("white");
await black.goto(`${SITE}/`);
await white.goto(`${SITE}/`);
const blackName = (await becomeGuest(black)).me.name, whiteName = (await becomeGuest(white)).me.name;
const { id } = JSON.parse((await api(black, "POST", "/challenges", { size: 9, color: "B" })).text);
await host(black, id);
const { game } = JSON.parse((await api(white, "POST", `/challenges/${id}/accept`)).text);

// ---- While they play ----
{
  const watcher = await newPage("watcher");
  await watcher.goto(profileOf(blackName));
  await watcher.getByRole("heading", { name: "Playing now" }).waitFor();
  const now = await watcher.locator(".games li").innerText();
  check(now.includes("Size 9, as Black, against") && now.includes(whiteName), `the profile shows the game being played: "${now}"`);
  await watcher.getByRole("link", { name: "Watch" }).click();
  await watcher.waitForURL(`${SITE}/game/${game}`);
  check(true, "and Watch opens it");
  await watcher.goto(profileOf(blackName));
  await watcher.getByText("No finished games yet.").waitFor();
  check(true, "a game being played isn't among the finished ones");
}

// ---- Once it's over ----
await black.goto(`${SITE}/game/${game}`);
await white.goto(`${SITE}/game/${game}`);
await black.getByText("Your move").waitFor();
await clickBoard(black, 0.5, 0.5);
await white.getByText("Your move").waitFor();
white.once("dialog", (dialog) => dialog.accept());
await white.getByRole("button", { name: "Resign" }).click();
await black.getByText("won by resignation").waitFor();
check((await black.locator("h1").getByRole("link", { name: whiteName }).count()) === 1, "once the game is over, its players' names link to their profiles");

await black.getByRole("link", { name: blackName }).first().click();
await black.waitForURL(profileOf(blackName));
check(true, "the header's name leads to your own profile");
await black.getByRole("heading", { name: "Record" }).waitFor();
check(JSON.stringify(await rows(black, "Record")) === JSON.stringify([["9", "1", "0", "0"]]), "the winner's record has the win");
const [row] = await rows(black, "Games");
check(row[1] === "9" && row[2] === "Black" && row[3] === whiteName && row[4] === "Won by resignation", `the game is listed: ${row.join(" | ")}`);
check((await black.getByRole("heading", { name: "Playing now" }).count()) === 0, "and no longer as being played");
check((await black.getByRole("link", { name: "Review" }).getAttribute("href")) === `/analysis?game=${game}`, "with a link to review it");

await black.locator("table").getByRole("link", { name: whiteName }).click();
await black.waitForURL(profileOf(whiteName));
await black.getByRole("heading", { name: whiteName }).waitFor();
const [theirs] = await rows(black, "Games");
check(theirs[2] === "White" && theirs[3] === blackName && theirs[4] === "Lost by resignation", "the opponent's name leads to their profile, where it's their loss");
check(JSON.stringify(await rows(black, "Record")) === JSON.stringify([["9", "0", "1", "0"]]), "and their record has it");

// ---- Older games, a page at a time ----
{
  // 31 more games, won by Black at size 13, written straight into the database.
  const quoted = (text) => `'${text.replaceAll("'", "''")}'`;
  execFileSync("psql", ["-d", DB, "-qc", `
    insert into game (black, white, size, komi, base_ms, increment_ms, ended, ended_by, winner)
    select b.id, w.id, 13, 0.04, 600000, 10000, now(), 'resignation', 'B'
    from player b, player w, generate_series(1, 31)
    where b.name = ${quoted(blackName)} and w.name = ${quoted(whiteName)}`]);
  await black.goto(profileOf(blackName));
  await black.getByRole("heading", { name: "Games" }).waitFor();
  check((await rows(black, "Games")).length === 30, "thirty games show at first");
  check(JSON.stringify(await rows(black, "Record")) === JSON.stringify([["9", "1", "0", "0"], ["13", "31", "0", "0"], ["All", "32", "0", "0"]]), "the record has each size, and all of them");
  await black.getByRole("button", { name: "More" }).click();
  await black.waitForFunction(() => document.querySelectorAll("h2 + table tbody tr").length > 30 + 3);
  const all = await rows(black, "Games");
  check(all.length === 32 && all.at(-1)[1] === "9", "More brings the rest, the oldest last");
  check((await black.getByRole("button", { name: "More" }).count()) === 0, "and goes once there are no more");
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
