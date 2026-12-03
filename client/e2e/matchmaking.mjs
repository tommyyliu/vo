// Matchmaking, where a search lives only as long as its Play page: Play online pairs people whose
// searches fit (one size), one of them drawn to move first; everyone sees who's waiting, and can
// take their game; leaving or reloading ends a search at once; people pressing together meet; your
// own tabs never pair; and a paired tab whose news is slow is sent its game when it next asks. A
// search that should have gone is checked by someone else searching the same and being left to
// wait.

import { check, done, lookFor, nameOf, pathOf, person, play, sizeSlider, stillLooking, text, yourMenu } from "./lib.mjs";

/** A page's list of who's waiting. */
const waitingList = (page) => page.getByRole("region", { name: /^Waiting now/ });

/** Waits for a page to be in a game, and answers whether it's that page's move there. */
async function toMove(page) {
  await page.getByText(/Your move|Waiting for/).waitFor();
  return (await text(page)).includes("Your move");
}

// ---- Play online pairs two people ----
{
  const ann = await person("ann"), ben = await person("ben");
  await lookFor(ann, 9);
  check(/Looking for a size 9 game · \d:\d\d/.test(await text(ann)), "the first to press waits");
  check(await sizeSlider(ann).isDisabled(), "while she waits, the size she's looking for can't be changed");
  await play(ben, 9);
  await ben.waitForURL(/\/game\/\d+$/);
  await ann.waitForURL(ben.url(), { timeout: 5000 });
  check(true, "the second to press is paired with her, and her page follows");
  const turns = [await toMove(ann), await toMove(ben)];
  check(turns.filter(Boolean).length === 1, "one of them has the first move, the other waits");
}

// ---- Who's waiting: everyone sees each search, and can take its game ----
{
  const mo = await person("mo"), nat = await person("nat");
  await lookFor(mo, 13);
  const mosName = await nameOf(mo);
  const row = waitingList(nat).getByRole("listitem").filter({ hasText: mosName });
  await row.waitFor();
  check((await row.innerText()).includes("Size 13 · Casual"), "someone else's search is listed, with its size");
  const mine = waitingList(mo).getByRole("listitem");
  check(
    (await mine.filter({ hasText: mosName }).count()) === 0 && (await mine.first().innerText()).startsWith("You"),
    "your own heads your list, as You",
  );
  await row.getByRole("button", { name: `Play ${mosName}` }).click();
  await nat.waitForURL(/\/game\/\d+$/);
  await mo.waitForURL(nat.url(), { timeout: 5000 });
  check(true, "Play takes their game, though nobody had pressed Play online");
}

// ---- Sizes, and Cancel ----
{
  const cal = await person("cal"), dee = await person("dee"), eve = await person("eve");
  await lookFor(cal, 13);
  await lookFor(dee, 9);
  check(await stillLooking(cal), "size 9 doesn't pair with a size 13 search: both wait");
  await play(eve, 13);
  await eve.waitForURL(/\/game\/\d+$/);
  await cal.waitForURL(eve.url(), { timeout: 5000 });
  check(true, "a second size 13 search pairs with the first");
  check(await stillLooking(dee), "and the size 9 search still waits");
  // Closed, or its search would wait on for the searches below.
  await dee.context().close();

  const hal = await person("hal");
  await lookFor(hal, 19);
  await hal.getByRole("button", { name: "Cancel" }).click();
  await hal.getByRole("button", { name: "Play online" }).waitFor();
  const jo = await person("jo");
  await lookFor(jo, 19);
  check(await stillLooking(jo), "cancelling ends the search: someone searching the same size waits");
  await jo.context().close();
}

// ---- Leaving, reloading or closing ends a search at once ----
{
  const kim = await person("kim"), lee = await person("lee");
  const leeWaitsAlone = async () => {
    await lookFor(lee, 19);
    const alone = await stillLooking(lee);
    await lee.getByRole("button", { name: "Cancel" }).click();
    await lee.getByRole("button", { name: "Play online" }).waitFor();
    return alone;
  };

  await lookFor(kim, 19);
  await kim.reload();
  await kim.getByRole("button", { name: "Play online" }).waitFor();
  check(await leeWaitsAlone(), "a reload ends the search at once");

  await lookFor(kim, 19);
  await (await yourMenu(kim)).getByRole("link", { name: "Log in" }).click();
  await kim.waitForURL(/\/login$/);
  check(await leeWaitsAlone(), "leaving the page for another ends the search at once");

  await kim.goBack();
  await kim.getByRole("button", { name: "Play online" }).waitFor();
  await lookFor(kim, 19);
  await kim.context().close();
  check(await leeWaitsAlone(), "closing the tab ends the search at once");
  await lee.context().close();
}

// ---- People pressing at the same moment meet, every time ----
{
  let met = 0;
  for (let pair = 0; pair < 10; pair++) {
    const both = [await person("mo"), await person("ned")];
    await Promise.all(both.map((page) => page.getByRole("button", { name: "Play online" }).click()));
    await Promise.all(both.map((page) => page.waitForURL(/\/game\/\d+$/, { timeout: 5000 }).catch(() => {})));
    if (both[0].url() === both[1].url() && /\/game\/\d+$/.test(both[0].url())) met++;
    await Promise.all(both.map((page) => page.context().close()));
  }
  check(met === 10, `pressing together, ${met} of 10 pairs end up in one game`);
}

// ---- Your own tabs search on their own, and never pair with each other ----
{
  const oz = await person("oz");
  await lookFor(oz, 9);
  const ozsOtherTab = await person("oz's other tab", { context: oz.context() });
  await lookFor(ozsOtherTab, 9);
  check(await stillLooking(oz), "two of your tabs searching the same size don't pair");
  const pat = await person("pat");
  await play(pat, 9);
  await pat.waitForURL(/\/game\/\d+$/);
  await oz.waitForURL(pat.url(), { timeout: 5000 });
  check(pathOf(ozsOtherTab) === "/", "someone else pairs with the first of them, and the other tab still waits");
  await oz.context().close();
}

// ---- A board bigger than any game can have is refused ----
{
  const quin = await person("quin");
  await quin.evaluate(() => fetch("/api/guest", { method: "POST" }));
  const refused = await quin.evaluate(
    () =>
      new Promise((resolve) => {
        const raw = new WebSocket(`ws://${location.host}/ws/lobby`);
        raw.onopen = () => raw.send(JSON.stringify({ type: "search", size: 20, rated: false }));
        raw.onmessage = (event) => {
          const answer = JSON.parse(event.data);
          if (answer.type === "refused") resolve(answer.reason);
        };
        // A message the server can't read gets no answer at all: this fails, rather than waits forever.
        setTimeout(() => resolve("no answer"), 5000);
      }),
  );
  check(refused === "badSize", `a board of 20 is refused (${refused})`);
}

// ---- A paired tab whose news is slow is sent its game when it next asks ----
{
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
  await rex.getByRole("button", { name: "Play online" }).waitFor();
  const sam = await person("sam"), tess = await person("tess");
  await lookFor(sam, 9);
  await lookFor(tess, 13);
  // Paired with Sam, Rex doesn't hear of it, gives up joining, and cancels: he's sent his game.
  await play(rex, 9);
  await sam.waitForURL(/\/game\/\d+$/);
  await rex.waitForURL(sam.url(), { timeout: 8000 }).catch(() => {});
  check(held && rex.url() === sam.url(), "a paired tab whose news was slow is sent its game when it next asks");
  check(await stillLooking(tess), "and nobody else is paired with it");
}

await done();
