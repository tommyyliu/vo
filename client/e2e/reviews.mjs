// Reviews: a finished game's page is its record, stepped through. Review takes everyone at the game
// into a review led by whoever pressed it: the others follow the leader's board, and only that. To
// show something, they ask to be handed the lead; the host can take it back; someone can be
// removed. Anyone can start a review of their own from the review as it stands. A review is kept:
// reopened, it's where it was left. A private review is the presser's alone. Watch and profiles
// list reviews.

import { SITE, check, clickBoard, done, guestGame, newPage, pathOf, wait } from "./lib.mjs";

/** The move a page's board shows, as its heading names it: "Move 3", "Move 4, tried", "Move 4, yours". */
const heading = (page) => page.locator("main .panel h2").innerText();
/** Waits until a page's heading names `title`. */
const headingSoon = (page, title) => page.locator("main .panel h2", { hasText: new RegExp(`^${title}$`) }).waitFor();
/** The status line under the move: who's followed, or who leads. */
const status = (page) => page.locator(".status").innerText();
const statusSoon = (page, words) => page.locator(".status", { hasText: words }).waitFor();
/** Waits until a page leads: its board is the one that moves, so it has Pass. */
const leadingSoon = (page) => page.getByRole("button", { name: "Pass" }).waitFor();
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
await leadingSoon(black);
await statusSoon(white, `${blackName} leads`);
check((await heading(white)) === "Move 3", "which opens at the game's last move");
check((await status(black)).startsWith("You lead") && (await black.locator(".notice").count()) === 0, "the host leads from the start, as the status says, with nothing told over the board");
const deleting = black.getByRole("button", { name: "Delete from here" });
check((await deleting.isDisabled()) && (await deleting.getAttribute("title")) === "Part of the game", "whose moves can't be deleted, which says why");
const here = (page) => page.locator(".here li").allInnerTexts();
await white.waitForFunction(() => document.querySelectorAll(".here li").length === 2);
const people = (await here(white)).map((line) => line.replaceAll("\n", " "));
check(
  people.includes(`${blackName} host`) && people.includes(whiteName),
  `both players are here, the host marked: ${people.join(" / ")}`,
);
check((await watcher.getByRole("button", { name: "Join the chat as a guest" }).count()) === 1, "a watcher with no name follows, and is offered the chat as a guest");

// ---- Following, and only following ----
// A review's tree runs down, as an analysis's does, so its keys do: up and down along the moves.
await black.keyboard.press("ArrowUp");
await headingSoon(white, "Move 2");
check(true, "a follower goes wherever the leader steps");
await place(black, 0.2, 0.8);
await headingSoon(white, "Move 3, tried");
check((await dots(white)) === 5, "and gets whatever the leader tries");
await white.keyboard.press("ArrowUp");
await clickBoard(white, 0.8, 0.8);
await white.locator(".tree .move").first().click();
check((await heading(white)) === "Move 3, tried" && (await dots(white)) === 5, "a follower's own presses, keys and board alike, do nothing");
check((await white.getByRole("button", { name: "Pass" }).count()) === 0 && (await white.locator("textarea").count()) === 0, "and it has no Pass, Delete or note to write");

// ---- The chat: the game's, carried on, and what's said at a move ----
await white.getByRole("textbox", { name: "Message" }).fill("What about here?");
await white.getByRole("button", { name: "Send" }).click();
const said = black.locator(".review-chat li", { hasText: "What about here?" });
await said.waitFor();
check((await said.innerText()).startsWith("3"), `what's said is marked with the move it was said at: "${await said.innerText()}"`);
check((await white.locator(".review-chat li", { hasText: "What about here?" }).getByRole("button").count()) === 0, "which only the leader can press");
await black.keyboard.press("Home");
await headingSoon(white, "The start");
await said.getByRole("button").click();
await headingSoon(white, "Move 3, tried");
check(true, "and pressing it takes everyone there");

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

// ---- Here, on a line too narrow for them all ----
const wide = white.viewportSize();
await white.setViewportSize({ width: 320, height: 800 });
const more = white.locator(".here .more");
/** The names shown whole on Here's line, and how many the line counts past its end. */
const counted = () =>
  white.locator(".here").evaluate((here) => {
    const line = here.querySelector("ul").getBoundingClientRect();
    const shown = [...here.querySelectorAll("li")].filter((name) => name.getBoundingClientRect().bottom <= line.bottom).length;
    return { shown, past: Number(here.querySelector(".more")?.innerText.split(" ")[0] ?? 0) };
  });
await white.waitForFunction(() => {
  const here = document.querySelector(".here");
  const line = here.querySelector("ul").getBoundingClientRect();
  const shown = [...here.querySelectorAll("li")].filter((name) => name.getBoundingClientRect().bottom <= line.bottom).length;
  return shown + Number(here.querySelector(".more")?.innerText.split(" ")[0] ?? 0) === 3 && shown < 3;
});
const folded = await counted();
check(true, `names past the line's end are counted: ${folded.shown} shown, ${folded.past} more`);
await more.click();
check((await more.innerText()) === "Fewer" && (await counted()).shown === 3, "which unfolds to them all");
await more.click();
await white.setViewportSize({ width: 1280, height: 900 });
await white.waitForFunction(() => !document.querySelector(".here .more"));
check(true, "and with room for them all, there's nothing to count");
await white.setViewportSize(wide);

// ---- The lead, asked for, handed on and taken back ----
await white.getByRole("button", { name: "Ask to show something" }).click();
await statusSoon(white, "Asked");
const asking = black.locator(".status .asking", { hasText: `${whiteName} wants to show something.` });
await asking.waitFor();
check((await late.getByText("wants to show something").count()) === 0, "asking to show something reaches whoever leads, and nobody else");
await asking.getByRole("button", { name: "Hand the lead" }).click();
await white.locator(".notice", { hasText: "You lead" }).waitFor();
await leadingSoon(white);
await statusSoon(black, `${whiteName} leads`);
check(true, "who hands the lead on, and the new leader's board says so");
await white.keyboard.press("ArrowUp");
await headingSoon(black, "Move 2");
check(true, "and follows the new leader");
await black.getByRole("button", { name: "Take the lead" }).click();
await leadingSoon(black);
await statusSoon(white, `${blackName} leads`);
check(true, "the host takes it back");

/** Opens what can be done about someone in the review, from their name. */
const about = (page, name) => page.getByRole("button", { name: `${name}: what to do` }).click();

// ---- A name's menu: whose it is, then what can be done ----
await about(white, blackName);
const banner = white.locator(".here .banner", { hasText: blackName });
await banner.waitFor();
check(
  (await banner.getAttribute("href")) === `/player/${encodeURIComponent(blackName)}` && (await white.locator('.here [role="menu"]:visible button[role="menuitem"]').count()) === 0,
  "a name opens on whose it is, a link to their profile, with nothing else to a follower",
);
await white.keyboard.press("Escape");
await about(black, whiteName);
check(
  (await black.locator('.here [role="menu"]:visible [role="menuitem"]').allInnerTexts()).map((item) => item.trim().replaceAll("\n", " ")).join(" / ") === `${whiteName} / Hand the lead / Remove from the review`,
  "and to the host, Hand the lead and Remove from the review after it",
);
await black.keyboard.press("Escape");
await about(white, whiteName);
await white.locator(".here .banner", { hasText: whiteName }).waitFor();
check(true, "your own name opens on you, as anyone's does");
await white.keyboard.press("Escape");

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
check((await white.locator("h1").innerText()).replaceAll("\n", " ") === `${blackName} vs ${whiteName}`, "until it's renamed, the players are its title");
black.once("dialog", (dialog) => dialog.accept("The opening, gone over"));
await black.getByRole("button", { name: "Review", exact: true }).click();
await black.getByRole("menuitem", { name: "Rename" }).click();
await white.locator("h1", { hasText: "The opening, gone over" }).waitFor();
check(true, "the host renames the review, for everyone in it");
await white.getByRole("button", { name: "Review", exact: true }).click();
check((await white.getByRole("menuitem", { name: "Rename" }).count()) === 0, "which nobody else can");
check((await white.getByText(`${blackName} vs ${whiteName}`).count()) === 0 && (await white.locator(".bar .player").count()) === 2, "and the players are named under it, once");

// ---- A review of one's own, from this one ----
await white.getByRole("menuitem", { name: "New review from here" }).click();
await white.waitForURL((url) => url.pathname.startsWith("/review/") && url.pathname !== review);
await leadingSoon(white);
check((await white.locator("h1").innerText()) === "The opening, gone over", "a new review from here is the follower's own, under the same title");
check((await heading(white)) === "Move 2" && (await dots(white)) === 5, `with the review as it stood, where its leader was: ${await heading(white)}, ${await dots(white)} nodes`);
const opened = black.locator(".review-chat li", { hasText: "a new review from here" });
await opened.waitFor();
check((await opened.getByRole("link").getAttribute("href")) === pathOf(white), "the review it came from says so in its chat, with the way to it");

// ---- The leader leaves ----
await black.close();
await statusSoon(watcher, `${blackName} has left.`);
check(true, "when the host leads and leaves, nobody leads, and the review says so");
const back = await black.context().newPage();
await back.goto(`${SITE}${review}`);
await leadingSoon(back);
await statusSoon(watcher, `${blackName} leads`);
check(true, "the host coming back leads again");

// ---- Kept ----
await watcher.reload();
await statusSoon(watcher, `${blackName} leads`);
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

// ---- Resumed: where the leader last stepped is kept once their review's room has gone ----
await own.keyboard.press("ArrowUp");
await own.keyboard.press("ArrowUp");
await headingSoon(own, "Move 1");
await own.close();
// Long enough for the room to go: its leader gone, it's held for them a while (GRACE, in
// server/src/reviews/room.rs), so a page reloading goes on leading.
await wait(6000);
const resumed = await back.context().newPage();
await resumed.goto(`${SITE}${secret}`);
await headingSoon(resumed, "Move 1");
check(true, "left, and opened again, a review resumes where its leader last stepped");

await resumed.getByRole("button", { name: "Review", exact: true }).click();
await resumed.getByRole("menuitem", { name: "Make public" }).click();
await resumed.getByText("Private", { exact: true }).waitFor({ state: "detached" });
await resumed.locator(".here").waitFor();
check(true, "made public, it has Here and the chat");

// ---- Deleted ----
await watcher.goto(`${SITE}${review}`);
await statusSoon(watcher, `${blackName} leads`);
back.once("dialog", (dialog) => dialog.accept());
await back.getByRole("button", { name: "Review", exact: true }).click();
await back.getByRole("menuitem", { name: "Delete review" }).click();
await statusSoon(watcher, "This review was deleted.");
check((await dots(watcher)) === 5, "deleted, a review leaves everyone's board as it was");
await watcher.reload();
await watcher.getByText("There's no such review.").waitFor();
check(true, "and is gone");

await done();
