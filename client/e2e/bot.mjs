// A game against the bot, with its real files and its real search: started from the Play page, a
// move each, both taken back together, and resigned. Easy, the quickest level, searches at most
// 4 seconds a move; the first move waits on loading its 40 MB too.

import { SITE, check, clickBoard, done, person, stones } from "./lib.mjs";

/** How long the bot may take to move: loading it, and a search on a slow machine without a GPU. */
const PATIENCE = 120_000;

const play = await person("player");
await play.getByLabel("13", { exact: true }).check();
await play.getByRole("link", { name: "Easy" }).click();
await play.waitForURL(`${SITE}/play/bot?level=easy&size=13`);
await play.locator(".board").waitFor();
const current = await play.getByRole("navigation", { name: "Pages" }).locator("[aria-current=page]").innerText();
check(current === "Play", `the header counts it as one of Play's pages: "${current}"`);
check((await play.locator(".table").innerText()).includes("Size 13 · Against the bot"), "it's the size and the game the Play page chose");

const bot = play.locator('section[aria-label$=": Easy bot"]');
const you = play.locator(".seat.lit");
// The sides are drawn at random: with White, you wait for the bot's first move.
await you.waitFor({ timeout: PATIENCE });
const side = await you.getAttribute("aria-label");
const first = await stones(play);
check(side === "Black: You" ? first === 0 : side === "White: You" && first === 1, `your move, as ${side}, with ${first} stones down`);

await clickBoard(play, 0.3, 0.6);
// Thinking, or still loading when your move as Black came first.
const doing = await bot.locator(".call").innerText();
check(doing === "Thinking…" || doing.startsWith("Loading"), `the bot's seat says it's on your move: "${doing}"`);
await you.waitFor({ timeout: PATIENCE });
check((await stones(play)) === first + 2, "and answers it with a stone");

await play.getByRole("button", { name: "Undo" }).click();
check((await stones(play)) === first && (await you.count()) === 1, "Undo takes back the bot's answer and your move with it");

play.on("dialog", (dialog) => dialog.accept());
await play.getByRole("button", { name: "Resign" }).click();
const news = await play.locator(".news").innerText();
check(news.includes("The bot won by resignation.") && (await play.getByRole("button", { name: "New game" }).count()) === 1, `resigning ends it: "${news}"`);

await done();
