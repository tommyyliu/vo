// Ratings: a game found online between two accounts is rated, unless they ask for a casual one. A
// guest's games, and a game by link, never are. A rated game shows each side's rating as it begins
// and where it left them as it ends, and their profiles move with it. Play again, after it, looks
// for another rated game at its size.
// The ladder shows only settled ratings: 30 rated games, written into the database and rated
// again from scratch by `vo-server rerate`, settle two players, the stronger first.

import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { DB, SITE, accountGame, api, check, chooseSize, clickBoard, done, guestGame, newPage, person, play, sendALink, signUp } from "./lib.mjs";

const profileOf = async (page, name) => JSON.parse((await api(page, "GET", `/players/${encodeURIComponent(name)}`)).text);
/** A page's text with no-break spaces as plain ones. */
const said = async (page, selector) => (await page.locator(selector).innerText()).replaceAll(" ", " ");

// ---- A rated game ----
{
  const { black, white, blackName, whiteName } = await accountGame();
  // A seat sets its name and rating apart by layout, which reads back as a line break.
  const seatOf = async (side, name) => (await said(black, `section[aria-label="${side}: ${name}"]`)).replace(/\s+/g, " ");
  const blackSeat = await seatOf("Black", blackName), whiteSeat = await seatOf("White", whiteName);
  check(blackSeat.includes(`${blackName} 1500?`) && whiteSeat.includes(`${whiteName} 1500?`), `a rated game shows both ratings, new ones provisional: "${blackSeat}", "${whiteSeat}"`);

  await clickBoard(black, 0.5, 0.5);
  await white.getByText("Your move").waitFor();
  white.once("dialog", (dialog) => dialog.accept());
  await white.getByRole("button", { name: "Resign" }).click();
  await black.getByText(/^1\d{3}\? \+\d+$/).waitFor();
  const winner = await seatOf("Black", blackName), loser = await seatOf("White", whiteName);
  check(new RegExp(`^${blackName} 1\\d{3}\\? \\+\\d+ `).test(winner), `the winner's seat says where it left them: "${winner}"`);
  check(new RegExp(`^${whiteName} 1\\d{3}\\? −\\d+ `).test(loser), `and the loser's: "${loser}"`);

  const won = await profileOf(black, blackName);
  const at = (size) => won.ratings.find((r) => r.size === size).rating.rating;
  check(won.ratings.length === 1 && at(12) > 1500, "the winner's profile rises at the ladder's one size");
  check(won.ratings.every((r) => r.rating.provisional), "still provisional after one game");

  await black.getByRole("link", { name: "Play again" }).click();
  await black.getByText("Looking for a size 12 game").waitFor();
  check(new URL(black.url()).search === "", "Play again looks for another rated game at once, and the address says no more of it");
  const played = white.url();
  await white.getByRole("link", { name: "Play again" }).click();
  await white.waitForURL((url) => /^\/game\/\d+$/.test(url.pathname) && url.href !== played);
  const paired = await black.waitForURL(white.url(), { timeout: 5000 }).then(() => true, () => false);
  check(paired, "so both pressing it start another game together");
}

// ---- A game with a guest ----
{
  const { black, white, blackName } = await guestGame();
  check(!(await said(black, ".table")).includes("1500"), "a game between guests shows no ratings");
  await clickBoard(black, 0.5, 0.5);
  await white.getByText("Your move").waitFor();
  white.once("dialog", (dialog) => dialog.accept());
  await white.getByRole("button", { name: "Resign" }).click();
  await black.getByText("Resigned", { exact: true }).waitFor();
  check((await black.locator(".moved").count()) === 0 && (await profileOf(black, blackName)).ratings.length === 0, "nor moves any, and a guest has none");
}

// ---- Casual games ----
{
  /** Someone with a new account on the Play page, which offers them a rated game. */
  const account = async (tab) => {
    const page = await person(tab);
    const name = await signUp(page);
    await page.reload();
    return { page, account: name };
  };
  const guest = await person("guest");
  const casual = guest.getByText("Sign up for rated games.", { exact: true });
  await casual.waitFor();
  check(
    (await guest.getByLabel("Rated", { exact: true }).count()) === 0 && (await casual.getByRole("link", { name: "Sign up" }).count()) === 1,
    "a guest isn't offered a rated game: their games are casual, and Sign up is the way to rated ones",
  );

  // By link: casual, even between two accounts with Rated chosen.
  const maker = await account("maker"), friend = await account("friend");
  await friend.page.goto(await sendALink(maker.page));
  await friend.page.locator("dd", { hasText: "Casual" }).waitFor();
  const asking = await friend.page.getByRole("heading", { level: 1 }).innerText();
  check(/^\S+ \d+\?? wants to play$/.test(asking), `an account's link says its maker's rating at the size: "${asking}"`);
  await friend.page.getByRole("button", { name: "Accept" }).click();
  await friend.page.waitForURL(/\/game\/\d+$/);
  // Sides are drawn at random: the friend may have the first move.
  await friend.page.getByText(/Your move|Waiting for/).waitFor();
  check(!(await said(friend.page, ".table")).includes("1500"), "a link's game is casual, between accounts too");

  // Online: two accounts both asking for a casual game meet, and it isn't rated.
  const one = await account("one"), two = await account("two");
  for (const { page } of [one, two]) await page.getByLabel("Casual", { exact: true }).check();
  await play(one.page, 12);
  await one.page.getByText("Looking for a casual size 12 game").waitFor();
  await play(two.page, 12);
  await two.page.waitForURL(/\/game\/\d+$/);
  await one.page.waitForURL(two.page.url());
  await two.page.getByText(/Your move|Waiting for/).waitFor();
  check(!(await said(two.page, ".table")).includes("1500"), "nor does a casual game found online");
  const rating12 = (await profileOf(two.page, two.account)).ratings.find((r) => r.size === 12).rating;
  check(rating12.rating === 1500 && rating12.provisional, "and neither moves a rating");

  // Play again, after it, looks for a casual game too, and stays casual once cancelled.
  two.page.once("dialog", (dialog) => dialog.accept());
  await two.page.getByRole("button", { name: "Resign" }).click();
  await two.page.getByRole("link", { name: "Play again" }).click();
  await two.page.getByText("Looking for a casual size 12 game").waitFor();
  await two.page.getByRole("button", { name: "Cancel" }).click();
  check(await two.page.getByLabel("Casual", { exact: true }).isChecked(), "Play again after a casual game looks for another casual one, and Casual stays chosen");

  // A custom size, off the ladder, is casual for now: an account isn't offered a rated game there.
  const custom = await account("custom");
  await custom.page.getByLabel("Rated", { exact: true }).waitFor();
  await chooseSize(custom.page, 19);
  await custom.page.getByText("Custom games are casual for now.").waitFor();
  check((await custom.page.getByLabel("Rated", { exact: true }).count()) === 0, "a custom size offers no rated game, and says so");
  await custom.page.getByRole("button", { name: "Play online" }).click();
  await custom.page.getByText("Looking for a casual size 19 game").waitFor();
  check(true, "and Play online there looks for a casual game");
  await custom.page.getByRole("button", { name: "Cancel" }).click();
}

// ---- The ladder ----
{
  const page = await newPage("ladder");
  await page.goto(`${SITE}/`);
  const strong = await signUp(page);
  const other = await newPage("weak");
  await other.goto(`${SITE}/`);
  const weak = await signUp(other);
  // 30 finished rated games at size 12, the ladder's: the first player wins 22 of them.
  const quoted = (text) => `'${text.replaceAll("'", "''")}'`;
  execFileSync("psql", ["-d", DB, "-qc", `
    insert into game (black, white, size, komi, base_ms, increment_ms, rated, ended, ended_by, winner)
    select s.id, w.id, 12, 0.05, 600000, 10000, true, now() - make_interval(mins => 60 - n), 'resignation',
           case when n % 4 = 0 then 'W' else 'B' end
    from player s, player w, generate_series(1, 30) as n
    where s.name = ${quoted(strong)} and w.name = ${quoted(weak)}`]);
  execFileSync(fileURLToPath(new URL("../../target/debug/vo-server", import.meta.url)), ["rerate"], {
    env: { ...process.env, DATABASE_URL: `postgres://localhost/${DB}`, RUST_LOG: "warn" },
  });
  // Earlier runs' players are settled at 12 too, more of them every run: the ladder this reads holds
  // only this run's two, however many runs came before.
  execFileSync("psql", ["-d", DB, "-qc", `
    delete from rating where size = 12
      and player not in (select id from player where name in (${quoted(strong)}, ${quoted(weak)}))`]);
  const settled = (await profileOf(page, strong)).ratings.find((r) => r.size === 12).rating;
  check(!settled.provisional, `rerate rates the games, and 30 settle a rating (${Math.round(settled.rating)} ± ${Math.round(settled.deviation)})`);

  await page.goto(`${SITE}/ladder`);
  const twelve = page.getByRole("region", { name: "Size 12" });
  check((await page.getByRole("region").count()) === 1, "there's one ladder, at the standard size");
  const rows = twelve.getByRole("listitem");
  await rows.first().waitFor();
  const all = twelve.getByRole("button", { name: /^All \d+$/ });
  if (await all.count()) await all.click();
  const names = await rows.evaluateAll((items) => items.map((item) => item.querySelector("a").innerText.trim()));
  const [strongAt, weakAt] = [names.indexOf(strong), names.indexOf(weak)];
  check(strongAt >= 0 && weakAt > strongAt, `the ladder lists settled players, the stronger first (${strongAt + 1}, ${weakAt + 1})`);
  // Your row is outlined, and says so only to a screen reader.
  // Marked once the page knows who you are, which may come after the ladder.
  const yours = rows.filter({ has: page.getByText("(you)", { exact: true }) });
  await yours.first().waitFor();
  check(
    (await yours.count()) === 1 &&
      (await yours.getByRole("link").innerText()) === strong &&
      (await yours.evaluate((row) => getComputedStyle(row).borderTopStyle)) === "solid" &&
      (await yours.locator(".visually-hidden").innerText()).trim() === "(you)",
    "and outlines your own row",
  );

  // Their place on the ladder, on their profile, opens the ladder at that size.
  await page.goto(`${SITE}/player/${encodeURIComponent(strong)}`);
  await page.getByRole("link", { name: "1st on the ladder" }).click();
  await page.waitForURL(`${SITE}/ladder?size=12`);
  check(true, "a profile's place on the ladder opens the ladder at its size");
}

await done();
