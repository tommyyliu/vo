// Reviews: a finished game's page is its record, stepped through. Review takes everyone at the game
// into a review led by whoever pressed it: the others follow the leader's board, step away from it
// with moves of their own, and come back. The lead can be handed on and taken back; someone can be
// removed. Anyone can start a review of their own from their board. A review is kept: reopened, it's
// where it was left. A private review is the presser's alone. Watch and profiles list reviews.

import { SITE, check, clickBoard, done, guestGame, newPage, pathOf } from "./lib.mjs";

/** The move a page's board shows, as its heading names it: "Move 3", "Move 4, tried", "Move 4, yours". */
const heading = (page) => page.locator("main .panel h2").innerText();
/** Waits until a page's heading names `title`. */
const headingSoon = (page, title) => page.locator("main .panel h2", { hasText: new RegExp(`^${title}$`) }).waitFor();
/** The status line under the move: who's followed, or who leads. */
const status = (page) => page.locator(".status[role=status]").innerText();
const statusSoon = (page, words) => page.locator(".status[role=status]", { hasText: words }).waitFor();
const dots = (page) => page.locator(".tree .move").count();
/** Plays a stone at a point of the board, given as a share of its width and height, and waits for it in the tree. */
async function place(page, x, y) {
  const before = await dots(page);
  await clickBoard(page, x, y);
  await page.waitForFunction((n) => document.querySelectorAll(".tree .move").length === n, before + 1);
}

// ---- A finished game: its record, stepped through ----
const { black, white, game, blackName, whiteName } = await guestGame();
await clickBoard(black, 0.5, 0.5);
await white.getByText("Your move").waitFor();
await clickBoard(white, 0.3, 0.3);
await black.getByText("Your move").waitFor();
await clickBoard(black, 0.7, 0.3);
await white.getByText("Your move").waitFor();
white.once("dialog", (dialog) => dialog.accept());
await white.getByRole("button", { name: "Resign" }).click();
await black.getByText("Resigned", { exact: true }).waitFor();

const record = black.locator(".record p");
check((await record.innerText()) === "Move 3 of 3", "a finished game shows its last move");
await black.keyboard.press("ArrowLeft");
await black.keyboard.press("ArrowLeft");
check((await record.innerText()) === "Move 1 of 3", "and steps back through it by the arrow keys");
await black.getByText("Resigned", { exact: true }).waitFor();
await black.keyboard.press("Home");
check((await record.innerText()) === "The start of 3", "to the start");
await black.keyboard.press("End");
check((await record.innerText()) === "Move 3 of 3", "and to the end");
const before = await black.locator("svg.board circle").count();
await clickBoard(black, 0.2, 0.8);
check((await black.locator("svg.board circle").count()) === before, "no move can be tried on it");

// ---- Review: everyone at the game goes, led by whoever pressed it ----
const watcher = await newPage("watcher");
await watcher.goto(`${SITE}/game/${game}`);
await watcher.getByText("Resigned", { exact: true }).waitFor();
await black.getByRole("button", { name: "Review", exact: true }).click();
await black.waitForURL(/\/review\/[0-9a-f]+$/);
const review = pathOf(black);
await white.waitForURL(`${SITE}${review}`);
await watcher.waitForURL(`${SITE}${review}`);
check(true, "Review takes both players and a watcher to the same review");
await statusSoon(black, "You lead");
await statusSoon(white, `Following ${blackName}`);
check((await heading(white)) === "Move 3", "which opens at the game's last move");
const here = (page) => page.locator(".here li").allInnerTexts();
await white.waitForFunction(() => document.querySelectorAll(".here li").length === 2);
const people = (await here(white)).map((line) => line.replaceAll("\n", " "));
check(
  people.includes(`${blackName} host leads`) && people.includes(whiteName),
  `both players are here, the host leading: ${people.join(" / ")}`,
);
check((await watcher.getByRole("button", { name: "Join the chat as a guest" }).count()) === 1, "a watcher with no name follows, and is offered the chat as a guest");

// ---- Following, stepping away, and coming back ----
await black.keyboard.press("ArrowUp");
await headingSoon(white, "Move 2");
check(true, "a follower goes wherever the leader steps");
await place(black, 0.2, 0.8);
await headingSoon(white, "Move 3, tried");
check((await dots(white)) === 5, "and gets whatever the leader tries");

await white.keyboard.press("ArrowUp");
await statusSoon(white, `Back to ${blackName}`);
check((await white.getByRole("button", { name: "New review from here" }).count()) === 1, "stepping away offers the way back, and a review of one's own");
await place(white, 0.8, 0.8);
check((await heading(white)) === "Move 3, yours", "a move tried away from the leader is the follower's own");
check((await white.locator(".tree circle.own").count()) === 1, "drawn dashed in the tree");
await black.keyboard.press("ArrowDown");
await headingSoon(black, "Move 3, tried");
check((await dots(black)) === 5, "and not on the leader's board");
await white.getByRole("button", { name: `Back to ${blackName}` }).click();
await statusSoon(white, `Following ${blackName}`);
check((await heading(white)) === "Move 3, tried" && (await white.locator(".tree circle.own").count()) === 0, "back with the leader, the follower's own move is gone");

// ---- The chat: the game's, carried on, and what's said at a move ----
await white.getByRole("textbox", { name: "Message" }).fill("What about here?");
await white.getByRole("button", { name: "Send" }).click();
const said = black.locator(".boxed li", { hasText: "What about here?" });
await said.waitFor();
check((await said.innerText()).startsWith("3"), `what's said is marked with the move it was said at: "${await said.innerText()}"`);
await black.keyboard.press("Home");
await headingSoon(white, "The start");
await said.getByRole("button").click();
await headingSoon(black, "Move 3, tried");
check(true, "and pressing it goes there");

// ---- The game says it's being reviewed ----
const late = await newPage("late");
await late.goto(`${SITE}/game/${game}`);
await late.getByText("Being reviewed now · 2 here").waitFor();
check(true, "a finished game's page says it's being reviewed, and by how many");
await late.getByRole("button", { name: "Review", exact: true }).click();
await late.waitForURL(`${SITE}${review}`);
check(true, "and Review there joins that review");
await white.waitForFunction(() => document.querySelectorAll(".here li").length === 3);
check(true, "where they're here too");

// ---- The lead, handed on and taken back ----
/** Opens what can be done about someone in the review, from their name. */
const about = (page, name) => page.getByRole("button", { name: `${name}: what to do` }).click();
await about(black, whiteName);
await black.getByRole("menuitem", { name: "Hand the lead" }).click();
await statusSoon(white, "You lead");
await statusSoon(black, `Following ${whiteName}`);
check(true, "the host hands the lead on");
await white.keyboard.press("ArrowUp");
await headingSoon(black, "Move 2");
check(true, "and follows the new leader");
await black.getByRole("button", { name: "Take the lead" }).click();
await statusSoon(black, "You lead");
await statusSoon(white, `Following ${blackName}`);
check(true, "and takes it back");

// ---- Removed, for good ----
const lateName = (await late.locator(".here li").allInnerTexts()).find((line) => ![blackName, whiteName].some((name) => line.startsWith(name)))?.split("\n")[0];
black.once("dialog", (dialog) => dialog.accept());
await about(black, lateName);
await black.getByRole("menuitem", { name: "Remove from the review" }).click();
await late.getByText("You were removed from this review.").waitFor();
await white.waitForFunction(() => document.querySelectorAll(".here li").length === 2);
check(true, "the host removes someone, who's told, and gone from Here");
await late.reload();
await late.getByText("You were removed from this review.").waitFor();
check(true, "and can't come back");

// ---- Renamed ----
black.once("dialog", (dialog) => dialog.accept("The opening, gone over"));
await black.getByRole("button", { name: "Review", exact: true }).click();
await black.getByRole("menuitem", { name: "Rename" }).click();
await white.locator("h1", { hasText: "The opening, gone over" }).waitFor();
check(true, "the host renames the review, for everyone in it");
check((await white.getByRole("button", { name: "Review", exact: true }).count()) === 1 && (await white.getByRole("menuitem", { name: "Rename" }).count()) === 0, "which nobody else can");

// ---- A review of one's own, from one's board ----
await white.keyboard.press("ArrowUp");
await place(white, 0.8, 0.2);
await white.getByRole("button", { name: "New review from here" }).click();
await white.waitForURL((url) => url.pathname.startsWith("/review/") && url.pathname !== review);
await statusSoon(white, "You lead");
check((await white.locator("h1").innerText()) === "The opening, gone over", "a new review from here is the follower's own, under the same title");
check((await heading(white)) === "Move 2, tried" && (await dots(white)) === 6, `with their board as it was, their own move the review's: ${await heading(white)}, ${await dots(white)} nodes`);
const opened = black.locator(".boxed li", { hasText: "a new review from here" });
await opened.waitFor();
check((await opened.getByRole("link").getAttribute("href")) === pathOf(white), "the review it came from says so in its chat, with the way to it");

// ---- The leader leaves ----
await black.close();
await statusSoon(watcher, `${blackName} has left.`);
check(true, "when the host leads and leaves, nobody leads, and the review says so");
const back = await black.context().newPage();
await back.goto(`${SITE}${review}`);
await statusSoon(back, "You lead");
await statusSoon(watcher, `Following ${blackName}`);
check(true, "the host coming back leads again");

// ---- Kept ----
await watcher.reload();
await statusSoon(watcher, `Following ${blackName}`);
// The host was on move 2 when they took the lead back, and hasn't stepped since.
check((await heading(watcher)) === "Move 2" && (await dots(watcher)) === 5, `reopened, a review is as it was left, where its leader was: ${await heading(watcher)}`);

// ---- Watch and profiles ----
await watcher.goto(`${SITE}/watch`);
const listed = watcher.getByRole("region", { name: "Being reviewed" }).locator("li", { has: watcher.locator(`a[href="${review}"]`) });
await listed.waitFor();
check((await listed.innerText()).includes("The opening, gone over · 1 here"), "Watch lists a review going on, with its title and how many are in it");
await watcher.goto(`${SITE}/player/${encodeURIComponent(blackName)}`);
await watcher.getByRole("link", { name: "The opening, gone over" }).waitFor();
check(true, "the host's profile lists it");

// ---- Private ----
const own = await back.context().newPage();
await own.goto(`${SITE}/game/${game}`);
await own.getByRole("button", { name: "More" }).click();
await own.getByRole("menuitem", { name: "Private review" }).click();
await own.waitForURL((url) => url.pathname.startsWith("/review/") && url.pathname !== review);
const secret = pathOf(own);
await own.getByText("Private", { exact: true }).waitFor();
check((await own.locator(".here").count()) === 0, "a private review is the presser's alone, with no Here or chat");
check(pathOf(back) === review, "and takes nobody else along");
await watcher.goto(`${SITE}${secret}`);
await watcher.getByText("There's no such review.").waitFor();
check(true, "nobody else can open it");
await watcher.goto(`${SITE}/player/${encodeURIComponent(blackName)}`);
await watcher.getByRole("link", { name: "The opening, gone over" }).waitFor();
check((await watcher.getByText("Private", { exact: true }).count()) === 0, "nor see it on the profile");
await own.getByRole("button", { name: "Review", exact: true }).click();
await own.getByRole("menuitem", { name: "Make public" }).click();
await own.getByText("Private", { exact: true }).waitFor({ state: "detached" });
await own.locator(".here").waitFor();
check(true, "made public, it has Here and the chat");

// ---- Deleted ----
await watcher.goto(`${SITE}${review}`);
await statusSoon(watcher, `Following ${blackName}`);
back.once("dialog", (dialog) => dialog.accept());
await back.getByRole("button", { name: "Review", exact: true }).click();
await back.getByRole("menuitem", { name: "Delete review" }).click();
await statusSoon(watcher, "This review was deleted.");
check((await dots(watcher)) === 5, "deleted, a review leaves everyone's board as it was");
await watcher.reload();
await watcher.getByText("There's no such review.").waitFor();
check(true, "and is gone");

await done();
