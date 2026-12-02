// A game's chat: while the game goes on, the players talk between themselves and the watchers
// among themselves, neither reading the other's; once it's over, everyone sees everything, and
// anyone may still talk. Someone watching with no name yet joins the chat as a guest. What's said
// is kept: a reload shows it again.

import { SITE, check, done, guestGame, newPage } from "./lib.mjs";

const { black, white, game } = await guestGame();
const watcher = await newPage("watcher");
await watcher.goto(`${SITE}/game/${game}`);
await watcher.getByText("You're watching.").waitFor();

/** The chat's messages on a page, as its text. */
const chatOf = (page) => page.locator(".chat ol").innerText().catch(() => "");
async function say(page, text) {
  await page.getByLabel("Message").fill(text);
  await page.getByRole("button", { name: "Send" }).click();
}

// ---- While the game goes on ----
await say(black, "good luck");
await white.locator(".chat li", { hasText: "good luck" }).waitFor();
check(true, "a player's message reaches the other player");

await watcher.getByRole("button", { name: "Join the chat as a guest" }).click();
await say(watcher, "nice opening");
await watcher.locator(".chat li", { hasText: "nice opening" }).waitFor();
check(!(await chatOf(watcher)).includes("good luck"), "a watcher, who joins the chat as a guest, doesn't see the players' chat");
check(!(await chatOf(black)).includes("nice opening"), "nor do the players see the watchers'");

await white.reload();
await white.locator(".chat li", { hasText: "good luck" }).waitFor();
check(true, "what's said is kept: a reload shows it again");

// ---- Once it's over ----
white.once("dialog", (dialog) => dialog.accept());
await white.getByRole("button", { name: "Resign" }).click();
await black.locator(".chat li", { hasText: "nice opening" }).waitFor();
await watcher.locator(".chat li", { hasText: "good luck" }).waitFor();
check(true, "once the game is over, everyone sees everything");
await say(watcher, "well played");
await black.locator(".chat li", { hasText: "well played" }).waitFor();
check(true, "and anyone may still talk, all together");

await done();
