// Marking dead stones, where it takes time or another page: Watch showing the marks, a player who
// leaves during marking having the win claimed, and marking running out, which resumes play. The
// rest of marking, its taps, accepts and refusals, is in ./game.mjs. Running out is seen with a
// server restarted to give marking a few seconds (VO_MARKING_SECONDS, which a debug build reads),
// then restarted as it was.

import { SITE, check, clickBoard, done, guestGame, newPage, restartServer, stones } from "./lib.mjs";

/** How many stones marked dead a page shows, faded and crossed, within the element `within`. */
const deadIn = (page, within) =>
  page.evaluate((within) => document.querySelectorAll(`${within} svg circle[opacity]`).length, within);

/** A game between two guests, a stone each, then both passed: it's being marked. */
async function marking() {
  const game = await guestGame();
  const { black, white } = game;
  await clickBoard(black, 0.5, 0.5);
  await white.getByText("Your move").waitFor();
  await clickBoard(white, 0.3, 0.3);
  await black.getByText("Your move").waitFor();
  await black.getByRole("button", { name: "Pass" }).click();
  await white.getByRole("button", { name: "Pass and mark" }).click();
  await black.getByRole("button", { name: "Resume play" }).waitFor({ timeout: 3000 });
  await white.getByRole("button", { name: "Resume play" }).waitFor({ timeout: 3000 });
  return game;
}

// ---- Watch shows the marks: on a game being marked, and on one that ended with stones agreed dead ----
{
  const { black, white, game } = await marking();
  await clickBoard(black, 0.3, 0.3);
  await white.waitForFunction(() => document.querySelectorAll(".board svg circle[opacity]").length > 0, null, { timeout: 3000 });
  const watcher = await newPage("watcher");
  const card = `a[href="/game/${game}"]`;
  await watcher.goto(`${SITE}/watch`);
  await watcher.locator(`${card} svg circle`).first().waitFor({ timeout: 5000 });
  check((await deadIn(watcher, card)) === 1, "Watch shows a game being marked with its marks crossed");

  await white.getByRole("button", { name: "Accept", exact: true }).click();
  await black.getByRole("button", { name: "Accept", exact: true }).click();
  await black.locator(".seat .result").first().waitFor({ timeout: 3000 });
  await watcher.goto(`${SITE}/watch`);
  await watcher.locator(`.finished ${card} svg circle`).first().waitFor({ timeout: 5000 });
  check((await deadIn(watcher, `.finished ${card}`)) === 1, "and lists it finished, with the stone agreed dead crossed");
}

// ---- A player who leaves while marking can have the win claimed ----
{
  const { black, white, whiteName } = await marking();
  await white.close();
  await black.getByText(`${whiteName} has left the game.`).waitFor({ timeout: 10_000 });
  check(true, "the player still there is told the other has left, while marking");
  await black.getByRole("button", { name: "Claim the win" }).waitFor({ timeout: 40_000 });
  check((await black.getByText("Both passed.").count()) === 1, "after 30 seconds they may claim the win, marking still going on");
  await black.getByRole("button", { name: "Claim the win" }).click();
  await black.locator(".seat .result").first().waitFor({ timeout: 3000 });
  const results = (await black.locator(".seat .result").allInnerTexts()).sort().join(" | ");
  check(/Won/.test(results), `claiming wins the game: "${results}"`);
}

// ---- Marking running out resumes play ----
await restartServer({ VO_MARKING_SECONDS: "4" });
{
  const { black, white } = await marking();
  check((await black.getByText(/0:0[1-4] left/).count()) === 1, "marking counts down from its few seconds");
  await black.getByText("Your move").waitFor({ timeout: 8000 });
  check(true, "once it runs out without agreement, play resumes: Black, who passed first, is to move");
  check((await stones(black)) === 2 && (await stones(white)) === 2, "with both passes taken back, and the stones as they were");
  check((await black.getByRole("button", { name: "Resume play" }).count()) === 0, "and marking's buttons gone");
}
await restartServer();

await done();
