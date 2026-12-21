// Light or dark: the system's setting at first, then light or dark as chosen in the header's menu,
// kept for the next visit, the boards following the page, and back to the system's.

import { SITE, check, done, newPage, yourMenu } from "./lib.mjs";

/** The page's background, light or dark, by app.css's --page. */
const LIGHT_PAGE = "rgb(245, 245, 242)";
const DARK_PAGE = "rgb(28, 28, 31)";
/** An empty board's colour in the day's look, Slate and sand, and the night's (lib/board/looks.ts). */
const LIGHT_BOARD = "#e8e7e2";
const DARK_BOARD = "#2a2a2e";

const page = await newPage("viewer", { options: { colorScheme: "light" } });
await page.goto(`${SITE}/play/local`);
await page.locator(".board").waitFor();

/** Chooses System, Light or Dark in the header's menu. */
const choose = async (colours) => (await yourMenu(page)).getByRole("radio", { name: colours }).check();
const chosen = async (colours) => (await yourMenu(page)).getByRole("radio", { name: colours }).isChecked();
const background = () => page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor);
/** Turns the system light or dark, and gives the page a moment to hear of it and draw again. */
const systemTurns = async (colorScheme) => {
  await page.emulateMedia({ colorScheme });
  await page.waitForTimeout(200);
};
/** Whether the board is drawn in `color`: the board itself, not the layer over it that captured stones fade in. */
const boardIn = (color) => page.locator(".board svg:not(.removed)").evaluate((svg, color) => svg.innerHTML.includes(color), color);

check(
  (await chosen("System")) && (await background()) === LIGHT_PAGE && (await boardIn(LIGHT_BOARD)),
  "at first, the system's setting: here light, page and board"
);

await choose("Light");
check((await chosen("Light")) && (await background()) === LIGHT_PAGE, "Light chooses light");

await choose("Dark");
check((await background()) === DARK_PAGE && (await boardIn(DARK_BOARD)), "Dark chooses dark, page and board");

await page.reload();
await page.locator(".board").waitFor();
check((await chosen("Dark")) && (await background()) === DARK_PAGE, "the choice is kept for the next visit");

// The choice holds over the system's setting, and going back to the system's follows it again.
await systemTurns("light");
check((await background()) === DARK_PAGE, "a chosen dark stays dark on a light system");
await choose("System");
check((await background()) === LIGHT_PAGE && (await boardIn(LIGHT_BOARD)), "back to the system's: light again");
await systemTurns("dark");
check((await background()) === DARK_PAGE && (await boardIn(DARK_BOARD)), "and it follows the system as it changes");

await done();
