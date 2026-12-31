// Two people at one screen, on /play/local: playing, taking back and passing, the board size from the
// Play page, and how fingers, pens and mice aim and play.

import { readFileSync } from "node:fs";
import { SITE, check, chooseSize, done, newPage, person, stones, yourMenu } from "./lib.mjs";

/** How far above a finger a held or sliding touch aims, in pixels. */
const LIFT = 44;
const near = (p, q, tolerance = 1e-3) => !!p && !!q && Math.abs(p.x - q.x) < tolerance && Math.abs(p.y - q.y) < tolerance;
const show = (p) => (p ? `(${p.x.toFixed(3)}, ${p.y.toFixed(3)})` : "none");

// ---- A game, played and passed ----
{
  const play = await person("player");
  await play.getByRole("link", { name: "Same device" }).click();
  await play.waitForURL(/\/play\/local/);
  await play.locator(".board").waitFor();
  const current = await play.getByRole("navigation", { name: "Pages" }).locator("[aria-current=page]").innerText();
  check(current === "Play", `the header counts it as one of Play's pages: "${current}"`);
  /** The side to play, as its lit seat names it. */
  const toPlay = () => play.locator(".seat.lit").getAttribute("aria-label");
  const news = () => play.locator(".news").innerText();
  const undo = play.getByRole("button", { name: "Undo" });
  check((await toPlay()) === "Black" && (await undo.isDisabled()), "a new game: Black to play, with nothing to take back");

  const box = await play.locator(".board").boundingBox();
  const at = (x, y) => [box.x + x * box.width, box.y + y * box.height];
  await play.mouse.move(...at(0.5, 0.5));
  await play.waitForTimeout(100);
  check((await play.locator(".board svg circle[stroke-dasharray]").count()) > 0, "hovering the board shows where the stone would go");
  for (const [x, y] of [[0.5, 0.5], [0.3, 0.3], [0.7, 0.7]]) {
    await play.mouse.move(...at(x, y));
    await play.mouse.click(...at(x, y));
  }
  await play.waitForTimeout(100);
  check((await toPlay()) === "White", "three moves later, it's White's turn");

  await play.mouse.move(0, 0);
  await undo.click();
  check((await stones(play)) === 2 && (await toPlay()) === "Black", "Undo takes back the last move");

  await play.getByRole("button", { name: "Pass" }).click();
  check((await news()).includes("Black passed."), `Black's pass is noted: "${await news()}"`);
  await play.getByRole("button", { name: "Pass and mark" }).click();
  check((await news()).includes("Both passed."), `two passes stop play to mark dead stones: "${await news()}"`);
  check((await undo.count()) === 0, "nothing can be taken back while marking");
  await play.getByRole("button", { name: "Resume play" }).click();
  check((await toPlay()) === "Black" && (await stones(play)) === 2, "Resume play takes back both passes");
  await play.getByRole("button", { name: "Pass" }).click();
  await play.getByRole("button", { name: "Pass and mark" }).click();
  await play.mouse.click(...at(0.3, 0.3));
  await play.waitForTimeout(100);
  check((await play.locator(".board svg .dead circle").count()) > 0, "pressing a stone marks its group dead");
  await play.getByRole("button", { name: "Accept" }).click();
  check(/won by|A tie/.test(await news()) && (await play.locator(".board.playable").count()) === 0, `one Accept ends it, and the board takes no more: "${await news()}"`);
  check((await play.locator(".board svg .dead circle").count()) > 0, "the stones agreed dead stay crossed");
  check(/Move 4 of 4/.test(await news()), `and the page is its record, at its end: "${await news()}"`);
  await play.keyboard.press("ArrowLeft");
  await play.keyboard.press("ArrowLeft");
  await play.keyboard.press("ArrowLeft");
  check(/Move 1 of 4/.test(await news()) && (await stones(play)) === 1 && (await play.locator(".board svg .dead circle").count()) === 0, "stepped back, it shows the board then, with nothing crossed");
  await play.keyboard.press("End");
  const [saved] = await Promise.all([play.waitForEvent("download"), play.getByRole("button", { name: "Save SGF" }).click()]);
  const sgf = readFileSync(await saved.path(), "utf8");
  check(/^vo-local-.*\.sgf$/.test(saved.suggestedFilename()), `Save SGF saves a file: ${saved.suggestedFilename()}`);
  check(/GM\[VO\]/.test(sgf) && /RE\[[BW]\+[\d.]+\]/.test(sgf) && /VD\[[\d.]+,[\d.]+\]/.test(sgf) && (sgf.match(/;[BW]\[/g) ?? []).length === 4, `with every move, the result and the stones agreed dead: ${sgf.trim()}`);
  check((await undo.count()) === 0, "and nothing can be taken back once it's over");
  await play.getByRole("button", { name: "New game" }).click();
  check((await stones(play)) === 0 && (await toPlay()) === "Black", "New game starts over");
}

// ---- The board size comes from the Play page ----
{
  const play = await person("player");
  await chooseSize(play, 13);
  await play.getByRole("link", { name: "Same device" }).click();
  await play.waitForURL("**/play/local?size=13");
  // Black needs half the board, and half the komi more.
  const blackNeeds = async () => {
    await play.locator(".board").waitFor();
    return play.locator('section[aria-label="Black"]').innerText();
  };
  check((await blackNeeds()).includes("needs 52%"), "a size 13 game has 4% komi");
  await play.goto(`${SITE}/play/local?size=11`);
  check((await blackNeeds()).includes("needs 53%"), "any size between 9 and 19 will do, with its own komi");
  await play.goto(`${SITE}/play/local?size=7`);
  check((await blackNeeds()).includes("needs 52.5%"), "a size a board can't have falls back to the standard 12, with 5% komi");
}

/** A local game in a fresh page, with helpers to watch what one gesture does to it. */
async function board(name, options) {
  const page = await newPage(name, { options });
  // Records every aim the board shows, however briefly.
  await page.addInitScript(() => {
    window.aims = [];
    new MutationObserver(() => {
      const ghost = document.querySelector('.board svg circle[stroke-dasharray]:not([fill="none"])');
      const at = ghost ? { x: +ghost.getAttribute("cx"), y: +ghost.getAttribute("cy") } : null;
      const last = window.aims.at(-1);
      if (at || (last && last.at)) window.aims.push({ at });
    }).observe(document, { childList: true, subtree: true });
  });
  await page.goto(`${SITE}/play/local`);
  await page.locator(".board").waitFor();
  const box = await page.locator(".board").boundingBox();
  const cdp = await page.context().newCDPSession(page);
  const frames = (n = 2) =>
    page.evaluate((n) => new Promise((resolve) => {
      const step = (k) => (k ? requestAnimationFrame(() => step(k - 1)) : resolve());
      step(n);
    }), n);
  const stonesAt = () =>
    page.evaluate(() =>
      [...document.querySelectorAll(".board svg circle:not([stroke-dasharray])")]
        .filter((c) => c.getAttribute("fill") !== "none")
        .map((c) => ({ x: +c.getAttribute("cx"), y: +c.getAttribute("cy") })),
    );
  const aims = async () => (await page.evaluate(() => window.aims.splice(0))).map((aim) => aim.at);
  const lastAim = async () => (await page.evaluate(() => window.aims.map((aim) => aim.at))).at(-1);
  const status = () => page.locator(".table").innerText();
  const notice = async () => (await page.locator(".notice").allInnerTexts()).join(" ");
  const toBoard = (px, py) => ({ x: (px - box.x) / box.width, y: (py - box.y) / box.height });
  const toScreen = (x, y) => [box.x + x * box.width, box.y + y * box.height];
  /** Runs `gesture`, and answers the stone it added, if any, and the aims shown meanwhile. */
  const watch = async (gesture) => {
    const before = await stonesAt();
    await aims();
    await gesture();
    await frames(3);
    const added = (await stonesAt()).filter((stone) => !before.some((old) => near(stone, old, 1e-6)));
    return { added: added.length === 1 ? added[0] : added.length ? added : null, shown: await aims() };
  };
  return { page, box, cdp, frames, lastAim, status, notice, toBoard, toScreen, watch };
}

// ---- A finger ----
{
  const phone = await board("phone", { viewport: { width: 400, height: 800 }, hasTouch: true, isMobile: true });
  const touch = (type, x, y) =>
    phone.cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y, id: 1 }] });

  { // A quick tap plays under the finger, and shows no aim.
    const [x, y] = phone.toScreen(0.5, 0.5);
    const result = await phone.watch(async () => {
      await touch("touchStart", x, y);
      await phone.page.waitForTimeout(60);
      await touch("touchEnd");
    });
    check(result.shown.every((aim) => aim === null), "a tap shows no aim");
    check(near(result.added, phone.toBoard(x, y), 0.005), `a tap plays under the finger, at ${show(result.added)}`);
  }

  { // A hold aims above the finger, and lifting plays exactly the point aimed at.
    const [x, y] = phone.toScreen(0.3, 0.7);
    let aimed;
    const result = await phone.watch(async () => {
      await touch("touchStart", x, y);
      await phone.page.waitForTimeout(400);
      await phone.frames(3);
      aimed = await phone.lastAim();
      await touch("touchEnd");
    });
    check(near(aimed, phone.toBoard(x, y - LIFT), 0.005), `a hold aims ${LIFT} px above the finger, at ${show(aimed)}`);
    check(near(result.added, aimed, 1e-6), "lifting plays the point aimed at");
  }

  { // A slide plays where it aims when it lifts.
    const [x, y] = phone.toScreen(0.7, 0.55);
    let aimed;
    const result = await phone.watch(async () => {
      await touch("touchStart", x, y);
      for (let k = 1; k <= 5; k++) {
        await touch("touchMove", x + 6 * k, y + 4 * k);
        await phone.page.waitForTimeout(16);
      }
      await phone.frames(3);
      aimed = await phone.lastAim();
      await touch("touchEnd");
    });
    check(near(aimed, phone.toBoard(x + 30, y + 20 - LIFT), 0.01), `a slide aims above where the finger ended, at ${show(aimed)}`);
    check(near(result.added, aimed, 1e-6), "lifting after a slide plays the point aimed at");
  }

  { // Sliding until the aim is off the board clears it, and lifting there plays nothing.
    const before = await phone.status();
    const [x, y] = phone.toScreen(0.6, 0.25);
    const top = phone.box.y + 20;
    let onBoard, off;
    const result = await phone.watch(async () => {
      await touch("touchStart", x, y);
      await touch("touchMove", x, y - 20);
      await phone.frames(3);
      onBoard = await phone.lastAim();
      for (let py = y - 20; py >= top; py -= 10) {
        await touch("touchMove", x, py);
        await phone.page.waitForTimeout(16);
      }
      await touch("touchMove", x, top);
      await phone.frames(3);
      off = await phone.lastAim();
      await touch("touchEnd");
    });
    check(!!onBoard && off === null, "an aim slid off the board is cleared");
    check(result.added === null && (await phone.status()) === before && !(await phone.notice()), "and lifting there plays nothing, quietly");
  }
}

// ---- A pen, and a mouse ----
{
  const desk = await board("desk", { viewport: { width: 900, height: 900 } });
  const pen = (type, x, y, more = {}) => desk.cdp.send("Input.dispatchMouseEvent", { type, x, y, pointerType: "pen", ...more });
  {
    const [x, y] = desk.toScreen(0.4, 0.4);
    let hovered;
    const result = await desk.watch(async () => {
      await pen("mouseMoved", x, y);
      await desk.frames(3);
      hovered = await desk.lastAim();
      await pen("mousePressed", x, y, { button: "left", buttons: 1, clickCount: 1 });
      await pen("mouseReleased", x, y, { button: "left", buttons: 0, clickCount: 1 });
    });
    check(near(hovered, desk.toBoard(x, y), 0.002) && near(result.added, hovered, 1e-6), "a pen aims and plays at its tip");
  }
  {
    const [x, y] = desk.toScreen(0.6, 0.6);
    const result = await desk.watch(async () => {
      await desk.page.mouse.move(x, y);
      await desk.frames(3);
      await desk.page.mouse.click(x, y);
    });
    check(near(result.added, desk.toBoard(x, y), 0.002), "a mouse plays at the pointer");
  }
}

// ---- Tethered placement ----
{
  const desk = await board("tether");
  const { page, toScreen, watch, frames, lastAim } = desk;
  const toggle = (await yourMenu(page)).getByRole("switch", { name: "Tethered placement" });
  check(!(await toggle.isChecked()), "tethering is off by default");
  await toggle.check();
  await page.keyboard.press("Escape");
  await page.reload();
  await page.locator(".board").waitFor();
  const black = toScreen(0.5, 0.5), white = toScreen(0.2, 0.2), far = toScreen(0.9, 0.5);
  const selected = () => page.locator(".board .tether").isVisible();
  await page.mouse.click(...black);
  await page.mouse.click(...white);
  const first = await watch(() => page.mouse.click(...black));
  check(!first.added && await selected(), "after reload a click on a friendly stone selects it without playing");
  await page.mouse.click(...black);
  check(!(await selected()) && (await stones(page)) === 2, "a second click releases the tether");
  await page.mouse.click(...black);
  await page.mouse.move(...far);
  await frames(3);
  await page.keyboard.press("Escape");
  await frames(3);
  check(!(await selected()) && !(await lastAim()), "Escape releases the tether and clears its preview");
  await page.mouse.move(...black);
  await page.mouse.down();
  await page.mouse.move(...far);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  check(!(await selected()) && (await stones(page)) === 2, "cancelling during a drag prevents an unrestricted placement on release");
  await page.mouse.click(...black);
  await page.mouse.move(...far);
  await frames(3);
  const hover = await lastAim();
  const from = await page.locator(".board .tether circle").evaluate((c) => ({ x: c.cx.baseVal.value, y: c.cy.baseVal.value }));
  const played = await watch(() => page.mouse.click(...far));
  const reach = (Math.SQRT2 - 1 / 60) / 12 - 1e-5;
  check(hover && Math.abs(Math.hypot(hover.x - from.x, hover.y - from.y) - reach) < 1e-5,
    "a distant hover leaves one sixtieth of a stone diameter inside the safe outer limit");
  check(near(played.added, hover, 1e-6) && !(await selected()), "a click plays the preview and clears selection on the new turn");
  const dragged = await watch(async () => {
    await page.mouse.move(...white);
    await page.mouse.down();
    await page.mouse.move(...toScreen(0.2, 0.8));
    await frames(3);
    await page.mouse.up();
  });
  check(near(dragged.added, { x: 0.2, y: 0.2 + reach }, 0.003), "a single mouse drag from White places a connected stone");
  await page.mouse.click(...black);
  await page.getByRole("button", { name: "Undo" }).click();
  check(!(await selected()), "stepping back to another position releases the tether");

  await page.reload();
  await page.locator(".board").waitFor();
  await page.mouse.click(...toScreen(0.5, 0.02));
  await page.mouse.click(...toScreen(0.2, 0.7));
  await page.mouse.click(...toScreen(0.5, 0.04));
  const alongWall = toScreen(0.5 + 1.6 / 12, 0.02);
  await page.mouse.move(...alongWall);
  await frames(3);
  const farther = await lastAim();
  const extension = await watch(() => page.mouse.click(...alongWall));
  check(near(farther, { x: 0.5 + 1.6 / 12, y: 1 / 24 }, 0.003) && near(extension.added, farther, 1e-6),
    "the wall protects a placement 1.6 diameters away in both preview and play");
}

{
  const phone = await board("tether touch", { viewport: { width: 400, height: 800 }, hasTouch: true, isMobile: true });
  const { page, toScreen, watch, cdp, frames, lastAim } = phone;
  await (await yourMenu(page)).getByRole("switch", { name: "Tethered placement" }).check();
  await page.keyboard.press("Escape");
  const [x, y] = toScreen(0.5, 0.5);
  await page.touchscreen.tap(x, y);
  await page.touchscreen.tap(...toScreen(0.2, 0.2));
  let hover;
  const slide = await watch(async () => {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y, id: 1 }] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x + 120, y: y + LIFT, id: 1 }] });
    await frames(3);
    hover = await lastAim();
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  });
  check(near(hover, { x: 0.5 + (Math.SQRT2 - 1 / 60) / 12, y: 0.5 }, 0.005) && near(slide.added, hover, 1e-6),
    "dragging from a friendly stone on a phone tethers the lifted preview and plays it");
}

await done();
