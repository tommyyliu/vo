// Playing online from a phone on the Wi-Fi, against the dev server: a phone-sized page on plain HTTP at
// an address that isn't localhost, which browsers don't treat as secure. A debug build's session cookie
// works there, and nothing the pages need is missing.

import { ELSEWHERE, check, done, person } from "./lib.mjs";

const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
const phone = (name) => person(name, { site: ELSEWHERE, options: PHONE });
const role = async (page) => {
  await page.getByText(/Your move|Waiting for|You're watching/).first().waitFor();
  const shown = await page.locator("body").innerText();
  return shown.includes("You're watching") ? "watching" : shown.includes("Your move") ? "to move" : "waiting";
};

{
  const ann = await phone("ann");
  check((await ann.evaluate(() => window.isSecureContext)) === false, "the page isn't a secure one, as on a phone, and loads without errors");
  const ben = await phone("ben");
  await ann.getByRole("button", { name: "Play online" }).click();
  await ann.getByText("Looking for a size").waitFor();
  const cookie = (await ann.context().cookies()).find((c) => c.name === "vo_session");
  check(cookie && !cookie.secure, "a guest's session cookie is kept over plain HTTP");
  await ben.getByRole("button", { name: "Play online" }).click();
  await ben.waitForURL(/\/game\/\d+$/);
  await ann.waitForURL(ben.url(), { timeout: 5000 });
  const roles = [await role(ann), await role(ben)].sort().join(", ");
  check(roles === "to move, waiting", `quick play puts both phones in the game as its players (${roles})`);
}

{
  const cal = await phone("cal"), dee = await phone("dee");
  await cal.getByRole("button", { name: "Play a friend" }).click();
  await cal.waitForURL(/\/c\//);
  await cal.getByText("Waiting for your friend").waitFor();
  check(!(await cal.getByRole("button", { name: "Copy" }).isVisible()), "the link page hides Copy, since the clipboard needs a secure page");
  await dee.goto(cal.url());
  await dee.getByRole("button", { name: "Accept" }).click();
  await dee.waitForURL(/\/game\/\d+$/);
  await cal.waitForURL(dee.url(), { timeout: 5000 });
  const roles = [await role(cal), await role(dee)].sort().join(", ");
  check(roles === "to move, waiting", `a link accepted on another phone starts the game with both as players (${roles})`);
}

await done();
