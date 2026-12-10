// The header: one row on any screen down to 320 pixels, its button your cells alone on a phone; its
// menu closing on Escape, on a press outside it and on going to another page; and the name this
// browser last played as shown before the server says who it is.

import { SITE, becomeGuest, check, done, newPage, yourMenu } from "./lib.mjs";

const button = (page) => page.getByRole("button", { name: /^You\b/ });
const isOpen = async (page) => (await button(page).getAttribute("aria-expanded")) === "true";

// ---- One row, on the narrowest phone and a common one ----
for (const width of [320, 375]) {
  const page = await newPage(`${width} wide`, { options: { viewport: { width, height: 700 } } });
  await page.goto(`${SITE}/`);
  await becomeGuest(page);
  await page.reload();
  await page.getByRole("button", { name: /^You: / }).waitFor();
  const fits = await page.evaluate(() => {
    const header = document.querySelector("header");
    const right = Math.max(...[...header.querySelectorAll("a, button")].map((e) => e.getBoundingClientRect().right));
    // On one row, the logo, the pages and the button share a middle.
    const middles = [...header.querySelectorAll(".home, nav, .you")].map((e) => {
      const { top, bottom } = e.getBoundingClientRect();
      return (top + bottom) / 2;
    });
    const oneRow = Math.max(...middles) - Math.min(...middles) < 4;
    return document.documentElement.scrollWidth <= innerWidth && right <= innerWidth && oneRow;
  });
  check(fits, `at ${width} pixels the header is one row, inside the screen`);
  check(!(await button(page).locator(".name").isVisible()), `and the button is your cells alone`);
  await page.context().close();
}

// ---- The menu closes ----
{
  const page = await newPage("closer");
  await page.goto(`${SITE}/`);
  await becomeGuest(page);
  await page.reload();
  await page.getByRole("button", { name: /^You: / }).waitFor();

  await yourMenu(page);
  await page.keyboard.press("Escape");
  check(
    !(await isOpen(page)) && (await button(page).evaluate((b) => b === document.activeElement)),
    "Escape closes the menu, and the button has the focus again",
  );

  const menu = await yourMenu(page);
  await menu.getByRole("radio", { name: "Dark" }).check();
  check(await isOpen(page), "choosing colours leaves it open");
  await page.locator("main").click({ position: { x: 5, y: 5 } });
  check(!(await isOpen(page)), "a press outside it closes it");

  await yourMenu(page);
  await page.getByRole("navigation", { name: "Pages" }).getByRole("link", { name: "Watch" }).click();
  await page.waitForURL(`${SITE}/watch`);
  check(!(await isOpen(page)), "going to another page closes it");
}

// ---- Nobody yet: a circle, as round under the pointer ----
{
  const page = await newPage("nobody");
  await page.goto(`${SITE}/`);
  const nobody = page.getByRole("button", { name: "You", exact: true });
  await nobody.hover();
  const box = await nobody.boundingBox();
  check(box !== null && Math.abs(box.width - box.height) < 1, `with no name, the button is a circle (${box?.width} by ${box?.height})`);
}

// ---- Your cells and name lead to your profile ----
{
  const page = await newPage("visitor");
  await page.goto(`${SITE}/`);
  const { me } = await becomeGuest(page);
  await page.reload();
  const menu = await yourMenu(page);
  await menu.locator(".banner svg").first().click();
  await page.waitForURL(`${SITE}/player/${encodeURIComponent(me.name)}`);
  check(!(await isOpen(page)), "pressing your cells in the menu opens your profile, and closes the menu");
}

// ---- The name, before the server says ----
{
  const page = await newPage("returning");
  await page.goto(`${SITE}/`);
  const { me } = await becomeGuest(page);
  await page.reload();
  await page.getByRole("button", { name: `You: ${me.name}` }).waitFor();

  // The server takes its time to say who this is: the button shows the name all the same.
  let answer;
  const answered = new Promise((resolve) => (answer = resolve));
  await page.route("**/api/me", async (route) => {
    await answered;
    await route.continue();
  });
  await page.reload();
  const shown = await page.getByRole("button", { name: `You: ${me.name}` }).waitFor({ timeout: 3000 }).then(() => true, () => false);
  check(shown, "the name this browser last played as shows before the server says who it is");
  const late = page.waitForResponse("**/api/me");
  answer();
  await late;
}

// ---- A server restarting isn't signing out ----
{
  const page = await newPage("restarting");
  await page.goto(`${SITE}/`);
  const { me } = await becomeGuest(page);
  await page.reload();
  await page.getByRole("button", { name: `You: ${me.name}` }).waitFor();

  // The proxy's answer while the server restarts, then the server again.
  let failing = true;
  await page.route("**/api/me", (route) => (failing ? route.fulfill({ status: 502, body: "Bad Gateway" }) : route.continue()));
  await page.reload();
  await page.waitForResponse("**/api/me");
  await page.waitForTimeout(300);
  check((await page.getByRole("button", { name: `You: ${me.name}` }).count()) === 1, "a page loaded while the server restarts keeps who you are");
  failing = false;
  const asked = await page.waitForResponse((r) => r.url().endsWith("/api/me") && r.status() === 200, { timeout: 5000 }).then(() => true, () => false);
  check(asked, "and asks again once it's back");
}

await done();
