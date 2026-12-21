// Playing a friend by link: what can and can't be accepted, when, and by whom, at any size from 9 to
// 19; the maker waiting on Play; links that are closed sending their friend to Play, which says so;
// and forty guests accepting one link at the same moment, which once stalled the whole server.

import { execFileSync } from "node:child_process";
import { DB, SITE, api, becomeGuest, check, done, fromAnAddress, host, person, refusal, sendALink, settingsDial } from "./lib.mjs";

const players = () => Number(execFileSync("psql", ["-d", DB, "-tAc", "select count(*) from player"]).toString().trim());

// ---- Accepting, and who may ----
{
  const maker = await person("maker"), friend = await person("friend"), other = await person("other");
  for (const page of [maker, friend, other]) await becomeGuest(page);
  const made = JSON.parse((await api(maker, "POST", "/challenges", { size: 11 })).text);
  check(refusal(await api(maker, "POST", `/challenges/${made.id}/accept`)) === "ownChallenge", "accepting your own link is refused");
  for (const size of [8, 20]) {
    const refused = await api(maker, "POST", "/challenges", { size });
    check(refused.status === 400 && refusal(refused) === "badSize", `a board of ${size} is refused`);
  }

  const early = await api(friend, "POST", `/challenges/${made.id}/accept`);
  check(early.status === 409 && refusal(early) === "notWaiting", "a link can't be accepted while its maker's page is closed");
  await host(maker, made.id);
  const first = JSON.parse((await api(friend, "POST", `/challenges/${made.id}/accept`)).text);
  const again = JSON.parse((await api(friend, "POST", `/challenges/${made.id}/accept`)).text);
  check(first.game === again.game, "accepting twice finds the same game");
  check(refusal(await api(other, "POST", `/challenges/${made.id}/accept`)) === "acceptedByOther", "a third person can't accept it");
  check(refusal(await api(maker, "POST", `/challenges/${made.id}/cancel`)) === "notCancellable", "an accepted link can't be cancelled");
  await maker.waitForURL(`${SITE}/game/${first.game}`);
  await maker.getByText("Size 11 · Casual").waitFor();
  check(true, "the maker's waiting page goes to the game, at the link's size between the usual ones");
  await maker.goto(`${SITE}/c/${made.id}`);
  await maker.waitForURL(`${SITE}/game/${first.game}`);
  check(true, "the maker reopening the link lands on the game");
}

// ---- What Voronoi Go is, said only to someone who's never played here ----
{
  const maker = await person("maker");
  const link = await sendALink(maker);
  const newcomer = await person("newcomer");
  await newcomer.goto(link);
  await newcomer.getByText("New to Voronoi Go?").waitFor();
  check(true, "a browser that's never played here is told what Voronoi Go is");
  const regular = await person("regular");
  await becomeGuest(regular);
  await regular.goto(link);
  await regular.getByRole("button", { name: "Accept" }).waitFor();
  await regular.waitForTimeout(300);
  check((await regular.getByText("New to Voronoi Go?").count()) === 0, "one that has played here isn't");
}

// ---- The maker waits on Play; a friend finds a link whose maker left ----
{
  const maker = await person("maker"), friend = await person("friend");
  const { me } = await becomeGuest(maker);
  await becomeGuest(friend);
  const made = JSON.parse((await api(maker, "POST", "/challenges", { size: 13 })).text);
  await maker.goto(`${SITE}/c/${made.id}`);
  await maker.waitForURL(`${SITE}/?link=${made.id}`);
  await maker.getByText("Waiting for your friend").waitFor();
  check((await maker.getByText("Size 13", { exact: true }).first().isVisible()) && (await settingsDial(maker).isDisabled()), "the maker opening their link waits on Play, at its size");
  await maker.reload();
  await maker.getByText("Waiting for your friend").waitFor();
  check(true, "and still waits after a reload");

  await maker.goto(`${SITE}/ladder`);
  await friend.goto(`${SITE}/c/${made.id}`);
  await friend.waitForURL(`${SITE}/`);
  const notice = friend.getByRole("status").filter({ hasText: `${me.name} isn't waiting any more.` });
  await notice.waitFor();
  check(true, "a friend opening a link whose maker left is sent to Play, which says so");
  await friend.reload();
  await friend.getByRole("button", { name: "Play online" }).waitFor();
  check(!(await notice.isVisible()), "and says it once: not again on a reload");
}

// ---- Cancelling, and links that lead nowhere ----
{
  const maker = await person("maker"), friend = await person("friend");
  await becomeGuest(maker);
  await becomeGuest(friend);
  const cancelled = JSON.parse((await api(maker, "POST", "/challenges", { size: 9 })).text);
  check(refusal(await api(friend, "POST", `/challenges/${cancelled.id}/cancel`)) === "notCancellable", "only the maker can cancel");
  check((await api(maker, "POST", `/challenges/${cancelled.id}/cancel`)).status === 204, "the maker cancels it");
  await friend.goto(`${SITE}/c/${cancelled.id}`);
  await friend.waitForURL(`${SITE}/`);
  await friend.getByRole("status").filter({ hasText: "isn't waiting any more." }).waitFor();
  check(true, "the friend opening a cancelled link is sent to Play, which says so");
  check(refusal(await api(friend, "POST", `/challenges/${cancelled.id}/accept`)) === "cancelled", "a cancelled link can't be accepted");

  const before = players();
  const visitor = await person("visitor");
  const refused = await api(visitor, "POST", `/challenges/${cancelled.id}/accept`);
  const visitorMe = await api(visitor, "GET", "/me");
  check(refusal(refused) === "notSignedIn" && players() === before && visitorMe.status === 401, "nobody can accept without a player, and isn't made one");
  await friend.goto(`${SITE}/c/000000000000`);
  await friend.getByText("There's no such challenge").waitFor();
  check(true, "a made-up link says there's no such challenge");

  const waiting = await visitor.evaluate(
    () =>
      new Promise((resolve) => {
        const ws = new WebSocket(`ws://${location.host}/ws/link/000000000000`);
        ws.onopen = () => resolve("opened");
        ws.onerror = () => resolve("refused");
      }),
  );
  check(waiting === "refused", "nobody signed in can wait on a link");
}

// ---- Forty guests accept one link at once ----
{
  const maker = await person("maker");
  const link = (await sendALink(maker)).split("/c/")[1];
  const guest = async () => (await fetch(`${SITE}/api/guest`, { method: "POST", headers: fromAnAddress() })).headers.get("set-cookie").split(";")[0];
  const takers = await Promise.all(Array.from({ length: 40 }, guest));
  const [{ name, value }] = await maker.context().cookies();

  const t0 = performance.now();
  const seconds = () => (performance.now() - t0) / 1000;
  const accepts = takers.map(async (cookie) => {
    const answer = await fetch(`${SITE}/api/challenges/${link}/accept`, { method: "POST", headers: { cookie } });
    return { status: answer.status, at: seconds() };
  });
  await new Promise((resolve) => setTimeout(resolve, 200));
  const asked = await fetch(`${SITE}/api/me`, { headers: { cookie: `${name}=${value}` } }).then((answer) => ({ status: answer.status, at: seconds() }));
  const answers = await Promise.all(accepts);
  const won = answers.filter((answer) => answer.status === 200).length;
  const told = answers.filter((answer) => answer.status === 409).length;
  const slowest = Math.max(...answers.map((answer) => answer.at));
  await maker.waitForURL(/\/game\/\d+$/, { timeout: 5000 }).catch(() => {});
  check(won === 1 && told === 39, `one of forty gets the game, the rest are told it's taken (${won}, ${told})`);
  check(slowest < 2 && asked.status === 200 && asked.at < 2, `nothing stalls: the slowest answer took ${slowest.toFixed(2)} s, and someone else's request ${asked.at.toFixed(2)} s`);
  check(/\/game\//.test(maker.url()), "the maker's page goes to the game");
}

await done();
