// What the end-to-end tests share: the site they test, a browser, and a tally of checks.
//
// Each test file runs as its own process, started by ./run.mjs, which also runs the server the tests
// talk to, on a port and database of its own, so the dev server and its data are left alone. A file
// can be run by hand against a server you started (`node e2e/game.mjs`), with E2E_SITE and E2E_DB
// saying where it is; only ./restart.mjs needs the runner.

import { chromium } from "playwright-core";

/** The site under test, and its database. */
export const SITE = process.env.E2E_SITE ?? "http://localhost:3000";
export const DB = process.env.E2E_DB ?? "vo";
export const PORT = Number(new URL(SITE).port);
/**
 * The site at an address that isn't localhost, as a phone on the Wi-Fi reaches it: plain HTTP, which
 * browsers don't treat as secure there. `vo.test` is mapped to this machine below.
 */
export const ELSEWHERE = `http://vo.test:${PORT}`;

/**
 * The Chrome installed on this machine, so there's no browser to download; or, on a machine without
 * it, the Chrome or Chromium at E2E_CHROME.
 */
export const browser = await chromium.launch({
  ...(process.env.E2E_CHROME ? { executablePath: process.env.E2E_CHROME } : { channel: "chrome" }),
  headless: true,
  args: ["--host-resolver-rules=MAP vo.test 127.0.0.1"],
});

let failures = 0;
const pageErrors = [];

/** Reports one check. */
export function check(ok, what) {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) failures++;
}

/** Closes the browser and reports. The file fails if any check did, or any page threw. */
export async function done() {
  await browser.close();
  for (const error of pageErrors) console.log(`FAIL page error: ${error}`);
  process.exitCode = failures + pageErrors.length > 0 ? 1 : 0;
  // Let go of ./run.mjs, whose channel would otherwise keep this process alive.
  if (process.connected) process.disconnect();
}

/**
 * What says a request is from an address of its own, as Caddy tells the server in production: the
 * server limits what one address may ask for (server/src/limits.rs), and everyone here shares one.
 */
export function fromAnAddress() {
  const part = () => Math.floor(Math.random() * 256);
  return { "x-forwarded-for": `10.${part()}.${part()}.${part()}` };
}

/** A new page: in a browser of its own, unless `context` is given. Its uncaught errors fail the file. */
export async function newPage(name, { options, context } = {}) {
  context ??= await browser.newContext({ viewport: { width: 800, height: 900 }, extraHTTPHeaders: fromAnAddress(), ...options });
  const page = await context.newPage();
  page.on("pageerror", (error) => pageErrors.push(`${name}: ${error.message}`));
  return page;
}

/** Opens the header's menu for you, if it isn't open, and gives back what it opened. */
export async function yourMenu(page) {
  const button = page.getByRole("button", { name: /^You\b/ });
  if ((await button.getAttribute("aria-expanded")) !== "true") await button.click();
  return page.locator(`[id="${await button.getAttribute("aria-controls")}"]`);
}

/** Someone on the Play page. */
export async function person(name, { site = SITE, options, context } = {}) {
  const page = await newPage(name, { options, context });
  await page.goto(`${site}/`);
  await page.getByRole("button", { name: "Play online" }).waitFor();
  return page;
}

export const text = (page) => page.locator("body").innerText();
export const pathOf = (page) => new URL(page.url()).pathname;
export const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** The size slider on a page, on Play or analysis. */
export const sizeSlider = (page) => page.getByRole("slider", { name: "Board size" });

/** The dial a board's size is chosen behind: Game settings on Play, Change the board size on an analysis. */
export const settingsDial = (page) => page.getByRole("button", { name: /^(Game settings|Change the board size)$/ });

/** Picks a board size from behind the settings dial, and closes it again. */
export async function chooseSize(page, size) {
  const dial = settingsDial(page);
  if ((await dial.getAttribute("aria-expanded")) !== "true") await dial.click();
  await sizeSlider(page).fill(String(size));
  await page.keyboard.press("Escape");
}

/** The board size chosen behind the settings dial, as the slider says it. */
export async function sizeOf(page) {
  await settingsDial(page).click();
  const size = await sizeSlider(page).inputValue();
  await page.keyboard.press("Escape");
  return size;
}

/** Picks a board size, and presses Play online. */
export async function play(page, size) {
  await chooseSize(page, size);
  await page.getByRole("button", { name: "Play online" }).click();
}

/** Like `play`, for when nobody fits: waits until the page says it's looking. */
export async function lookFor(page, size) {
  await play(page, size);
  await page.getByText(`Looking for a size ${size} game`).waitFor();
}

/**
 * Whether a page that's looking is still looking a second later, unpaired: how a test sees that a
 * search it expected to pair with has gone.
 */
export async function stillLooking(page) {
  await wait(1000);
  return pathOf(page) === "/" && (await page.getByText(/^Looking for a size/).isVisible());
}

/** Clicks a point of a page's board, given as a share of its width and height. */
export async function clickBoard(page, x, y) {
  const box = await page.locator(".board").boundingBox();
  await page.mouse.move(box.x + x * box.width, box.y + y * box.height);
  await page.mouse.down();
  await page.mouse.up();
}

/** How many stones a page's board shows. */
export const stones = (page) =>
  page.evaluate(
    () =>
      [...document.querySelectorAll(".board svg circle:not([stroke-dasharray])")].filter(
        (circle) => circle.getAttribute("fill") !== "none",
      ).length,
  );

/** Waits up to 3 seconds for a page's board to show `n` stones, and answers how many it shows. */
export async function stonesSoon(page, n) {
  await page
    .waitForFunction(
      (n) =>
        [...document.querySelectorAll(".board svg circle:not([stroke-dasharray])")].filter(
          (circle) => circle.getAttribute("fill") !== "none",
        ).length === n,
      n,
      { timeout: 3000 },
    )
    .catch(() => {});
  return stones(page);
}

/** Calls the API from inside a page, so its cookies go along. */
export const api = (page, method, path, body) =>
  page.evaluate(
    async ({ method, path, body }) => {
      const response = await fetch(`/api${path}`, {
        method,
        headers: body ? { "content-type": "application/json" } : {},
        body: body ? JSON.stringify(body) : undefined,
      });
      return { status: response.status, text: await response.text() };
    },
    { method, path, body },
  );

/** The kind of refusal an API answer names (server/src/errors.rs), or undefined when it's no refusal. */
export const refusal = (answer) => (answer.status >= 400 ? JSON.parse(answer.text).error : undefined);

/** Makes a page's browser a guest, as the site's pages do before anything that needs a player. */
export async function becomeGuest(page) {
  const answer = await api(page, "POST", "/guest");
  return { status: answer.status, me: JSON.parse(answer.text) };
}

/** Has a link's maker wait for their friend on Play: only then can the link be accepted. */
export async function host(page, link) {
  await page.goto(`${SITE}/?link=${link}`);
  await offered(page, link);
}

/** Sends a link from the Play page, which then waits for the friend, and answers the link. */
export async function sendALink(page) {
  await page.getByRole("button", { name: "Send a link" }).click();
  const address = await page.getByRole("textbox", { name: "Link" }).inputValue();
  await offered(page, address.split("/c/")[1]);
  return address;
}

/**
 * Waits until a link can be accepted: its maker's page shows it's waiting as soon as it knows the
 * link, a moment before its socket has offered the link to the server.
 */
async function offered(page, link) {
  await page.getByText("Waiting for your friend").waitFor();
  for (let tries = 0; tries < 50; tries++) {
    if (JSON.parse((await api(page, "GET", `/challenges/${link}`)).text).status === "open") return;
    await page.waitForTimeout(100);
  }
  throw new Error(`link ${link} was never offered`);
}

/** Signs a page's browser up as a new account, with a name of its own, and answers the name. */
export async function signUp(page) {
  const name = `p${Date.now() % 1e9}${Math.floor(Math.random() * 1000)}`;
  const answer = await api(page, "POST", "/signup", { name, email: `${name}@example.com`, password: "a long password" });
  if (answer.status !== 201) throw new Error(`couldn't sign up ${name}: ${answer.text}`);
  return name;
}

/** Who a page's browser plays as. */
export const nameOf = async (page) => JSON.parse((await api(page, "GET", "/me")).text).name;

/**
 * Two players' pages as Black's and White's, in `game`, which they're both playing: sides are drawn
 * when a game starts. Read off the first one's profile, so neither page need be on the game.
 */
export async function bySide(game, one, other) {
  const { name } = JSON.parse((await api(one, "GET", "/me")).text);
  const profile = JSON.parse((await api(one, "GET", `/players/${encodeURIComponent(name)}`)).text);
  const playing = profile.playing.find((summary) => summary.id === Number(game));
  if (!playing) throw new Error(`${name} isn't playing game ${game}`);
  return playing.side === "B" ? [one, other] : [other, one];
}

/** The game a page is on, by the number in its address. */
export const gameOf = (page) => Number(pathOf(page).split("/").at(-1));

/** A game by link between two new guests, with both on the game's page and Black to move. */
export async function guestGame() {
  const maker = await newPage("maker"), friend = await newPage("friend");
  await maker.goto(`${SITE}/`);
  await friend.goto(`${SITE}/`);
  await becomeGuest(maker);
  await becomeGuest(friend);
  const { id } = JSON.parse((await api(maker, "POST", "/challenges", { size: 9 })).text);
  await host(maker, id);
  const { game } = JSON.parse((await api(friend, "POST", `/challenges/${id}/accept`)).text);
  const [black, white] = await bySide(game, maker, friend);
  await black.goto(`${SITE}/game/${game}`);
  await white.goto(`${SITE}/game/${game}`);
  await black.getByText("Your move").waitFor();
  return { black, white, game, blackName: await nameOf(black), whiteName: await nameOf(white) };
}


/**
 * A rated game between two new accounts, found online on the ladder's size, 12, with both on the
 * game's page and Black to move.
 */
export async function accountGame() {
  const one = await person("one"), other = await person("other");
  await signUp(one);
  await signUp(other);
  // Reloaded, so each Play page knows it's an account's and offers a rated game, its default.
  await one.reload();
  await other.reload();
  await lookFor(one, 12);
  await play(other, 12);
  await other.waitForURL(/\/game\/\d+$/);
  await one.waitForURL(other.url());
  const [black, white] = await bySide(gameOf(other), one, other);
  await black.getByText("Your move").waitFor();
  return { black, white, blackName: await nameOf(black), whiteName: await nameOf(white) };
}

/**
 * Asks ./run.mjs to restart the server, and waits until it's back up. `env` is set for the server
 * from then until it's next restarted, such as a debug build's VO_MARKING_SECONDS.
 */
export function restartServer(env = {}) {
  if (!process.send) throw new Error("only ./run.mjs can restart the server");
  const back = new Promise((resolve) => {
    const heard = (message) => {
      if (message.type !== "restarted") return;
      // A listener here would keep this process alive after it's done.
      process.off("message", heard);
      resolve();
    };
    process.on("message", heard);
  });
  process.send({ type: "restart", env });
  return back;
}
