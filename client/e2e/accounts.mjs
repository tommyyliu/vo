// Accounts and guests: an account plays as itself, a guest gets an alliterative name and a name tag,
// and a Play tab's search ends when another tab signs up as a different player.

import { SITE, api, becomeGuest, check, done, emptied, lookFor, newPage, person, refusal } from "./lib.mjs";

/** A guest's name: two capitalized words that start with the same letter, maybe with a number. */
const GUEST_NAME = /^([A-Z])[a-z]+ \1[a-z]+( \d+)?$/;

// ---- An account, and a guest ----
{
  const account = await person("account");
  const name = `acct${Date.now() % 1e6}`;
  const signup = await api(account, "POST", "/signup", { name, email: `${name}@example.com`, password: "a long password" });
  check(signup.status === 201, "signing up works");
  const made = await api(account, "POST", "/challenges", { size: 9, color: "random" });
  const me = JSON.parse((await api(account, "GET", "/me")).text);
  check(made.status === 201 && me.name === name && me.guest === false, "an account makes a link as itself, not as a new guest");
  const spaced = await api(await person("squatter"), "POST", "/signup", { name: "Odd Otter", email: `g${Date.now()}@example.com`, password: "a long password" });
  check(refusal(spaced) === "badName", "an account's name can't have a space, as a guest's does");
  const taken = await api(await person("copycat"), "POST", "/signup", { name, email: `other${name}@example.com`, password: "a long password" });
  check(refusal(taken) === "nameTaken", "a name someone has is taken");
  const wrong = await api(await person("forgetful"), "POST", "/login", { email: `${name}@example.com`, password: "not the password" });
  check(wrong.status === 401 && refusal(wrong) === "wrongLogin", "a wrong password is refused, without saying which part was wrong");
  const stays = await becomeGuest(account);
  check(stays.status === 200 && stays.me.name === name && !stays.me.guest, "an account asking to be a guest stays itself");

  const guest = await person("guest");
  const madeGuest = await becomeGuest(guest);
  check(madeGuest.status === 201 && madeGuest.me.guest && GUEST_NAME.test(madeGuest.me.name), `a guest is made with an alliterative name: "${madeGuest.me.name}"`);
  const again = await becomeGuest(guest);
  check(again.status === 200 && again.me.name === madeGuest.me.name, "asking again keeps the same guest");
  await guest.goto(`${SITE}/`);
  await guest.getByText("Playing as").waitFor();
  const tags = await guest.locator('nav:has-text("Playing as") [aria-label="guest"]').count();
  check((await guest.getByText(`Playing as ${madeGuest.me.name}`).count()) === 1 && tags === 1, "the Play page shows a guest, with the name tag");
}

// ---- Signing up in another tab ends the guest's search ----
{
  const mine = await newPage("play tab");
  await mine.goto(`${SITE}/`);
  await mine.getByText("on this page now").waitFor();
  await lookFor(mine, 13);
  const guest = (await mine.getByText("Playing as").innerText()).match(/Playing as (.+?) ·/)[1];
  const other = await person("someone else");
  await other.locator("li", { hasText: guest }).waitFor();
  check(true, `someone else sees the guest's search: ${guest}`);

  const name = `acct${Date.now() % 1e6}`;
  const signup = await newPage("sign-up tab", { context: mine.context() });
  await signup.goto(`${SITE}/signup`);
  await signup.getByLabel("Name").fill(name);
  await signup.getByLabel("Email").fill(`${name}@example.com`);
  await signup.getByLabel("Password").fill("a long password");
  await signup.getByRole("button", { name: "Sign up" }).click();
  await signup.waitForURL(`${SITE}/`);

  await mine.getByText(`Signed in as ${name}`).waitFor();
  check(await emptied(other), "signing up removes the guest's search without starting one for the new account");
  await mine.getByRole("button", { name: "Play online" }).waitFor();
  await lookFor(mine, 13);
  await other.locator("li", { hasText: name }).waitFor();
  check((await other.locator("li").count()) === 1, "the new account is listed after it explicitly starts a search");
}

await done();
