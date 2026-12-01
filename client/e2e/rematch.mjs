// A rematch once a game is over: asked for and declined, asked for and taken back, then asked for
// and agreed to, which takes both players to a new game with the colours swapped. Reopening the
// old game then shows the way to the new one, rather than going there.

import { SITE, check, clickBoard, done, guestGame, newPage, pathOf } from "./lib.mjs";

const { black, white, game, blackName, whiteName } = await guestGame();
await clickBoard(black, 0.5, 0.5);
await white.getByText("Your move").waitFor();
white.once("dialog", (dialog) => dialog.accept());
await white.getByRole("button", { name: "Resign" }).click();
await black.getByText("won by resignation").waitFor();

const watcher = await newPage("watcher");
await watcher.goto(`${SITE}/game/${game}`);
await watcher.getByText("won by resignation").waitFor();
check((await watcher.getByRole("button", { name: "Rematch" }).count()) === 0, "a watcher can't ask for a rematch");

// ---- Declined ----
await black.getByRole("button", { name: "Rematch" }).click();
await black.getByText(`Waiting for ${whiteName} to answer.`).waitFor();
await white.getByText(`${blackName} asks for a rematch.`).waitFor();
check(true, "asking for a rematch shows the other player Accept and Decline");
await white.getByRole("button", { name: "Decline" }).click();
await black.getByRole("button", { name: "Rematch" }).waitFor();
check((await black.getByText("Waiting for").count()) === 0, "declined, the asker can ask again");

// ---- Taken back ----
await white.getByRole("button", { name: "Rematch" }).click();
await black.getByText(`${whiteName} asks for a rematch.`).waitFor();
await white.getByRole("button", { name: "Cancel" }).click();
await black.getByRole("button", { name: "Rematch" }).waitFor();
check((await black.getByText("asks for a rematch").count()) === 0, "the asker can take it back");

// ---- Agreed ----
await white.getByRole("button", { name: "Rematch" }).click();
await black.getByRole("button", { name: "Accept" }).click();
await black.waitForURL((url) => /^\/game\/\d+$/.test(url.pathname) && url.pathname !== `/game/${game}`);
await white.waitForURL(black.url());
const rematch = Number(pathOf(black).split("/").at(-1));
check(true, `agreeing takes both players to the rematch, game ${rematch}`);
await white.getByText("Your move").waitFor();
// The page keeps "(you)" with the name by a no-break space.
const blacksLine = (await black.locator(".game-status p").nth(1).innerText()).replaceAll("\u00a0", " ");
check(blacksLine.includes(`White: ${blackName} (you)`), `with the colours swapped: "${blacksLine}"`);
await watcher.getByText("They're playing again.").waitFor();
check((await watcher.locator(".game-status").getByRole("link", { name: "Watch" }).getAttribute("href")) === `/game/${rematch}`, "a watcher of the old game is shown the way to the new one");

await black.goto(`${SITE}/game/${game}`);
await black.getByText("You played again.").waitFor();
check(pathOf(black) === `/game/${game}` && (await black.getByRole("link", { name: "The rematch" }).getAttribute("href")) === `/game/${rematch}`, "the old game, reopened, links to the rematch and stays put");

await done();
