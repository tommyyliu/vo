// A game between two browsers: a whole game by link with someone watching and a reload in the middle,
// ended by marking dead stones and agreeing, play resumed from marking, what the server refuses to
// play, resigning, a game that doesn't exist, the first-move deadline, and the clocks.

import { readFileSync } from "node:fs";
import { SITE, api, becomeGuest, bySide, check, clickBoard, done, gameOf, host, newPage, person, sendALink, stones, stonesSoon, text } from "./lib.mjs";

// The rules version the client ships, read from the same WebAssembly it plays with.
const wasmDir = new URL("../src/lib/board/wasm/", import.meta.url);
const wasm = await import(new URL("rules_wasm.js", wasmDir).href);
wasm.initSync({ module: readFileSync(new URL("rules_wasm_bg.wasm", wasmDir)) });
const join = { type: "join", rules: wasm.rulesVersion(), seen: 0 };

/** Opens a game socket from inside a page, sends each message in turn, and answers what the server said. */
const talk = (page, game, messages) =>
  page.evaluate(
    async ({ game, messages }) => {
      const heard = [];
      const ws = new WebSocket(`ws://${location.host}/ws/game/${game}`);
      ws.onmessage = (event) => {
        const message = JSON.parse(event.data);
        if (message.type !== "ping") heard.push(message);
      };
      await new Promise((resolve) => (ws.onopen = resolve));
      for (const message of messages) {
        ws.send(JSON.stringify(message));
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
      ws.close();
      return heard;
    },
    { game, messages },
  );
const refusals = async (page, game, messages) =>
  (await talk(page, game, [join, ...messages])).filter((m) => m.type === "refused").map((m) => m.reason);
const settle = (page) => page.waitForTimeout(300);
/** Waits up to 3 seconds for a page's board to show stones marked dead, faded and crossed, and answers how many. */
const deadSoon = async (page) => {
  const dead = () => document.querySelectorAll(".board svg .dead circle").length;
  await page.waitForFunction(dead, null, { timeout: 3000 }).catch(() => {});
  return page.evaluate(dead);
};

/** A game by link between two new guests on the Play page, with both on the game's page. */
async function linkGame() {
  const maker = await person("maker"), friend = await person("friend");
  await friend.goto(await sendALink(maker));
  await friend.getByRole("button", { name: "Accept" }).click();
  await friend.waitForURL(/\/game\/\d+$/);
  await maker.waitForURL(friend.url(), { timeout: 5000 });
  const game = gameOf(friend);
  const [black, white] = await bySide(game, maker, friend);
  await black.getByText("Your move").waitFor();
  await white.getByText("Waiting for").waitFor();
  return { black, white, game, started: Date.now() };
}

// ---- A whole game by link, watched, with a reload ----
{
  const alice = await person("challenger");
  const link = await sendALink(alice);

  const bob = await newPage("friend");
  await bob.goto(link);
  await bob.getByRole("button", { name: "Accept" }).waitFor();
  const invite = await bob.getByRole("heading", { level: 1 }).innerText();
  check(/^[A-Z][a-z]+ [A-Z][a-z]+( \d+)? wants to play$/.test(invite), `the friend sees the invitation: "${invite}"`);
  await bob.getByRole("button", { name: "Accept" }).click();
  await bob.waitForURL(/\/game\/\d+$/);
  const game = bob.url();
  await alice.waitForURL(game, { timeout: 5000 });
  check(true, "accepting takes both to the game");
  const [black, white] = await bySide(gameOf(bob), alice, bob);
  await black.getByText("Your move").waitFor();
  await white.getByText("Waiting for").waitFor();
  check((await alice.getByText("you", { exact: true }).count()) === 1, "the challenger's page marks them as you");

  const moves = [[0.5, 0.5], [0.3, 0.3], [0.7, 0.7], [0.3, 0.7], [0.7, 0.3], [0.5, 0.2]];
  for (const [k, [x, y]] of moves.entries()) {
    await clickBoard(k % 2 === 0 ? black : white, x, y);
    const [b, w] = [await stonesSoon(black, k + 1), await stonesSoon(white, k + 1)];
    check(b === k + 1 && w === k + 1, `move ${k + 1} lands on both boards (${b}, ${w})`);
  }

  const carol = await newPage("watcher");
  await carol.goto(game);
  await carol.getByText(/ to play\./).waitFor();
  check((await stonesSoon(carol, moves.length)) === moves.length, "a watcher sees every stone");
  check((await carol.getByRole("button", { name: "Resign" }).count()) === 0, "a watcher has no Resign or Pass");

  await white.reload();
  await white.getByText("Waiting for").waitFor();
  check((await stonesSoon(white, moves.length)) === moves.length, "White's page catches up after a reload");
  await clickBoard(black, 0.85, 0.5);
  await white.getByText("Your move").waitFor();
  await clickBoard(white, 0.15, 0.5);
  const after = moves.length + 2;
  check((await stonesSoon(black, after)) === after && (await stonesSoon(carol, after)) === after, "the reloaded page's move reaches Black and the watcher");
  await clickBoard(white, 0.15, 0.85);
  await settle(white);
  check((await stones(black)) === after, "a press out of turn plays nothing");

  await black.getByRole("button", { name: "Pass" }).click();
  // The second pass in a row stops play to mark dead stones, and its button says so.
  await white.getByRole("button", { name: "Pass and mark" }).click();
  await black.getByText("Both passed.", { exact: true }).waitFor({ timeout: 3000 });
  await white.getByText("Both passed.", { exact: true }).waitFor({ timeout: 3000 });
  await carol.getByText("Both passed: marking dead stones").waitFor({ timeout: 3000 });
  check(true, "two passes stop play to mark dead stones, for both players and the watcher");
  check((await carol.getByRole("button", { name: "Accept" }).count()) === 0, "a watcher has no Accept");

  // Black marks White's last stone, deep on Black's side, and everyone sees it crossed.
  await clickBoard(black, 0.15, 0.5);
  const marked = await deadSoon(black);
  check(marked > 0 && (await deadSoon(white)) === marked && (await deadSoon(carol)) === marked, `a group marked dead shows crossed on every board (${marked})`);
  check((await stones(black)) === after, "a marked stone stays on the board, crossed");

  // White accepts; Black changes the marks, which clears White's accept.
  await white.getByRole("button", { name: "Accept" }).click();
  await white.getByRole("button", { name: "Accepted" }).waitFor({ timeout: 3000 });
  await black.getByText("They've accepted").waitFor({ timeout: 3000 });
  check(true, "an accept shows on both pages");
  await clickBoard(black, 0.15, 0.5);
  await white.getByRole("button", { name: "Accept", exact: true }).waitFor({ timeout: 3000 });
  check((await white.evaluate(() => document.querySelectorAll(".board svg .dead circle").length)) === 0, "unmarking clears the marks and White's accept");

  // White can see the change before Black gets the same update. Clicking
  // a still-crossed stone on Black's page would send a second unmark.
  await black.locator(".board svg .dead circle").first().waitFor({ state: "detached", timeout: 3000 });
  await clickBoard(black, 0.15, 0.5);
  check((await deadSoon(white)) === marked, "the group is marked again before both players accept");
  await white.getByRole("button", { name: "Accept", exact: true }).click();
  await black.getByRole("button", { name: "Accept", exact: true }).click();
  for (const [who, page] of [["Black", black], ["White", white], ["the watcher", carol]]) {
    const shown = page.locator(".seat .result");
    await shown.first().waitFor({ timeout: 3000 }).catch(() => {});
    const results = (await shown.allInnerTexts()).sort().join(" | ");
    check(/^(Lost \| Won by [\d.]+%|A tie \| A tie)$/.test(results), `both accepting ends the game, and ${who} sees the result on the seats: "${results}"`);
  }
  check((await black.getByRole("button", { name: "Pass" }).count()) === 0, "no Pass once the game is over");
  check((await deadSoon(carol)) === marked, "the stones agreed dead stay crossed on the finished board");
  const record = JSON.parse((await api(black, "GET", `/games/${gameOf(black)}`)).text);
  check(record.dead.length === marked && record.result.endedBy === "passes", `the game's record keeps the stones agreed dead: ${JSON.stringify(record.dead)}`);
  await carol.reload();
  check((await deadSoon(carol)) === marked, "and a page opened afterwards shows them too");
  await carol.goto(`${SITE}/analysis?game=${gameOf(black)}`);
  check((await deadSoon(carol)) === marked, "and so does going over it, at its last move");
}

// ---- Marking refused, and play resumed ----
{
  const { black, white, game } = await linkGame();
  await clickBoard(black, 0.5, 0.5);
  await stonesSoon(white, 1);
  await clickBoard(white, 0.2, 0.2);
  await stonesSoon(black, 2);
  check((await refusals(black, game, [{ type: "mark", stone: 0, dead: true }])).join() === "notMarking", "marking is refused while play goes on");
  await black.getByRole("button", { name: "Pass" }).click();
  await white.getByRole("button", { name: "Pass and mark" }).click();
  await black.getByRole("button", { name: "Resume play" }).waitFor({ timeout: 3000 });
  const watcher = await person("watcher");
  check((await refusals(watcher, game, [{ type: "mark", stone: 0, dead: true }])).join() === "watching", "a watcher's mark is refused");
  check((await refusals(black, game, [{ type: "move", number: 5, move: { kind: "place", x: 0.8, y: 0.8 } }])).join() === "marking", "a move is refused while marking");
  check((await refusals(black, game, [{ type: "askUndo", number: 4 }])).join() === "marking", "taking a move back is refused while marking");
  check((await refusals(black, game, [{ type: "mark", stone: 9, dead: true }])).join() === "noSuchStone", "marking a stone that isn't there is refused");

  await white.getByRole("button", { name: "Resume play" }).click();
  await black.getByText("Your move").waitFor({ timeout: 3000 });
  check((await black.getByRole("button", { name: "Pass", exact: true }).count()) === 1, "resuming takes back both passes: Black, who passed first, is to move");
  await clickBoard(black, 0.8, 0.8);
  check((await stonesSoon(white, 3)) === 3, "and play goes on");
}

// ---- What the server refuses, and resigning ----
{
  const maker = await person("maker"), friend = await person("friend"), watcher = await person("watcher");
  await becomeGuest(maker);
  await becomeGuest(friend);
  const made = JSON.parse((await api(maker, "POST", "/challenges", { size: 9 })).text);
  await host(maker, made.id);
  const { game } = JSON.parse((await api(friend, "POST", `/challenges/${made.id}/accept`)).text);
  const [black, white] = await bySide(game, maker, friend);

  const stale = await talk(black, game, [{ ...join, rules: "not-these-rules" }]);
  check(stale.map((m) => m.type).join() === "reload", "a page running other rules is told to reload");
  const hello = await talk(watcher, game, [join]);
  check(hello[0]?.type === "game" && hello[0].you === null && hello[0].moves.length === 0, "a watcher's join gets the game, with no side");
  check((await refusals(watcher, game, [{ type: "move", number: 1, move: { kind: "pass" } }])).join() === "watching", "a watcher's move is refused");
  check((await refusals(watcher, game, [{ type: "resign" }])).join() === "watching", "a watcher's resignation is refused");
  check((await refusals(white, game, [{ type: "move", number: 1, move: { kind: "place", x: 0.5, y: 0.5 } }])).join() === "notYourMove", "White moving first is refused");
  check((await refusals(black, game, [{ type: "move", number: 2, move: { kind: "place", x: 0.5, y: 0.5 } }])).join() === "outOfDate", "a move with the wrong number is refused");
  check((await refusals(black, game, [{ type: "move", number: 1, move: { kind: "place", x: 0.01, y: 0.5 } }])).join() === "illegal", "a stone off the board is refused");

  const played = await talk(black, game, [join, { type: "move", number: 1, move: { kind: "place", x: 0.5, y: 0.5 } }]);
  const moved = played.find((m) => m.type === "moved");
  check(moved?.number === 1 && /^[0-9a-f]{16}$/.test(moved.fingerprint), "a good move is played, and sent back with a fingerprint");
  check((await refusals(black, game, [{ type: "move", number: 1, move: { kind: "place", x: 0.5, y: 0.5 } }])).join() === "outOfDate", "the same move sent again is refused");
  check((await refusals(white, game, [{ type: "move", number: 2, move: { kind: "place", x: 0.52, y: 0.5 } }])).join() === "illegal", "a stone overlapping another is refused");
  const caughtUp = (await talk(watcher, game, [{ ...join, seen: 1 }]))[0];
  check(caughtUp?.first === 1 && caughtUp.moves.length === 0, "a page that has the one move is sent none");
  const confused = (await talk(watcher, game, [{ ...join, seen: 5 }]))[0];
  check(confused?.first === 0 && confused.moves.length === 1, "a page claiming more moves than there are starts over");

  await black.goto(`${SITE}/game/${game}`);
  await white.goto(`${SITE}/game/${game}`);
  await white.getByText("Your move").waitFor();
  white.once("dialog", (dialog) => dialog.accept());
  await white.getByRole("button", { name: "Resign" }).click();
  await black.getByText("Resigned", { exact: true }).waitFor();
  const results = (await black.locator(".seat .result").allInnerTexts()).join(" | ");
  check(results === "Resigned | Won", `resignation reaches the other player, on both seats: "${results}"`);
  check((await refusals(black, game, [{ type: "resign" }])).join() === "gameOver", "nothing more is played once it's over");

  const nowhere = await newPage("anyone");
  await nowhere.goto(`${SITE}/game/999999`);
  await nowhere.getByText("There's no such game.").waitFor();
  check(true, "a made-up game says there's no such game");
}

// ---- First moves fall due within 20 seconds ----
{
  const idle = await linkGame(), half = await linkGame(), both = await linkGame();
  check((await text(idle.black)).includes("Make your first move within 20 seconds"), "Black is told the first move is due within 20 seconds");
  check((await text(idle.white)).includes("has 20 seconds to make a first move"), "White is told Black has 20 seconds");
  check((await idle.black.title()) === "Your move · Game · Vo" && (await idle.white.title()) === "Game · Vo", "the tab's title says whose move it is");

  await clickBoard(half.black, 0.5, 0.5);
  await half.white.getByText("Your move").waitFor();
  const blackMoved = Date.now();
  check((await text(half.white)).includes("Make your first move within 20 seconds"), "then White is told it's due");
  await clickBoard(both.black, 0.5, 0.5);
  await both.white.getByText("Your move").waitFor();
  await clickBoard(both.white, 0.3, 0.3);
  await both.black.getByText("Your move").waitFor();

  const calledOff = "didn't make a first move in time.";
  for (const page of [idle.black, idle.white]) await page.getByText(calledOff).waitFor({ timeout: 30000 });
  const seconds = (Date.now() - idle.started) / 1000;
  const blacksLine = (await text(idle.black)).split("\n").find((l) => l.includes(calledOff));
  check(seconds >= 19 && seconds <= 23 && blacksLine.includes("(you) didn't make a first move"), `with nobody moving, it's called off after ${seconds.toFixed(1)} s, on Black: "${blacksLine}"`);

  await half.white.getByText(calledOff).waitFor({ timeout: 30000 });
  const afterBlack = (Date.now() - blackMoved) / 1000;
  const whitesLine = (await text(half.white)).split("\n").find((l) => l.includes(calledOff));
  check(afterBlack >= 19 && afterBlack <= 23 && whitesLine.includes("(you) didn't make a first move"), `with White not answering, it's called off ${afterBlack.toFixed(1)} s after Black's move, on White`);

  const going = await text(both.black);
  check(!going.includes(calledOff) && !going.includes("within 20 seconds"), "a game where both moved goes on, with no more talk of first moves");
}

// ---- The clocks: 10 minutes a side, running once both have made a first move, 10 s more a move ----
{
  const { black, white } = await linkGame();
  /** Black's and White's time left, as a page shows them, in seconds. */
  const clocks = (page) =>
    Promise.all(
      ["Black", "White"].map(async (side) => {
        const shown = await page.locator(`section[aria-label^="${side}:"] .clock`).innerText();
        const [minutes, seconds] = shown.split(":");
        return Number(minutes) * 60 + Number(seconds);
      }),
    );
  check((await clocks(black)).join() === "600,600", "a game starts with ten minutes a side");

  await clickBoard(black, 0.5, 0.5);
  await white.getByText("Your move").waitFor();
  await white.waitForTimeout(1500);
  check((await clocks(white)).join() === "600,600", "first moves take no time");
  await clickBoard(white, 0.3, 0.3);
  await black.getByText("Your move").waitFor();

  await black.waitForTimeout(2500);
  const [running, waiting] = await clocks(black);
  check(running >= 595 && running < 600 && waiting === 600, `then Black's clock runs on Black's turn (${running}, ${waiting})`);
  await clickBoard(black, 0.7, 0.7);
  await white.getByText("Your move").waitFor();
  const [blackAfter] = await clocks(white);
  check(blackAfter > 600 && blackAfter <= 610, `and Black's move gains ten seconds, as White's page shows (${blackAfter})`);
}

await done();
