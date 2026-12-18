// Saving as a review what isn't a game online: moves tried on the analysis board, an SGF file, and
// a game played on one device. Each becomes a private review of the presser's own, with no game:
// nobody else can open it until it's made public, and its tree says everything it shows.

import { SITE, check, clickBoard, done, newPage, pathOf } from "./lib.mjs";

const headingSoon = (page, title) => page.locator("main .panel h2", { hasText: new RegExp(`^${title}$`) }).waitFor();
const dots = (page) => page.locator(".tree .move").count();
/** Waits up to 3 seconds for a page's board to show stones marked dead, and answers how many. */
const deadSoon = async (page) => {
  const dead = () => document.querySelectorAll(".board svg .dead circle").length;
  await page.waitForFunction(dead, null, { timeout: 3000 }).catch(() => {});
  return page.evaluate(dead);
};

/** Plays a stone on the analysis board, and waits for the tree to have it. */
async function place(page, x, y) {
  const before = await dots(page);
  await clickBoard(page, x, y);
  await page.waitForFunction((n) => document.querySelectorAll(".tree .move").length === n, before + 1);
}

/** Presses Save as review, or Review once a game's over, and waits to be on the review it made. */
async function saveAsReview(page, button = "Save as review") {
  await page.getByRole("button", { name: button, exact: true }).first().click();
  await page.waitForURL((url) => url.pathname.startsWith("/review/"));
  return pathOf(page);
}

// ---- Moves tried on an empty board ----
const analyst = await newPage("analyst");
await analyst.goto(`${SITE}/analysis`);
await headingSoon(analyst, "The start");
await place(analyst, 0.3, 0.5);
await place(analyst, 0.7, 0.5);
await place(analyst, 0.3, 0.3);
await analyst.keyboard.press("ArrowUp");
await headingSoon(analyst, "Move 2");
const review = await saveAsReview(analyst);
await headingSoon(analyst, "Move 2");
check(true, "an analysis is saved as a review, which opens on the move it was showing");
await analyst.getByText("Private", { exact: true }).waitFor();
check((await analyst.locator("main h1").innerText()).trim() === "Analysis", "named Analysis, private to its saver");
// The start is a dot of the tree too.
check((await dots(analyst)) === 4, "with every move tried");
check((await analyst.getByRole("link", { name: "← The game" }).count()) === 0, "and no game to go back to");

const other = await newPage("other");
await other.goto(`${SITE}${review}`);
await other.getByText("There's no such review.").waitFor();
check(true, "nobody else can open it");

await analyst.getByRole("button", { name: "Review", exact: true }).click();
await analyst.getByRole("menuitem", { name: "Make public" }).click();
await analyst.getByText("Private", { exact: true }).waitFor({ state: "detached" });
await other.goto(`${SITE}${review}`);
await headingSoon(other, "Move 2");
check((await dots(other)) === 4, "made public, anyone with its link follows it");

const name = JSON.parse(await analyst.evaluate(() => fetch("/api/me").then((r) => r.text()))).name;
await other.goto(`${SITE}/player/${encodeURIComponent(name)}`);
const row = other.locator(".reviews li", { hasText: "Analysis" });
await row.waitFor();
check(!(await row.innerText()).includes("Size"), `and its saver's profile lists it, with no game's size (${(await row.innerText()).replaceAll("\n", " ")})`);

// ---- An SGF file, with its players and the stones its players agreed were dead ----
{
  const page = await newPage("file");
  await page.goto(`${SITE}/analysis`);
  await headingSoon(page, "The start");
  const text = "(;GM[VO]RA[0.05]KM[0.09]PB[Ann]PW[Ben]RE[B+0.5];B[0.2,0.5];W[0.7,0.5];B[];W[]VD[0.7,0.5])";
  await page.locator("input[type=file]").setInputFiles({ name: "ann-ben.sgf", mimeType: "application/x-go-sgf", buffer: Buffer.from(text) });
  await headingSoon(page, "Move 4");
  await saveAsReview(page);
  await headingSoon(page, "Move 4");
  const bar = (await page.locator(".bar").innerText()).replaceAll("\n", " ");
  check(bar.match(/Ann vs Ben/g)?.length === 1 && bar.includes("Ann won by"), `a file's review is named for who played, once, and says how it ended: "${bar}"`);
  check((await deadSoon(page)) === 1, "with the stone they agreed was dead crossed at the end");
}

// ---- A game on one device, once it's over ----
{
  const page = await newPage("local");
  await page.goto(`${SITE}/play/local?size=9`);
  await page.locator(".board.playable").waitFor();
  for (const [x, y] of [[0.5, 0.5], [0.3, 0.3], [0.7, 0.7]]) await clickBoard(page, x, y);
  await page.getByRole("button", { name: "Pass" }).click();
  await page.getByRole("button", { name: "Pass and mark" }).click();
  await page.getByRole("button", { name: "Accept" }).click();
  await saveAsReview(page, "Review");
  await headingSoon(page, "Move 5");
  const bar = (await page.locator(".bar").innerText()).replaceAll("\n", " ");
  check(bar.includes("Game on one device") && /won by|A tie/.test(bar), `a game on one device is saved as a review, at its end: "${bar}"`);
}

await done();
