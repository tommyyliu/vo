// Accounts and guests: an account plays as itself, a guest gets an alliterative name and a name tag,
// and a Play tab's search ends when another tab signs up as a different player. Signing up from a
// page's header comes back to that page. The sign-up and log-in forms say a broken rule at its
// field, and a username or email that's taken at its field too. Another site's page can't sign anyone
// out or make them someone else, and one address can't make guests or guess at passwords for ever.

import { ELSEWHERE, SITE, api, becomeGuest, check, done, fromAnAddress, lookFor, nameOf, newPage, person, play, refusal, signUp, stillLooking, yourMenu } from "./lib.mjs";

/** A guest's name: two capitalized words that start with the same letter, maybe with a number. */
const GUEST_NAME = /^([A-Z])[a-z]+ \1[a-z]+( \d+)?$/;

// ---- The sign-up form says what's wrong at the field ----
{
  const page = await newPage("sign-up rules");
  await page.goto(`${SITE}/signup`);
  const said = (field) => page.getByRole("textbox", { name: field }).getAttribute("aria-invalid");
  await page.getByLabel("Username").fill("odd otter");
  const space = page.getByText("No spaces: letters, digits, - or _");
  check((await space.isVisible()) && (await said("Username")) === "true", "a space in a username is said at once, under the field");
  await page.getByLabel("Password").fill("short");
  check(!(await page.getByText("At least 8 characters").isVisible()), "a short password isn't said while it's typed");
  await page.getByLabel("Email").focus();
  check(await page.getByText("At least 8 characters").isVisible(), "but is once the field is left");
  await page.getByRole("button", { name: "Sign up" }).click();
  check(
    (await page.getByText("Enter your email address").isVisible()) && new URL(page.url()).pathname === "/signup",
    "sending says every problem left, and sends nothing",
  );
  await page.getByLabel("Username").fill("odd_otter");
  check(!(await space.isVisible()), "and a problem fixed goes away");
  await page.context().close();
}

// ---- An account, and a guest ----
{
  const account = await person("account");
  const name = `acct${Date.now() % 1e6}`;
  const signup = await api(account, "POST", "/signup", { name, email: `${name}@example.com`, password: "a long password" });
  check(signup.status === 201, "signing up works");
  const made = await api(account, "POST", "/challenges", { size: 9 });
  const me = JSON.parse((await api(account, "GET", "/me")).text);
  check(made.status === 201 && me.name === name && me.guest === false, "an account makes a link as itself, not as a new guest");
  const spaced = await api(await person("squatter"), "POST", "/signup", { name: "Odd Otter", email: `g${Date.now()}@example.com`, password: "a long password" });
  check(refusal(spaced) === "badName", "an account's name can't have a space, as a guest's does");
  const taken = await api(await person("copycat"), "POST", "/signup", { name, email: `other${name}@example.com`, password: "a long password" });
  check(refusal(taken) === "nameTaken", "a name someone has is taken");
  const wrong = await api(await person("forgetful"), "POST", "/login", { email: `${name}@example.com`, password: "not the password" });
  check(wrong.status === 401 && refusal(wrong) === "wrongLogin", "a wrong password is refused, without saying which part was wrong");

  // The forms, for what only the server knows.
  const form = await newPage("taken");
  await form.goto(`${SITE}/signup`);
  await form.getByLabel("Username").fill(name);
  await form.getByLabel("Email").fill(`new${name}@example.com`);
  await form.getByLabel("Password").fill("a long password");
  await form.getByRole("button", { name: "Sign up" }).click();
  const takenSaid = form.getByText("That username is taken");
  await takenSaid.waitFor();
  check((await form.getByLabel("Username").getAttribute("aria-invalid")) === "true", "a username that's taken is said at its field");
  await form.getByLabel("Username").fill(`${name}x`);
  check(!(await takenSaid.isVisible()), "until it's changed");

  await form.goto(`${SITE}/login`);
  await form.getByRole("button", { name: "Log in" }).click();
  check(
    (await form.getByText("Enter your email address").isVisible()) && (await form.getByText("Enter your password").isVisible()),
    "logging in with nothing typed says so at each field, not in the browser's own bubbles",
  );
  await form.getByLabel("Email").fill(`${name}@example.com`);
  await form.getByLabel("Password").fill("not the password");
  await form.getByRole("button", { name: "Log in" }).click();
  const wrongSaid = form.getByText("The email or the password is wrong.");
  await wrongSaid.waitFor();
  await form.getByLabel("Password").fill("a long password");
  check(!(await wrongSaid.isVisible()), "a refusal under the form goes once something's typed again");
  await form.context().close();

  const stays = await becomeGuest(account);
  check(stays.status === 200 && stays.me.name === name && !stays.me.guest, "an account asking to be a guest stays itself");

  const guest = await person("guest");
  const madeGuest = await becomeGuest(guest);
  check(madeGuest.status === 201 && madeGuest.me.guest && GUEST_NAME.test(madeGuest.me.name), `a guest is made with an alliterative name: "${madeGuest.me.name}"`);
  const again = await becomeGuest(guest);
  check(again.status === 200 && again.me.name === madeGuest.me.name, "asking again keeps the same guest");
  await guest.goto(`${SITE}/`);
  await guest.getByRole("button", { name: `You: ${madeGuest.me.name}` }).waitFor();
  const menu = await yourMenu(guest);
  check(
    (await menu.getByRole("link", { name: madeGuest.me.name }).isVisible()) &&
      (await menu.locator('[aria-label="guest"]').count()) === 1 &&
      (await menu.getByRole("link", { name: "Sign up" }).isVisible()),
    "the header's menu shows a guest, with the name tag, and the way to an account",
  );
}

// ---- Signing up in another tab ends the guest's search ----
{
  const mine = await newPage("play tab");
  await mine.goto(`${SITE}/`);
  await lookFor(mine, 12);

  const name = `acct${Date.now() % 1e6}`;
  const signup = await newPage("sign-up tab", { context: mine.context() });
  await signup.goto(`${SITE}/signup`);
  await signup.getByLabel("Username").fill(name);
  await signup.getByLabel("Email").fill(`${name}@example.com`);
  await signup.getByLabel("Password").fill("a long password");
  await signup.getByRole("button", { name: "Sign up" }).click();
  await signup.waitForURL(`${SITE}/`);

  await mine.getByRole("button", { name: `You: ${name}` }).waitFor();
  const menu = await yourMenu(mine);
  check(
    (await menu.getByRole("link", { name }).isVisible()) &&
      (await menu.locator('[aria-label="guest"]').count()) === 0 &&
      (await menu.getByRole("button", { name: "Log out" }).isVisible()) &&
      !(await menu.getByRole("link", { name: "Sign up" }).isVisible()),
    "and the header's menu shows the account, with the way out",
  );
  await mine.getByRole("button", { name: "Play online" }).waitFor();
  const other = await person("someone else");
  await lookFor(other, 12);
  check(await stillLooking(other), "signing up ends the guest's search without starting one for the new account");
  // The other is a guest, whose games are casual: only a casual search meets theirs.
  await mine.getByLabel("Casual", { exact: true }).check();
  await play(mine, 12);
  await mine.waitForURL(/\/game\/\d+$/);
  await other.waitForURL(mine.url(), { timeout: 5000 });
  check(true, "the new account searches once it presses Play online, and is paired");
}

// ---- Signing up comes back to the page it was asked from ----
{
  const reader = await newPage("ladder reader");
  await reader.goto(`${SITE}/ladder?size=12`);
  await (await yourMenu(reader)).getByRole("link", { name: "Log in" }).click();
  await reader.waitForURL(/\/login\?/);
  // No account yet: on to signing up, from the Log in page.
  await reader.getByRole("main").getByRole("link", { name: "Sign up" }).click();
  const name = `acct${Date.now() % 1e6}`;
  await reader.getByLabel("Username").fill(name);
  await reader.getByLabel("Email").fill(`${name}@example.com`);
  await reader.getByLabel("Password").fill("a long password");
  await reader.getByRole("button", { name: "Sign up" }).click();
  await reader.waitForURL(`${SITE}/ladder?size=12`);
  await reader.getByRole("button", { name: `You: ${name}` }).waitFor();
  check(true, "signing up from the ladder's header, by way of Log in, comes back to the ladder at 12");
}

// ---- A page on another site can't change who a browser plays as ----
{
  const player = await person("signed in");
  const name = await signUp(player);
  /** Posts a form to the API from a page on another site, as any page can, and answers the status it met. */
  const postedElsewhere = async (path) => {
    const other = await newPage("another site", { context: player.context() });
    await other.goto(`${ELSEWHERE}/lessons`);
    const [answer] = await Promise.all([
      other.waitForResponse((response) => response.url() === `${SITE}/api${path}`),
      other.evaluate((action) => {
        const form = document.createElement("form");
        Object.assign(form, { method: "post", action });
        document.body.append(form);
        form.submit();
      }, `${SITE}/api${path}`),
    ]);
    await other.close();
    return answer.status();
  };
  const made = await postedElsewhere("/guest"), out = await postedElsewhere("/logout");
  check(made === 403 && out === 403 && (await nameOf(player)) === name, `a form on another site neither makes a guest of them nor signs them out (${made}, ${out})`);
}

// ---- One address has only so many guests, and so many tries at a password ----
{
  const [here, there] = [fromAnAddress(), fromAnAddress()];
  const asked = (path, headers, body) =>
    fetch(`${SITE}/api${path}`, { method: "POST", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify(body) }).then(({ status }) => status);
  /** What asking `times` times at once is answered, as how many of each status. */
  const tally = async (times, ask) => {
    const counts = {};
    for (const status of await Promise.all(Array.from({ length: times }, ask))) counts[status] = (counts[status] ?? 0) + 1;
    return counts;
  };
  const guests = await tally(60, () => asked("/guest", here));
  check(guests[201] === 50 && guests[429] === 10, `one address is made 50 guests at once, and no more (${JSON.stringify(guests)})`);
  check((await asked("/guest", there)) === 201, "while another is made one");
  const guesses = await tally(40, () => asked("/login", here, { email: "nobody@example.com", password: "a guess" }));
  check(guesses[401] === 30 && guesses[429] === 10, `and has 30 tries at a password at once (${JSON.stringify(guesses)})`);
}

await done();
