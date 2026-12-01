// Matchmaking, where a search lives only as long as its Play page: quick play pairs people, Open games
// lists who's waiting, leaving or reloading ends a search at once, people pressing together meet, your
// own tabs never pair, a search that just went is gone, and one tab can't start two games.

import { check, done, emptied, lookFor, openGames, pathOf, person, text } from "./lib.mjs";

// ---- Quick play pairs two people ----
{
  const ann = await person("ann"), ben = await person("ben");
  await lookFor(ann, 9);
  check((await text(ann)).includes("Stay on this page while you wait"), "the first to press waits, and her page says to stay");
  await ben.locator("li", { hasText: "board 9" }).waitFor();
  check(true, `the other sees her under Open games: "${(await openGames(ben))[0]}"`);
  check((await text(ben)).includes("2 people on this page now"), "both are counted as here");
  await ben.getByLabel("9", { exact: true }).check();
  await ben.getByRole("button", { name: "Play online" }).click();
  await ben.waitForURL(/\/game\/\d+$/);
  await ann.waitForURL(ben.url(), { timeout: 5000 });
  check(true, "the second to press is paired with her, and her page follows");
  await ann.getByText(/Your move|Waiting for/).waitFor();
  await ben.getByText(/Your move|Waiting for/).waitFor();
  const turns = [await text(ann), await text(ben)].map((page) => (page.includes("Your move") ? "move" : "wait"));
  check(turns.sort().join() === "move,wait", "one of them has the first move, the other waits");
  check(await emptied(await person("watcher")), "nobody's left waiting");
}

// ---- Sizes, taking from the list, and Cancel ----
{
  const cal = await person("cal"), dee = await person("dee"), eve = await person("eve");
  await lookFor(cal, 13);
  await lookFor(dee, 9);
  check(true, "size 9 doesn't take a size 13 game: both wait");
  await eve.locator("li", { hasText: "board 9" }).waitFor();
  const listed = await openGames(eve);
  check(
    listed.length === 2 && listed[0].includes("board 13") && listed[1].includes("board 9"),
    `the list shows both, longest waiting first: ${JSON.stringify(listed)}`,
  );
  await eve.locator("li", { hasText: "board 13" }).getByRole("button", { name: "Play" }).click();
  await eve.waitForURL(/\/game\/\d+$/);
  await cal.waitForURL(eve.url(), { timeout: 5000 });
  check(true, "taking a game from the list starts it for both");

  const fay = await person("fay");
  await fay.locator("li", { hasText: "board 9" }).waitFor();
  await dee.getByRole("button", { name: "Cancel" }).click();
  await dee.getByRole("button", { name: "Play online" }).waitFor();
  check(await emptied(fay), "cancelling takes the game off everyone's list");
}

// ---- Leaving, reloading or closing ends a search at once ----
{
  const gus = await person("gus"), hal = await person("hal");
  await lookFor(gus, 19);
  await hal.locator("li", { hasText: "board 19" }).waitFor();
  await gus.reload();
  await gus.getByText("on this page now").waitFor();
  check(await emptied(hal), "a reload ends the search at once");
  check(await gus.getByRole("button", { name: "Play online" }).isVisible(), "and the reloaded page offers Play online again");

  await lookFor(gus, 19);
  await hal.locator("li", { hasText: "board 19" }).waitFor();
  await gus.getByRole("link", { name: "Start a game" }).click();
  await gus.waitForURL(/\/play\/local/);
  check(await emptied(hal), "leaving the page for another ends the search at once");

  await gus.goBack();
  await gus.getByText("on this page now").waitFor();
  await lookFor(gus, 19);
  await hal.locator("li", { hasText: "board 19" }).waitFor();
  await gus.context().close();
  check(await emptied(hal), "closing the tab ends the search at once");
}

// ---- People pressing at the same moment meet, every time ----
{
  let met = 0;
  for (let pair = 0; pair < 10; pair++) {
    const both = [await person("ivy"), await person("jo")];
    await Promise.all(both.map((page) => page.getByRole("button", { name: "Play online" }).click()));
    await Promise.all(both.map((page) => page.waitForURL(/\/game\/\d+$/, { timeout: 5000 }).catch(() => {})));
    if (both[0].url() === both[1].url() && /\/game\/\d+$/.test(both[0].url())) met++;
    await Promise.all(both.map((page) => page.context().close()));
  }
  check(met === 10, `pressing together, ${met} of 10 pairs end up in one game`);
}

// ---- Your own tabs search on their own, and never pair with each other ----
{
  const kim = await person("kim");
  await lookFor(kim, 9);
  const kimsOtherTab = await person("kim's other tab", { context: kim.context() });
  check(await emptied(kimsOtherTab), "your other tab doesn't offer you your own search");
  await lookFor(kimsOtherTab, 9);
  await kim.waitForTimeout(500);
  check(pathOf(kim) === "/" && pathOf(kimsOtherTab) === "/", "two of your tabs searching the same size don't pair");
  const lee = await person("lee");
  await lee.locator("li", { hasText: "board 9" }).nth(1).waitFor();
  check((await openGames(lee)).length === 2, "someone else sees both tabs' searches");
  await kim.context().close();
}

// ---- A search that has just gone can't be taken, nor a board that isn't one ----
{
  const mo = await person("mo"), ned = await person("ned"), oz = await person("oz");
  await lookFor(mo, 13);
  // Oz's socket, opened by hand, notes the search; then Ned takes it first.
  await oz.evaluate(() => fetch("/api/guest", { method: "POST" }));
  const search = await oz.evaluate(
    () =>
      new Promise((resolve) => {
        window.raw = new WebSocket(`ws://${location.host}/ws/lobby`);
        window.raw.onmessage = (event) => {
          const message = JSON.parse(event.data);
          if (message.type === "lobby" && message.open.length > 0) resolve(message.open[0].search);
        };
      }),
  );
  await ned.locator("li", { hasText: "board 13" }).getByRole("button", { name: "Play" }).click();
  await ned.waitForURL(/\/game\/\d+$/);
  const refusal = (message) =>
    oz.evaluate(
      (message) =>
        new Promise((resolve) => {
          window.raw.onmessage = (event) => {
            const answer = JSON.parse(event.data);
            if (answer.type === "refused") resolve(answer.reason);
          };
          window.raw.send(JSON.stringify(message));
        }),
      message,
    );
  const gone = await refusal({ type: "take", search });
  check(gone === "gone", `taking a search that was just taken is refused as gone (${gone})`);
  const tooBig = await refusal({ type: "search", size: 10 });
  check(tooBig === "badSize", `a board of 10 is refused (${tooBig})`);
}

// ---- One tab can't take two open games while its first notice is slow ----
{
  const pat = await person("pat"), quin = await person("quin");
  await lookFor(pat, 9);
  await lookFor(quin, 13);
  const rex = await person("rex");
  // Rex's lobby socket holds back the first "game started", as if it were slow.
  let held = false;
  await rex.routeWebSocket(/\/ws\/lobby/, (ws) => {
    const server = ws.connectToServer();
    ws.onMessage((message) => server.send(message));
    server.onMessage((message) => {
      if (!held && String(message).includes('"gameStarted"')) {
        held = true;
        return;
      }
      ws.send(message);
    });
  });
  await rex.reload();
  await rex.locator("li", { hasText: "board 13" }).waitFor();
  await rex.locator("li", { hasText: "board 9" }).getByRole("button", { name: "Play" }).click();
  await pat.waitForURL(/\/game\/\d+$/);
  await rex.locator("li", { hasText: "board 13" }).getByRole("button", { name: "Play" }).click();
  await rex.waitForURL(pat.url(), { timeout: 5000 }).catch(() => {});
  await quin.waitForTimeout(1000);
  check(rex.url() === pat.url(), "a second Play from a paired tab is answered with its first game, which it opens");
  check(
    pathOf(quin) === "/" && (await quin.getByText("Looking for a game on a board 13").isVisible()),
    "the second listing's player isn't paired, and still looks",
  );
}

await done();
