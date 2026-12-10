// Link previews (server/src/previews): what a chat app shows for a link here. Its crawler runs no
// scripts, so each page is read as served. Every page has the site's own tags; a game's, a
// challenge's and a player's page have tags about it instead, and a game's picture is its board.

import { SITE, api, becomeGuest, check, clickBoard, done, guestGame, newPage, stonesSoon } from "./lib.mjs";

/** A page as a crawler gets it: its preview tags, by property or name. */
async function tags(path) {
  const html = await (await fetch(`${SITE}${path}`)).text();
  const found = {};
  for (const [, key, value] of html.matchAll(/<meta (?:property|name)="([^"]+)" content="([^"]*)"/g)) found[key] = value;
  return { found, count: (html.match(/og:title/g) ?? []).length };
}

// ---- The site's own ----
{
  const { found, count } = await tags("/lessons");
  check(found["og:title"] === "Vo · Go without the grid" && count === 1, "a prerendered page has the site's tags, once");
  check(found["og:image"] === "https://playvo.org/preview/site", "with the site's picture");
}

// ---- A game, being played and then over ----
{
  const { black, white, game, blackName, whiteName } = await guestGame();
  const moves = [[0.5, 0.5], [0.3, 0.3], [0.7, 0.7]];
  for (const [k, [x, y]] of moves.entries()) {
    await clickBoard(k % 2 === 0 ? black : white, x, y);
    await stonesSoon(black, k + 1);
  }

  let { found, count } = await tags(`/game/${game}`);
  check(found["og:title"] === `${blackName} vs ${whiteName} · Vo` && count === 1, `a game's page is titled by its players, in place of the site's: "${found["og:title"]}"`);
  check(found["og:description"].includes("Being played now: move 4, ") && found["og:description"].includes(`${whiteName} to play`), "and says it's being played, and whose move it is");
  check(found["og:image"].endsWith(`/preview/game/${game}`), "its picture is its board");

  const picture = await fetch(`${SITE}/preview/game/${game}`);
  const bytes = new Uint8Array(await picture.arrayBuffer());
  check(picture.headers.get("content-type") === "image/png" && String.fromCharCode(...bytes.slice(1, 4)) === "PNG", "which is a PNG");
  check(picture.headers.get("cache-control") === "public, max-age=60", "kept only a minute while the game goes on");

  white.once("dialog", (dialog) => dialog.accept());
  await white.getByRole("button", { name: "Resign" }).click();
  await black.getByText("Resigned", { exact: true }).waitFor();
  ({ found } = await tags(`/game/${game}`));
  check(found["og:description"].includes(`${blackName} won by resignation after 3 moves.`), `once over, it says how it ended: "${found["og:description"]}"`);
  const over = await fetch(`${SITE}/preview/game/${game}`);
  check(over.headers.get("cache-control") === "public, max-age=86400", "and its picture may be kept a day");

  const site = await fetch(`${SITE}/preview/site`);
  check(site.headers.get("content-type") === "image/png", "the site's picture is a game's board");

  check((await fetch(`${SITE}/preview/game/999999999`)).status === 404, "a game that isn't there has no picture");
  ({ found } = await tags("/game/999999999"));
  check(found["og:title"] === "Vo · Go without the grid", "and its page keeps the site's tags");
}

// ---- A challenge's link, and a player ----
{
  const maker = await newPage("maker");
  await maker.goto(`${SITE}/`);
  const { me } = await becomeGuest(maker);
  const { id } = JSON.parse((await api(maker, "POST", "/challenges", { size: 13 })).text);
  const { found } = await tags(`/c/${id}`);
  check(found["og:title"] === `${me.name} invites you to a game of Vo`, `a challenge's link says who's inviting: "${found["og:title"]}"`);
  check(found["og:description"].startsWith("A game on a board 13 stones across."), "and at what size");

  const player = await tags(`/player/${encodeURIComponent(me.name)}`);
  check(player.found["og:title"] === `${me.name} · Vo`, "a player's page is titled by their name");
  check(player.found["og:url"].endsWith(`/player/${encodeURIComponent(me.name)}`), "with its own address");
}

await done();
