// The analysis board: moves played on an empty board make a line and variations, the keys and the
// tree move through them, a comment stays with its position, a move can be taken out, and a finished
// game opens as a review whose own moves stay put. A game still being played can't be reviewed.

import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { SITE, api, check, clickBoard, done, guestGame, newPage, refusal } from "./lib.mjs";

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

  // ---- SGF out, and back in ----
  const saved = await download(page);
  check(saved.name === "vo-analysis.sgf" && saved.text.startsWith("(;FF[4]CA[UTF-8]AP[Vo:"), `the tree downloads as SGF (${saved.name})`);
  const fresh = await newPage("reader");
  await fresh.goto(`${SITE}/analysis`);
  await fresh.getByText("The start").waitFor();
  await fresh.locator("input[type=file]").setInputFiles(saved.file);
  await fresh.getByText("From vo-analysis.sgf.").waitFor();
  check((await dots(fresh)) === 5, "opening it gives the same tree");
  check((await showing(fresh)) === "Move 3: Black played", "shown at the end of its main line");
  await fresh.locator(".tree .move").nth(3).click();
  check((await fresh.locator("textarea").inputValue()) === "Black takes the middle.", "with its comments");
  check(!(await fresh.getByRole("button", { name: "Take out this move" }).isDisabled()), "and every move can be taken out");
  check(new URL(fresh.url()).search === "", "the address no longer names a size");

  await fresh.locator("input[type=file]").setInputFiles({ name: "go.sgf", mimeType: "application/x-go-sgf", buffer: Buffer.from("(;GM[1]SZ[19];B[dd])") });
  await fresh.getByText("Couldn't open go.sgf: It isn't a Voronoi Go record").waitFor();
  check((await dots(fresh)) === 5, "a file that isn't a record is refused, and the board kept");

  await fresh.locator("input[type=file]").setInputFiles(fileURLToPath(new URL("../src/lib/analysis/fixtures/vgo-self-play.sgf", import.meta.url)));
  await fresh.getByText("From vgo-self-play.sgf.").waitFor();
  check(
    (await showing(fresh)) === "Move 41: Black passed" && (await fresh.getByRole("status").count()) === 0,
    "a game vgo's self-play recorded opens whole, by Vo's rules",
  );
  check((await fresh.locator(".panel p").first().innerText()) === "Black won by 6.7%. From vgo-self-play.sgf.", "with how it ended, in words");

  const dropped = await fresh.evaluateHandle(({ name, text }) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([text], name));
    return transfer;
  }, saved);
  await fresh.locator(".board").dispatchEvent("drop", { dataTransfer: dropped });
  await fresh.getByText("From vo-analysis.sgf.").waitFor();
  check((await dots(fresh)) === 5, "a file dropped on the page opens too");

  // The game is over at its last move, so the change is made from its start.
  await fresh.locator(".tree .move").first().click();
  await place(fresh, 0.2, 0.2);
  fresh.once("dialog", (dialog) => dialog.dismiss());
  await fresh.locator("input[type=file]").setInputFiles(saved.file);
  await fresh.waitForTimeout(200);
  check((await showing(fresh)) === "Move 1: Black played, a variation", "opening a file over changes asks first, and No keeps them");
}

// ---- SGF setup nodes and a White move ----
{
  const page = await newPage("setup reader");
  await page.goto(`${SITE}/analysis`);
  await page.getByText("The start").waitFor();
  const text = "(;GM[VGO]RA[0.05];AB[0.2,0.2]PL[W]C[Set up for White];W[0.8,0.8])";
  await page.locator("input[type=file]").setInputFiles({
    name: "setup.sgf",
    mimeType: "application/x-go-sgf",
    buffer: Buffer.from(text),
  });
  await page.getByText("Move 1: White played").waitFor();
  check((await dots(page)) === 3, "a setup and the move after it both open");
  await page.keyboard.press("ArrowLeft");
  check((await showing(page)) === "At the start: the board set up", "the setup is a separate tree position");
  check((await page.locator("textarea").inputValue()) === "Set up for White", "the setup keeps its comment");
  const saved = await download(page);
  check(saved.text.includes(";AB[0.2,0.2]PL[W]C[Set up for White];W[0.8,0.8]"), "export keeps the setup and White's move");
}

// ---- Numbering two lines offset by a note ----
{
  const page = await newPage("numbered lines");
  await page.goto(SITE + "/analysis");
  await page.getByText("The start").waitFor();
  const line = (y) => Array.from({ length: 10 }, (_, i) => {
    const color = i % 2 === 0 ? "B" : "W";
    return ";" + color + "[" + (8 * (i + 1) / 100) + "," + y + "]";
  }).join("");
  const text = "(;GM[VO]RA[0.02](;C[Main line]" + line(0.25) + ")(" + line(0.75) + "))";
  await page.locator("input[type=file]").setInputFiles({
    name: "numbered.sgf",
    mimeType: "application/x-go-sgf",
    buffer: Buffer.from(text),
  });
  await page.getByText("Move 10: White played", { exact: false }).waitFor();
  const numbered = page.locator(".tree .move").filter({ has: page.locator(".number") });
  check((await numbered.count()) === 2, "both lines have a tenth move numbered on their own row");
  check((await numbered.locator(".number").allTextContents()).every((text) => text === "10"), "both labels say move 10");
  await numbered.nth(1).locator(".white").click();
  check((await showing(page)) === "Move 10: White played, a variation", "the variation's number sits on its tenth move");
  await numbered.nth(0).locator(".white").click();
  check((await showing(page)) === "Move 10: White played", "the main line's number sits on its tenth move");
}

/** Downloads the analysis as SGF: its file name, what it says, and the file as a file input takes it. */
async function download(page) {
  const [saving] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download SGF" }).click()]);
  const name = saving.suggestedFilename();
  const text = await readFile(await saving.path(), "utf8");
  return { name, text, file: { name, mimeType: "application/x-go-sgf", buffer: Buffer.from(text) } };
}

// ---- The size of an empty board, until a move is played ----
{
  const page = await newPage("sizer");
  await page.goto(`${SITE}/analysis`);
  await page.getByText("The start").waitFor();
  await page.locator("textarea").fill("Opening notes.");
  await page.getByLabel("19", { exact: true }).check();
  await page.waitForURL(/size=19$/);
  const komi = (await page.locator(".panel").innerText()).includes("+ 2% komi");
  check(komi, "an empty board can change size, which the address keeps");
  check((await page.locator("textarea").inputValue()) === "Opening notes.", "changing size keeps the opening comment");
  await place(page, 0.5, 0.5);
  check((await page.getByLabel("13", { exact: true }).count()) === 0, "and can't once a move is played on it");

  await page.goto(`${SITE}/analysis?size=11`);
  await page.getByText("The start").waitFor();
  const offered = await page.locator(".segments label").allInnerTexts();
  check(offered.join() === "9,11,13,19" && (await page.getByLabel("11", { exact: true }).isChecked()), `a link can ask for any size, offered beside the usual ones: ${offered}`);
  await page.getByLabel("13", { exact: true }).check();
  await page.waitForURL(/size=13$/);
  check((await page.locator(".segments label").count()) === 3, "until another is chosen");
}

// ---- A finished game, reviewed ----
{
  const { black, white, game } = await guestGame();
  check(refusal(await api(black, "GET", `/games/${game}`)) === "gameNotOver", "a game still being played can't be reviewed");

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
  const review = await download(black);
  const players = await black.locator(".panel p").first().innerText();
  const blackName = players.split(" (Black)")[0];
  check(
    review.name === `vo-game-${game}.sgf` && review.text.includes(`PB[${blackName}]`) && /RE\[([BW]\+[\d.]+|0)\]/.test(review.text),
    `a review downloads with the game's players and result (${review.name})`,
  );

  const nowhere = await newPage("anyone");
  await nowhere.goto(`${SITE}/analysis?game=999999`);
  await nowhere.getByText("There's no such game.").waitFor();
  check(true, "a review of a game that doesn't exist says so");
}

await done();
