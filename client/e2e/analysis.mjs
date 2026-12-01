// The analysis board: moves played on an empty board make a line and variations, the keys and the
// tree move through them, a comment stays with its position, a move can be taken out, and a finished
// game opens as a review whose own moves stay put. A game still being played can't be reviewed.

import { SITE, api, becomeGuest, check, clickBoard, done, host, newPage, refusal } from "./lib.mjs";

/** The move a page's analysis board shows, as its panel says it: "Move 3: Black played", or "The start". */
const showing = async (page) => (await page.locator(".panel strong").innerText()).replace(/\.$/, "");
const dots = (page) => page.locator(".tree .move").count();
/** Plays a stone at a point of the board, given as a share of its width and height, and waits for it. */
async function place(page, x, y) {
  const before = await dots(page);
  await clickBoard(page, x, y);
  await page.waitForFunction((n) => document.querySelectorAll(".tree .move").length === n, before + 1);
}

// ---- An empty board: a line, a variation, moving about, a comment, and taking a move out ----
{
  const page = await newPage("analyst");
  await page.goto(`${SITE}/analysis?size=9`);
  await page.getByText("The start").waitFor();
  await place(page, 0.5, 0.5);
  await place(page, 0.3, 0.3);
  await place(page, 0.7, 0.7);
  check((await showing(page)) === "Move 3: Black played", `moves played make a line (${await showing(page)})`);

  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  check((await showing(page)) === "Move 1: Black played", "the left arrow goes back a move at a time");
  await place(page, 0.2, 0.8);
  check((await dots(page)) === 5, "a different move from there starts a variation beside the line");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowRight");
  check((await showing(page)) === "Move 3: Black played", "the up arrow goes to the line beside, and the right arrow on along it");

  await page.locator("textarea").fill("Black takes the middle.");
  // Keys typed into the comment are words, so it's left before moving on.
  await page.locator("textarea").blur();
  await page.keyboard.press("Home");
  check((await page.locator("textarea").inputValue()) === "", "each position has its own comment");
  await page.locator(".tree .move").nth(3).click();
  check((await page.locator("textarea").inputValue()) === "Black takes the middle.", "and the comment is there on coming back, by the tree");

  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowDown");
  check((await showing(page)) === "Move 2: White played, a variation", "the down arrow goes to the variation");
  await page.getByRole("button", { name: "Take out this move" }).click();
  check((await dots(page)) === 4 && (await showing(page)) === "Move 1: Black played", "taking out a move goes back to the one before it");
  await page.getByRole("button", { name: "Pass" }).click();
  check((await showing(page)) === "Move 2: White passed, a variation", "Pass plays a pass");
}

// ---- The size of an empty board, until a move is played ----
{
  const page = await newPage("sizer");
  await page.goto(`${SITE}/analysis`);
  await page.getByText("The start").waitFor();
  await page.getByLabel("19", { exact: true }).check();
  await page.waitForURL(/size=19$/);
  const komi = (await page.locator(".panel").innerText()).includes("+ 2% komi");
  check(komi, "an empty board can change size, which the address keeps");
  await place(page, 0.5, 0.5);
  check((await page.getByLabel("13", { exact: true }).count()) === 0, "and can't once a move is played on it");
}

// ---- A finished game, reviewed ----
{
  const black = await newPage("black"), white = await newPage("white");
  await black.goto(`${SITE}/`);
  await white.goto(`${SITE}/`);
  await becomeGuest(black);
  await becomeGuest(white);
  const { id } = JSON.parse((await api(black, "POST", "/challenges", { size: 9, color: "B" })).text);
  await host(black, id);
  const { game } = JSON.parse((await api(white, "POST", `/challenges/${id}/accept`)).text);
  check(refusal(await api(black, "GET", `/games/${game}`)) === "gameNotOver", "a game still being played can't be reviewed");

  await black.goto(`${SITE}/game/${game}`);
  await white.goto(`${SITE}/game/${game}`);
  await black.getByText("Your move").waitFor();
  await clickBoard(black, 0.5, 0.5);
  await white.getByText("Your move").waitFor();
  await clickBoard(white, 0.3, 0.3);
  await black.getByText("Your move").waitFor();
  await black.getByRole("button", { name: "Pass" }).click();
  await white.getByText("Your move").waitFor();
  await white.getByRole("button", { name: "Pass" }).click();
  await black.getByRole("link", { name: "Review" }).click();
  await black.waitForURL(`${SITE}/analysis?game=${game}`);
  await black.getByText("Move 4").waitFor();
  check((await showing(black)) === "Move 4: White passed", "a review opens on the game's last move");
  check(await black.getByRole("button", { name: "Take out this move" }).isDisabled(), "the game's own moves can't be taken out");
  await black.keyboard.press("ArrowLeft");
  await black.keyboard.press("ArrowLeft");
  await place(black, 0.7, 0.7);
  check((await showing(black)) === "Move 3: Black played, a variation", "a move off the game is a variation");
  check(!(await black.getByRole("button", { name: "Take out this move" }).isDisabled()), "which can be taken out");

  const nowhere = await newPage("anyone");
  await nowhere.goto(`${SITE}/analysis?game=999999`);
  await nowhere.getByText("There's no such game.").waitFor();
  check(true, "a review of a game that doesn't exist says so");
}

await done();
