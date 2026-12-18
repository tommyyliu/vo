// Games against the bot, with its real files and its real search: started from the Play page at a
// size, a move each, both taken back together, resigned, gone over and started again; the bot
// moving first for a person with White; and the Play page's bot line making way for a search.
// Easy, the quickest level, searches at most 4 seconds a move, Normal 8; the first move waits on
// loading the bot's 40 MB too.

import { SITE, check, clickBoard, done, chooseSize, lookFor, person, stones } from "./lib.mjs";

/** How long the bot may take to move: loading it, and a search on a slow machine without a GPU. */
const PATIENCE = 120_000;

/**
 * Waits for the bot to answer, and whether it did as it may: with a stone, so the board has one more
 * than `before`, or with a pass.
 */
async function answered(page, before) {
  await page.locator(".seat.lit").waitFor({ timeout: PATIENCE });
  return (await stones(page)) === before + 1 || (await page.locator(".news").innerText()).includes("The bot passed.");
}

// ---- With Black, from the Play page ----
{
  const play = await person("black");
  await chooseSize(play, 13);
  await play.getByRole("link", { name: "Easy", exact: true }).click();
  await play.waitForURL(`${SITE}/play/bot?level=easy&size=13`);
  await play.locator(".board").waitFor();
  const current = await play.getByRole("navigation", { name: "Pages" }).locator("[aria-current=page]").innerText();
  check(current === "Play", `the header counts it as one of Play's pages: "${current}"`);
  check((await play.locator(".table").innerText()).includes("Size 13 · Against the bot"), "it's the size the Play page chose");
  // The side is drawn. The address can fix it, as here, so this game goes the same way every time.
  await play.goto(`${SITE}/play/bot?level=easy&size=13&side=B`);

  const you = play.locator(".seat.lit");
  const undo = play.getByRole("button", { name: "Undo" });
  await you.waitFor();
  check((await you.getAttribute("aria-label")) === "Black: You" && (await stones(play)) === 0, "you have Black, as the address asks, and the first move");
  check(await undo.isDisabled(), "with nothing to take back");

  await clickBoard(play, 0.3, 0.6);
  // Thinking, or still loading: your move may come before the bot has its files.
  const doing = await play.locator('section[aria-label="White: Easy bot"] .call').innerText();
  check(doing === "Thinking…" || doing.startsWith("Loading"), `the bot's seat says it's on your move: "${doing}"`);
  check(await answered(play, 1), "and the bot answers it");

  await undo.click();
  check((await stones(play)) === 0 && (await you.count()) === 1 && (await undo.isDisabled()), "Undo takes back the bot's answer and your move with it");

  // A move each again, to go over once it's over.
  await clickBoard(play, 0.3, 0.6);
  await answered(play, 1);
  const atEnd = await stones(play);
  play.on("dialog", (dialog) => dialog.accept());
  await play.getByRole("button", { name: "Resign" }).click();
  const news = await play.locator(".news").innerText();
  check(news.includes("The bot won by resignation."), `resigning ends it: "${news}"`);
  check(news.includes("Move 2 of 2"), `and the page is its record, at its end: "${news}"`);
  await play.keyboard.press("ArrowLeft");
  check((await stones(play)) === 1 && (await play.locator(".news").innerText()).includes("Move 1 of 2"), "the arrow keys step back through it");
  await play.keyboard.press("Home");
  check((await stones(play)) === 0 && (await play.locator(".news").innerText()).includes("The start"), "Home goes to the start");
  await play.keyboard.press("End");
  check((await stones(play)) === atEnd, "and End back to the end");
  await play.getByRole("button", { name: "New game" }).click();
  check(
    (await stones(play)) === 0 && (await you.getAttribute("aria-label")) === "Black: You" && (await undo.isDisabled()),
    "New game starts again, on the same side",
  );
}

// ---- With White, at a level that isn't one, on a board between the usual sizes ----
{
  const play = await person("white");
  await play.goto(`${SITE}/play/bot?level=expert&size=11&side=W`);
  await play.locator('section[aria-label="Black: Normal bot"]').waitFor();
  check(true, "a level that isn't one falls back to Normal");
  check((await play.locator(".table").innerText()).includes("Size 11 · Against the bot"), "and any size between 9 and 19 will do");
  check(await answered(play, 0), "the bot, with Black, makes the first move itself");
  check((await play.locator(".seat.lit").getAttribute("aria-label")) === "White: You", "and then it's yours");

  // Over, Review keeps it as a review, its player named in it, and goes there.
  play.on("dialog", (dialog) => dialog.accept());
  await play.getByRole("button", { name: "Resign" }).click();
  await play.getByRole("button", { name: "Review", exact: true }).click();
  await play.waitForURL((url) => url.pathname.startsWith("/review/"));
  await play.getByText("Private", { exact: true }).waitFor();
  const bar = (await play.locator(".bar").innerText()).replaceAll("\n", " ");
  check(/^The bot vs .+/.test((await play.locator("main h1").innerText()).trim()) && bar.includes("The bot won by resignation"), `a game against the bot is saved as a private review: "${bar}"`);
}

// ---- The Play page's bot line gives way to a search ----
{
  const play = await person("searcher");
  const line = play.getByText("Play a bot", { exact: true });
  check(await line.isVisible(), "the Play page offers the bot");
  await lookFor(play, 19);
  check(!(await line.isVisible()), "and hides it while it looks for a game online");
  await play.getByRole("button", { name: "Cancel" }).click();
  await line.waitFor();
  check(true, "showing it again once the search is cancelled");
}

await done();
