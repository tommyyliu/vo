// The lessons: from the header to the rules, every step played through, a wrong move in each that
// plays, and the way on from the last; and a step on a phone, inside the screen.

import { SITE, check, clickBoard, done, newPage, stonesSoon, text } from "./lib.mjs";

/** The line saying how the step went, once it says anything. */
const said = async (page, pattern) => {
  await page.getByRole("status").filter({ hasText: pattern }).first().waitFor({ timeout: 3000 }).catch(() => {});
  return text(page);
};
/** Where the black pair's ring is open, on steps 3 and 4. */
const RING_OPENING = [0.5, 0.5];

const page = await newPage("learner", { options: { viewport: { width: 1280, height: 860 } } });

// ---- To the rules ----
await page.goto(`${SITE}/`);
await page.getByRole("navigation", { name: "Pages" }).getByRole("link", { name: "Lessons" }).click();
await page.waitForURL(`${SITE}/lessons`);
check((await text(page)).includes("Coming soon"), "the lessons: the rules, and more to come");
await page.getByRole("link", { name: /^Rules/ }).click();
await page.waitForURL(`${SITE}/lessons/rules/1`);
await page.locator(".board").waitFor();
const current = await page.getByRole("navigation", { name: "Pages" }).locator("[aria-current=page]").innerText();
check(current === "Lessons", `the header counts the step as Lessons': "${current}"`);

// ---- 1. Land ----
await clickBoard(page, 0.9, 0.1);
check(/White holds \d/.test(await said(page, /White holds/)), "1: a stone in a corner holds less than half");
await page.getByRole("button", { name: "Try again" }).click();
check((await stonesSoon(page, 1)) === 1, "1: Try again takes it back");
await clickBoard(page, 0.48, 0.56);
check((await said(page, /White holds 5/)).includes("✓"), "1: a stone beside Black's holds more than half");
await page.getByRole("link", { name: "Next: Groups" }).click();
await page.waitForURL(`${SITE}/lessons/rules/2`);

// ---- 2. Groups ----
await page.locator(".board").waitFor();
await clickBoard(page, 0.5, 0.5);
check((await said(page, /One stone did both/)).includes("One stone did both."), "2: a stone between them splits and joins");
await page.getByRole("link", { name: "Next: A way out" }).click();
await page.waitForURL(`${SITE}/lessons/rules/3`);

// ---- 3. A way out ----
await page.locator(".board").waitFor();
await clickBoard(page, 0.1, 0.1);
check((await said(page, /shut them in/)).includes("White shut them in."), "3: elsewhere, White answers in the opening and takes them");
await page.getByRole("button", { name: "Try again" }).click();
await clickBoard(page, ...RING_OPENING);
check((await said(page, /Out, and joined/)).includes("Out, and joined to their friends."), "3: in the opening, they get out");
await page.getByRole("link", { name: "Next: Capturing" }).click();
await page.waitForURL(`${SITE}/lessons/rules/4`);

// ---- 4. Capturing ----
await page.locator(".board").waitFor();
await clickBoard(page, ...RING_OPENING);
check((await said(page, /Shut in/)).includes("Shut in, and both taken."), "4: White in the opening takes both");
await page.getByRole("link", { name: "Next: The end" }).click();
await page.waitForURL(`${SITE}/lessons/rules/5`);

// ---- 5. The end ----
await page.locator(".board").waitFor();
await page.getByRole("button", { name: "Pass" }).click();
check((await said(page, /Black wins/)).includes("Black wins by 1.2%."), "5: passing at once loses");
await page.getByRole("button", { name: "Try again" }).click();
// One of Black's eyes: a white stone there would be taken at once.
await clickBoard(page, 0.165, 0.796);
check((await said(page, /taken straight back/)).includes("taken straight back"), "5: a stone in Black's eye is refused");
await clickBoard(page, 0.55, 0.53);
check((await said(page, /Black passed/)).includes("Black passed."), "5: in the opening on the front, and Black passes");
await page.getByRole("button", { name: "Pass" }).click();
check((await said(page, /White wins/)).includes("White wins by"), "5: and White's pass ends it, won");
check(
  (await page.getByRole("link", { name: "Play the bot" }).getAttribute("href")) === "/play/bot?size=9",
  "the last step leads to a game with the bot",
);

// ---- A step by its address, on a phone ----
{
  const phone = await newPage("phone", { options: { viewport: { width: 375, height: 700 } } });
  await phone.goto(`${SITE}/lessons/rules/3`);
  await phone.locator(".board").waitFor();
  const fits = await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  check(fits, "a step on a phone fits the screen's width");
}

await done();
