// Light or dark: the system's setting at first, then the header's button stepping through light,
// dark and back to the system's, kept for the next visit, the boards following the page.

import { SITE, check, done, newPage } from "./lib.mjs";

/** The page's background, light or dark, by app.css's --page. */
const LIGHT_PAGE = "rgb(245, 245, 242)";
const DARK_PAGE = "rgb(13, 16, 22)";
/** An empty board's colour in the day's look, Slate and sand, and the night's (lib/board/looks.ts). */
const LIGHT_BOARD = "#e8e7e2";
const DARK_BOARD = "#1a1f29";

const page = await newPage("viewer", { options: { colorScheme: "light" } });
await page.goto(`${SITE}/play/local`);
await page.locator(".board").waitFor();

const button = page.getByRole("button", { name: /^Colours:/ });
const background = () => page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor);
/** Turns the system light or dark, and gives the page a moment to hear of it and draw again. */
const systemTurns = async (colorScheme) => {
  await page.emulateMedia({ colorScheme });
  await page.waitForTimeout(200);
};
const boardIn = (color) => page.locator(".board svg").evaluate((svg, color) => svg.innerHTML.includes(color), color);

check(
  (await button.getAttribute("aria-label")) === "Colours: as the system. Press for light." &&
    (await background()) === LIGHT_PAGE &&
    (await boardIn(LIGHT_BOARD)),
  "at first, the system's setting: here light, page and board"
);

await button.click();
check((await button.getAttribute("aria-label")) === "Colours: light. Press for dark." && (await background()) === LIGHT_PAGE, "a press chooses light");

await button.click();
check((await background()) === DARK_PAGE && (await boardIn(DARK_BOARD)), "the next chooses dark, page and board");

await page.reload();
await page.locator(".board").waitFor();
check(
  (await button.getAttribute("aria-label")) === "Colours: dark. Press for as the system." && (await background()) === DARK_PAGE,
  "the choice is kept for the next visit"
);

// The choice holds over the system's setting, and going back to the system's follows it again.
await systemTurns("light");
check((await background()) === DARK_PAGE, "a chosen dark stays dark on a light system");
await button.click();
check((await background()) === LIGHT_PAGE && (await boardIn(LIGHT_BOARD)), "back to the system's: light again");
await systemTurns("dark");
check((await background()) === DARK_PAGE && (await boardIn(DARK_BOARD)), "and it follows the system as it changes");

await done();
