// A game between two browsers: a whole game by link with someone watching and a reload in the middle,
// what the server refuses to play, resigning, a game that doesn't exist, the first-move deadline, and
// the clocks.

import { readFileSync } from "node:fs";
import {
  SITE, api, becomeGuest, check, clickBoard, done, host, newPage, person, stones, stonesSoon, text,
} from "./lib.mjs";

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

/** A game by link between two new guests on the Play page, the maker playing Black. */
async function linkGame() {
  const black = await person("black"), white = await person("white");
  await black.getByLabel("Black").check();
  await black.getByRole("button", { name: "Play a friend" }).click();
  await black.waitForURL(/\/c\/[0-9a-f]{12}$/);
  await black.getByText("Waiting for your friend").waitFor();
  await white.goto(black.url());
  await white.getByRole("button", { name: "Accept" }).click();
  await white.waitForURL(/\/game\/\d+$/);
  await black.waitForURL(white.url(), { timeout: 5000 });
  await black.getByText("Your move").waitFor();
  await white.getByText("Waiting for").waitFor();
  return { black, white, game: Number(white.url().split("/").at(-1)), started: Date.now() };
}

// ---- A whole game by link, watched, with a reload ----
{
  const alice = await person("challenger");
  await alice.getByLabel("Black").check();
  await alice.getByRole("button", { name: "Play a friend" }).click();
  await alice.waitForURL(/\/c\/[0-9a-f]{12}$/);
  const link = alice.url();
  await alice.getByText("Waiting for your friend").waitFor();
  check((await text(alice)).includes("You play Black."), "the challenger's page says they play Black");

  const bob = await newPage("friend");
  await bob.goto(link);
  await bob.getByRole("button", { name: "Accept" }).waitFor();
  const invite = (await text(bob)).split("\n").find((line) => line.includes("invites"));
  check(/^[A-Z][a-z]+ [A-Z][a-z]+( \d+)? invites you/.test(invite) && invite.includes("You play White."), `the friend sees the invitation: "${invite}"`);
  await bob.getByRole("button", { name: "Accept" }).click();
  await bob.waitForURL(/\/game\/\d+$/);
  const game = bob.url();
  await alice.waitForURL(game, { timeout: 5000 });
  check(true, "accepting takes both to the game");
  await alice.getByText("Your move").waitFor();
  await bob.getByText("Waiting for").waitFor();
  check((await alice.getByText("you", { exact: true }).count()) === 1, "the challenger's page marks them as you");

  const moves = [[0.5, 0.5], [0.3, 0.3], [0.7, 0.7], [0.3, 0.7], [0.7, 0.3], [0.5, 0.2]];
  for (const [k, [x, y]] of moves.entries()) {
    await clickBoard(k % 2 === 0 ? alice : bob, x, y);
    const [a, b] = [await stonesSoon(alice, k + 1), await stonesSoon(bob, k + 1)];
    check(a === k + 1 && b === k + 1, `move ${k + 1} lands on both boards (${a}, ${b})`);
  }

  const carol = await newPage("watcher");
  await carol.goto(game);
  await carol.getByText("You're watching.").waitFor();
  check((await stonesSoon(carol, moves.length)) === moves.length, "a watcher sees every stone");
  check((await carol.getByRole("button", { name: "Resign" }).count()) === 0, "a watcher has no Resign or Pass");

  await bob.reload();
  await bob.getByText("Waiting for").waitFor();
  check((await stonesSoon(bob, moves.length)) === moves.length, "the friend's page catches up after a reload");
  await clickBoard(alice, 0.85, 0.5);
  await bob.getByText("Your move").waitFor();
  await clickBoard(bob, 0.15, 0.5);
  const after = moves.length + 2;
  check((await stonesSoon(alice, after)) === after && (await stonesSoon(carol, after)) === after, "the reloaded friend's move reaches the challenger and the watcher");
  await clickBoard(bob, 0.15, 0.85);
  await settle(bob);
  check((await stones(alice)) === after, "a press out of turn plays nothing");

  await alice.getByRole("button", { name: "Pass" }).click();
  // The second pass in a row ends the game, and its button says so.
  await bob.getByRole("button", { name: "Pass and end" }).click();
  for (const [who, page] of [["challenger", alice], ["friend", bob], ["watcher", carol]]) {
    await page.getByText(/won by|A tie/).waitFor({ timeout: 3000 }).catch(() => {});
    const line = (await text(page)).split("\n").find((l) => /won by|A tie/.test(l));
    check(!!line, `two passes end the game, and the ${who} sees the result: "${line}"`);
  }
  check((await alice.getByRole("button", { name: "Pass" }).count()) === 0, "no Pass once the game is over");
}

// ---- What the server refuses, and resigning ----
{
  const black = await person("black"), white = await person("white"), watcher = await person("watcher");
  await becomeGuest(black);
  await becomeGuest(white);
  const made = JSON.parse((await api(black, "POST", "/challenges", { size: 9, color: "B" })).text);
  await host(black, made.id);
  const { game } = JSON.parse((await api(white, "POST", `/challenges/${made.id}/accept`)).text);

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
  await black.getByText("won by resignation").waitFor();
  const line = (await text(black)).split("\n").find((l) => l.includes("won by resignation"));
  check(/^[A-Z][\w ]+ \(you\) won by resignation\./.test(line ?? ""), `resignation reaches the other player: "${line}"`);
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

  const calledOff = "Called off:";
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
