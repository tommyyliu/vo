// A player who leaves a game: the other is told they've gone, and that they're back if they
// return; once they've been gone 30 seconds, the one still there may claim the win, which the
// loser's profile then counts.

import { SITE, api, check, clickBoard, done, guestGame } from "./lib.mjs";

const { black, white, game, whiteName } = await guestGame();
await clickBoard(black, 0.5, 0.5);
await white.getByText("Your move").waitFor();
await clickBoard(white, 0.3, 0.3);
await black.getByText("Your move").waitFor();

// ---- Leaving, and coming back ----
const context = white.context();
await white.close();
await black.getByText(`${whiteName} has left the game.`).waitFor({ timeout: 10_000 });
check(true, "the player still there is told the other has left");
const back = await context.newPage();
await back.goto(`${SITE}/game/${game}`);
await back.getByText("Waiting for").waitFor();
await black.getByText("has left the game").waitFor({ state: "detached" });
check(true, "and that they're back when they return");

// ---- Gone 30 seconds ----
await back.close();
const left = Date.now();
await black.getByText(`${whiteName} has left the game.`).waitFor({ timeout: 10_000 });
check((await black.getByRole("button", { name: "Claim the win" }).count()) === 0, "the win can't be claimed at once");
await black.getByRole("button", { name: "Claim the win" }).waitFor({ timeout: 40_000 });
const waited = (Date.now() - left) / 1000;
check(waited >= 29 && waited <= 33, `after 30 seconds, it can (${waited.toFixed(1)} s)`);
await black.getByRole("button", { name: "Claim the win" }).click();
await black.getByText("Left", { exact: true }).waitFor();
check(true, "claiming it wins the game by abandonment, and the seat of the one who left says so");

const profile = JSON.parse((await api(black, "GET", `/players/${encodeURIComponent(whiteName)}`)).text);
const lost = profile.games.find((g) => g.id === game);
check(lost?.result.endedBy === "abandonment" && lost.result.winner === "B" && profile.record[0].lost === 1, "and it counts as the leaver's loss");

await done();
