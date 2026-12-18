// The analysis board: moves played on an empty board make a line and variations, the keys and the
// tree move through them (back and forward on a phone), a note stays with its position, a move can
// be deleted, by its button or the delete key, and a finished game opens with its own moves put. A
// game still being played can't be opened. Reviews, gone over together, are ./reviews.mjs.

import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { SITE, api, check, clickBoard, done, guestGame, newPage, refusal, settingsDial, sizeOf, chooseSize } from "./lib.mjs";

/**
 * The move a page's analysis board shows, as its heading names it and the words under it say what
 * made it: "Move 3: Black played", "Move 2, tried: White passed".
 */
async function showing(page) {
  const title = await page.locator("main .panel h2").innerText();
  const said = (await page.locator(".words").innerText()).split(".")[0];
  return `${title}: ${said}`;
}
/** Waits for the bar above to show a file's name, as it does once the file is open. */
const opened = (page, name) => page.locator(".about strong").filter({ hasText: name }).waitFor();
/** The line naming the keys. */
const keysLine = (page) => page.getByText("↑ ↓ moves");
const dots = (page) => page.locator(".tree .move").count();
/** Plays a stone at a point of the board, given as a share of its width and height, and waits for it. */
async function place(page, x, y) {
  const before = await dots(page);
  await clickBoard(page, x, y);
  await page.waitForFunction((n) => document.querySelectorAll(".tree .move").length === n, before + 1);
}

// ---- An empty board: a line, a variation, moving about, a comment, and deleting a move ----
{
  const page = await newPage("analyst");
  await page.goto(`${SITE}/analysis?size=9`);
  await page.getByRole("heading", { name: "The start" }).waitFor();
  await place(page, 0.5, 0.5);
  await place(page, 0.3, 0.3);
  await place(page, 0.7, 0.7);
  check((await showing(page)) === "Move 3: Black played", `moves played make a line (${await showing(page)})`);

  check(await keysLine(page).isVisible(), "a line names the keys");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowUp");
  check((await showing(page)) === "Move 1: Black played", "the up arrow goes back a move at a time, up the tree");
  check((await keysLine(page).count()) === 0, "and the line naming the keys goes once they're used");
  await place(page, 0.2, 0.8);
  check((await dots(page)) === 5, "a different move from there starts a variation beside the line");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowDown");
  check((await showing(page)) === "Move 3: Black played", "the left arrow goes to the line beside, and the down arrow on along it");

  await page.locator("textarea").fill("Black takes the middle.");
  // Keys typed into the comment are words, so it's left before moving on.
  await page.locator("textarea").blur();
  await page.keyboard.press("Home");
  check((await page.locator("textarea").inputValue()) === "", "each position has its own comment");
  await page.locator(".tree .move").nth(3).click();
  check((await page.locator("textarea").inputValue()) === "Black takes the middle.", "and the comment is there on coming back, by the tree");

  await page.keyboard.press("PageDown");
  check((await showing(page)) === "Move 3: Black played", "Page Down goes on ten moves, or to the end of the line");
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowRight");
  check((await showing(page)) === "Move 2, tried: White played", "the right arrow goes to the variation");
  await page.getByRole("button", { name: "Delete from here" }).click();
  check((await dots(page)) === 4 && (await showing(page)) === "Move 1: Black played", "deleting a move goes back to the one before it");
  await page.getByRole("button", { name: "Pass" }).click();
  check((await showing(page)) === "Move 2, tried: White passed", "Pass plays a pass");
  await page.keyboard.press("Backspace");
  check((await showing(page)) === "Move 1: Black played", "the delete key deletes from here too");
  // Move 1 has moves 2 and 3 after it: deleting it asks first, saying how many, and No keeps them.
  let asked = "";
  page.once("dialog", (dialog) => {
    asked = dialog.message();
    dialog.dismiss();
  });
  await page.keyboard.press("Delete");
  await page.waitForTimeout(200);
  check(
    asked === "Delete this move and the 2 after it?" && (await showing(page)) === "Move 1: Black played",
    `with more after it, it asks first ("${asked}")`,
  );
  await page.getByRole("button", { name: "Pass" }).click();

  // ---- SGF out, and back in ----
  const saved = await download(page);
  check(saved.name === "vo-analysis.sgf" && saved.text.startsWith("(;FF[4]CA[UTF-8]AP[Vo:"), `the tree downloads as SGF (${saved.name})`);
  await page.reload();
  await page.getByRole("heading", { name: "The start" }).waitFor();
  check((await keysLine(page).count()) === 0, "the keys, once used, aren't named again");
  const fresh = await newPage("reader");
  await fresh.goto(`${SITE}/analysis`);
  await fresh.getByRole("heading", { name: "The start" }).waitFor();
  await fresh.locator("input[type=file]").setInputFiles(saved.file);
  await opened(fresh, "vo-analysis.sgf");
  check((await dots(fresh)) === 5, "opening it gives the same tree");
  check((await showing(fresh)) === "Move 3: Black played", "shown at the end of its main line");
  await fresh.locator(".tree .move").nth(3).click();
  check((await fresh.locator("textarea").inputValue()) === "Black takes the middle.", "with its comments");
  check(!(await fresh.getByRole("button", { name: "Delete from here" }).isDisabled()), "and every move can be deleted");
  check(new URL(fresh.url()).search === "", "the address no longer names a size");

  await fresh.locator("input[type=file]").setInputFiles({ name: "go.sgf", mimeType: "application/x-go-sgf", buffer: Buffer.from("(;GM[1]SZ[19];B[dd])") });
  await fresh.getByText("Couldn't open go.sgf: It isn't a Voronoi Go record").waitFor();
  check((await dots(fresh)) === 5, "a file that isn't a record is refused, and the board kept");

  await fresh.locator("input[type=file]").setInputFiles(fileURLToPath(new URL("../src/lib/analysis/fixtures/vgo-self-play.sgf", import.meta.url)));
  await opened(fresh, "vgo-self-play.sgf");
  check(
    (await showing(fresh)) === "Move 41: Black passed" && (await fresh.getByRole("status").count()) === 0,
    "a game vgo's self-play recorded opens whole, by Vo's rules",
  );
  const about = (await fresh.locator(".about").innerText()).replace(/\s+/g, " ");
  check(about === "vgo-self-play.sgf · Black won by 6.7%", `with how it ended, in words (${about})`);

  const dropped = await fresh.evaluateHandle(({ name, text }) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([text], name));
    return transfer;
  }, saved);
  await fresh.locator(".board").dispatchEvent("drop", { dataTransfer: dropped });
  await opened(fresh, "vo-analysis.sgf");
  check((await dots(fresh)) === 5, "a file dropped on the page opens too");

  // The game is over at its last move, so the change is made from its start.
  await fresh.locator(".tree .move").first().click();
  await place(fresh, 0.2, 0.2);
  fresh.once("dialog", (dialog) => dialog.dismiss());
  await fresh.locator("input[type=file]").setInputFiles(saved.file);
  await fresh.waitForTimeout(200);
  check((await showing(fresh)) === "Move 1, tried: Black played", "opening a file over changes asks first, and No keeps them");
}

// ---- SGF setup nodes and a White move ----
{
  const page = await newPage("setup reader");
  await page.goto(`${SITE}/analysis`);
  await page.getByRole("heading", { name: "The start" }).waitFor();
  const text = "(;GM[VGO]RA[0.05];AB[0.2,0.2]PL[W]C[Set up for White];W[0.8,0.8])";
  await page.locator("input[type=file]").setInputFiles({
    name: "setup.sgf",
    mimeType: "application/x-go-sgf",
    buffer: Buffer.from(text),
  });
  await page.getByRole("heading", { name: "Move 1" }).waitFor();
  check((await dots(page)) === 3, "a setup and the move after it both open");
  await page.keyboard.press("ArrowUp");
  check((await showing(page)) === "The start: The board set up", "the setup is a separate tree position");
  check((await page.locator("textarea").inputValue()) === "Set up for White", "the setup keeps its comment");
  const saved = await download(page);
  check(saved.text.includes(";AB[0.2,0.2]PL[W]C[Set up for White];W[0.8,0.8]"), "export keeps the setup and White's move");
}

// ---- A file's stones agreed dead, crossed at the end, and saved again ----
{
  const page = await newPage("dead reader");
  await page.goto(`${SITE}/analysis`);
  await page.getByRole("heading", { name: "The start" }).waitFor();
  const text = "(;GM[VO]RA[0.05]RE[B+0.5];B[0.2,0.5];W[0.7,0.5];B[];W[]VD[0.7,0.5])";
  await page.locator("input[type=file]").setInputFiles({ name: "dead.sgf", mimeType: "application/x-go-sgf", buffer: Buffer.from(text) });
  await page.getByRole("heading", { name: "Move 4" }).waitFor();
  const crossed = () => page.evaluate(() => document.querySelectorAll(".board svg .dead circle").length);
  await page.waitForFunction(() => document.querySelectorAll(".board svg .dead circle").length > 0, null, { timeout: 3000 }).catch(() => {});
  check((await crossed()) === 1, "a file's stone agreed dead shows crossed at the end");
  await page.keyboard.press("ArrowUp");
  await page.getByRole("heading", { name: "Move 3" }).waitFor();
  check((await crossed()) === 0, "and nowhere before it");
  const saved = await download(page);
  check(saved.text.includes(";W[]VD[0.7,0.5])"), "saving it keeps the stones agreed dead");
}

// ---- Numbers on the tree: every fifth move of the main line, and the move shown ----
{
  const page = await newPage("numbered lines");
  await page.goto(SITE + "/analysis");
  await page.getByRole("heading", { name: "The start" }).waitFor();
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
  await page.locator("main .panel h2").getByText("Move 10").waitFor();
  const numbers = () => page.locator(".tree .number").allTextContents();
  check(JSON.stringify(await numbers()) === '["5","10"]', "the main line's fifth and tenth moves are numbered, though a note comes first");
  // The variation's last move is the tree's last.
  await page.locator(".tree .move").last().locator(".white").click();
  check((await showing(page)) === "Move 10, tried: White played", "a variation counts its moves from the start too");
  check(JSON.stringify(await numbers()) === '["5","10","10"]', "and the move shown is numbered wherever it is");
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
  await page.getByRole("heading", { name: "The start" }).waitFor();
  await page.locator("textarea").fill("Opening notes.");
  await chooseSize(page, 19);
  await page.waitForURL(/size=19$/);
  const komi = (await page.locator("main .panel").innerText()).includes("+ 2% komi");
  check(komi, "an empty board can change size, which the address keeps");
  check((await page.locator("textarea").inputValue()) === "Opening notes.", "changing size keeps the opening comment");
  await place(page, 0.5, 0.5);
  check((await settingsDial(page).count()) === 0, "and can't once a move is played on it");

  await page.goto(`${SITE}/analysis?size=11`);
  await page.getByRole("heading", { name: "The start" }).waitFor();
  check((await sizeOf(page)) === "11" && (await page.getByText("Size 11").first().isVisible()), "a link can ask for any size between");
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
  await white.getByRole("button", { name: "Pass and mark" }).click();
  // Two passes stop play to mark dead stones; with none marked, both accept the board as it stands.
  await white.getByRole("button", { name: "Accept", exact: true }).click();
  await black.getByRole("button", { name: "Accept", exact: true }).click();
  // Nothing links here any more, a finished game being gone over in a review, but the address still opens it.
  await black.getByRole("button", { name: "Review", exact: true }).waitFor();
  await black.goto(`${SITE}/analysis?game=${game}`);
  await black.getByText("Move 4").waitFor();
  check((await showing(black)) === "Move 4: White passed", "a review opens on the game's last move");
  check((await black.locator(".moves header").innerText()).includes("4 in the game"), "the moves say how many the game had");
  check(await black.getByRole("button", { name: "Delete from here" }).isDisabled(), "the game's own moves can't be deleted");
  await black.keyboard.press("ArrowUp");
  await black.keyboard.press("ArrowUp");
  await place(black, 0.7, 0.7);
  check((await showing(black)) === "Move 3, tried: Black played", "a move off the game is a line tried");
  check((await black.locator(".moves header").innerText()).includes("4 in the game · 1 line tried"), "and counted");
  check(!(await black.getByRole("button", { name: "Delete from here" }).isDisabled()), "which can be deleted");
  const review = await download(black);
  const blackName = await black.locator(".players .player").first().locator("strong").innerText();
  check(
    review.name === `vo-game-${game}.sgf` && review.text.includes(`PB[${blackName}]`) && /RE\[([BW]\+[\d.]+|0)\]/.test(review.text),
    `a review downloads with the game's players and result (${review.name})`,
  );

  const nowhere = await newPage("anyone");
  await nowhere.goto(`${SITE}/analysis?game=999999`);
  await nowhere.getByText("There's no such game.").waitFor();
  check(true, "a review of a game that doesn't exist says so");
}

// ---- On a phone: the tree runs across, under back and forward, which step, or go to an end when held ----
{
  const phone = await newPage("phone analyst", { options: { viewport: { width: 390, height: 844 }, hasTouch: true } });
  await phone.goto(`${SITE}/analysis?size=9`);
  await phone.getByRole("heading", { name: "The start" }).waitFor();
  await place(phone, 0.5, 0.5);
  await place(phone, 0.3, 0.3);
  await place(phone, 0.7, 0.7);
  const tree = await phone.locator(".tree svg").boundingBox();
  check(tree.width > tree.height, "the tree runs across");
  const back = phone.getByRole("button", { name: "Back a move" });
  await back.click();
  check((await showing(phone)) === "Move 2: White played", "back steps back a move");
  await back.hover();
  await phone.mouse.down();
  await phone.waitForTimeout(700);
  await phone.mouse.up();
  check((await phone.locator("main .panel h2").innerText()) === "The start", "held, it goes to the start, and no further step after");
  await phone.getByRole("button", { name: "On a move" }).click();
  check((await showing(phone)) === "Move 1: Black played", "forward steps on");
}

await done();
