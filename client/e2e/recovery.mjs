// Recovering a game whose "game started" was lost with a dropped connection, by the tab that was paired:
// a searcher and a taker both get to their game, even when the message that recovers it is lost too;
// another tab of the same player isn't pulled into a game it didn't make; and a tab back too late hears
// its game was called off. The losses are staged by routing a page's lobby socket through a proxy.

import { check, done, lookFor, newPage, pathOf, person, SITE, wait } from "./lib.mjs";

/**
 * A page on Play whose lobby socket runs through a proxy the test steers: it can swallow the next
 * message of a kind and cut the connection, cut it on demand, or turn new connections away for a while.
 */
async function steered(name, context) {
  const page = await newPage(name, { context });
  const proxy = { swallow: [], swallowed: [], refuseUntil: 0, cut: null, connections: 0 };
  await page.routeWebSocket(/\/ws\/lobby/, (ws) => {
    if (Date.now() < proxy.refuseUntil) return ws.close();
    proxy.connections++;
    const server = ws.connectToServer();
    const cut = () => {
      ws.close();
      server.close();
    };
    proxy.cut = cut;
    ws.onMessage((message) => server.send(message));
    server.onMessage((message) => {
      const kind = proxy.swallow[0];
      if (kind && String(message).includes(`"type":"${kind}"`)) {
        proxy.swallowed.push(proxy.swallow.shift());
        return cut();
      }
      ws.send(message);
    });
  });
  await page.goto(`${SITE}/`);
  await page.getByText("on this page now").waitFor();
  return { page, proxy };
}

// ---- A searcher whose news is lost finds the game on reconnecting ----
{
  const { page: ann, proxy } = await steered("ann");
  await lookFor(ann, 9);
  proxy.swallow = ["gameStarted"];
  const ben = await person("ben");
  await ben.getByRole("button", { name: "Play online" }).click();
  await ben.waitForURL(/\/game\/\d+$/);
  await ann.waitForURL(ben.url(), { timeout: 8000 }).catch(() => {});
  check(proxy.swallowed.length === 1 && ann.url() === ben.url(), "a searcher whose news was lost reaches the game on reconnecting");
}

// ---- A taker too, even when the message that recovers it is lost as well ----
{
  const cal = await person("cal");
  const { page: dee, proxy } = await steered("dee");
  await lookFor(cal, 9);
  await dee.locator("li", { hasText: "board 9" }).waitFor();
  proxy.swallow = ["gameStarted", "hello"];
  await dee.locator("li", { hasText: "board 9" }).getByRole("button", { name: "Play" }).click();
  await cal.waitForURL(/\/game\/\d+$/);
  await dee.waitForURL(cal.url(), { timeout: 12000 }).catch(() => {});
  check(
    proxy.swallowed.join() === "gameStarted,hello" && dee.url() === cal.url(),
    `with both the start and the recovering hello lost, the taker still reaches the game (${proxy.connections} connections)`,
  );
}

// ---- Another tab of the same player isn't pulled into a game it didn't make ----
{
  const { page: nine, proxy } = await steered("a tab searching for 9");
  await lookFor(nine, 9);
  const thirteen = await person("another tab, same player", { context: nine.context() });
  const eve = await person("eve");
  await lookFor(eve, 13);
  await thirteen.getByLabel("13", { exact: true }).check();
  await thirteen.getByRole("button", { name: "Play online" }).click();
  await thirteen.waitForURL(/\/game\/\d+$/);
  proxy.cut();
  await wait(2000);
  check(
    pathOf(nine) === "/" && (await nine.getByText("Looking for a game on a board 9").isVisible()),
    "after a drop, the tab searching for 9 stays and searches again, rather than opening the other tab's 13 game",
  );
  await nine.context().close();
}

// ---- A tab back too late hears its game was called off ----
{
  const { page: fay, proxy } = await steered("fay");
  await lookFor(fay, 19);
  const gil = await person("gil");
  await gil.locator("li", { hasText: "board 19" }).waitFor();
  proxy.swallow = ["gameStarted"];
  proxy.refuseUntil = Date.now() + 25_000;
  await gil.locator("li", { hasText: "board 19" }).getByRole("button", { name: "Play" }).click();
  await gil.waitForURL(/\/game\/\d+$/);
  await gil.getByText("so the game was called off").waitFor({ timeout: 30_000 });
  check(true, "the game is called off while its searcher is away");
  const told = await fay.getByText("Your game was called off").waitFor({ timeout: 15_000 }).then(() => true, () => false);
  check(
    told && pathOf(fay) === "/" && !(await fay.getByText("Looking for a game").isVisible()),
    "back too late, the page says its game was called off, and doesn't search again",
  );
}

await done();
