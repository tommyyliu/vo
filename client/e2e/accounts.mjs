// Accounts and guests: an account plays as itself, a guest gets an alliterative name and a name tag,
// and a Play tab's search ends when another tab signs up as a different player. Signing up from a
// page's header comes back to that page.

import { SITE, api, becomeGuest, check, done, lookFor, newPage, person, play, refusal, stillLooking } from "./lib.mjs";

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
  await lookFor(mine, 13);

  const name = `acct${Date.now() % 1e6}`;
  const signup = await newPage("sign-up tab", { context: mine.context() });
  await signup.goto(`${SITE}/signup`);
  await signup.getByLabel("Name").fill(name);
  await signup.getByLabel("Email").fill(`${name}@example.com`);
  await signup.getByLabel("Password").fill("a long password");
  await signup.getByRole("button", { name: "Sign up" }).click();
  await signup.waitForURL(`${SITE}/`);

  await mine.getByText(`Signed in as ${name}`).waitFor();
  await mine.getByRole("button", { name: "Play online" }).waitFor();
  const other = await person("someone else");
  await lookFor(other, 13);
  check(await stillLooking(other), "signing up ends the guest's search without starting one for the new account");
  // The other is a guest, whose games are casual: only a casual search meets theirs.
  await mine.getByLabel("Casual", { exact: true }).check();
  await play(mine, 13);
  await mine.waitForURL(/\/game\/\d+$/);
  await other.waitForURL(mine.url(), { timeout: 5000 });
  check(true, "the new account searches once it presses Play online, and is paired");
}

// ---- Signing up comes back to the page it was asked from ----
{
  const reader = await newPage("ladder reader");
  await reader.goto(`${SITE}/ladder?size=9`);
  await reader.getByRole("link", { name: "Log in" }).click();
  // No account yet: on to signing up, from the Log in page.
  await reader.getByRole("link", { name: "Sign up" }).last().click();
  const name = `acct${Date.now() % 1e6}`;
  await reader.getByLabel("Name").fill(name);
  await reader.getByLabel("Email").fill(`${name}@example.com`);
  await reader.getByLabel("Password").fill("a long password");
  await reader.getByRole("button", { name: "Sign up" }).click();
  await reader.waitForURL(`${SITE}/ladder?size=9`);
  await reader.getByText(`Signed in as ${name}`).waitFor();
  check(true, "signing up from the ladder's header, by way of Log in, comes back to the ladder at 9");
}

await done();
