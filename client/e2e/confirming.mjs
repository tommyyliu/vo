// Confirming an email address (server/src/confirming.rs). A new account's own profile asks it to
// confirm, and can send the link again, but not twice in a minute. Opening the link confirms, in any
// browser, and the banner goes; a link works once, and not after two days. Others never see it.
//
// The server here has no key to send email with, so a link's token is written straight into the
// database, as one sent would be.

import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { DB, SITE, api, check, done, newPage, person, refusal, signUp } from "./lib.mjs";

/** A link for `name`'s address, made `age` ago: its token, as the email would hold it. */
function linkFor(name, age = "0 seconds") {
  const token = randomBytes(32).toString("hex");
  execFileSync("psql", ["-d", DB, "-qc", `
    insert into confirmation (token_hash, subject, created)
    values (sha256('${token}'::bytea), '${name.toLowerCase()}@example.com', now() - interval '${age}')`]);
  return token;
}

const banner = (page) => page.getByRole("heading", { name: "Confirm your email address" });
const profileOf = (name) => `${SITE}/player/${encodeURIComponent(name)}`;

const you = await person("you");
const name = await signUp(you);

// ---- Your profile asks you to confirm; nobody else's does ----
{
  const me = JSON.parse((await api(you, "GET", "/me")).text);
  check(me.unconfirmed === `${name.toLowerCase()}@example.com`, "a new account has its address to confirm");
  await you.goto(profileOf(name));
  await banner(you).waitFor();
  check(await you.getByText(`${name.toLowerCase()}@example.com`).isVisible(), "your profile asks you to confirm, saying where the link went");

  const other = await person("other");
  await other.goto(profileOf(name));
  await other.getByRole("heading", { name }).waitFor();
  check(!(await banner(other).isVisible()), "someone else looking at it isn't asked");
  await other.context().close();
}

// ---- Sending it again ----
{
  // Signing up sent one a moment ago.
  await you.getByRole("button", { name: "Send it again" }).click();
  await you.getByRole("alert").waitFor();
  check((await you.getByRole("alert").innerText()).includes("Wait a minute"), "another can't be sent straight after the first");

  execFileSync("psql", ["-d", DB, "-qc", `
    update confirmation set created = now() - interval '2 minutes'
    where subject = '${name.toLowerCase()}@example.com'`]);
  await you.reload();
  await you.getByRole("button", { name: "Send it again" }).click();
  await you.getByRole("status").waitFor();
  check(await you.getByRole("button", { name: "Sent" }).isDisabled(), "a minute later it can, once");
}

// ---- Links that don't work ----
{
  const page = await newPage("old link");
  await page.goto(`${SITE}/confirm?token=${linkFor(name, "3 days")}`);
  await page.getByRole("alert").waitFor();
  check((await page.getByRole("alert").innerText()).includes("expired"), "a link from three days ago doesn't work");
  check(new URL(page.url()).search === "", "the token is taken out of the address");

  const nonsense = await api(page, "POST", "/confirm", { token: "f".repeat(64) });
  check(refusal(nonsense) === "badLink", "nor does one never sent");
  await page.context().close();
}

// ---- Opening the link, in another browser ----
{
  const token = linkFor(name);
  const elsewhere = await newPage("elsewhere");
  await elsewhere.goto(`${SITE}/confirm?token=${token}`);
  const said = elsewhere.getByText("Your email address is confirmed");
  await said.waitFor({ timeout: 5000 }).catch(() => {});
  check(await said.isVisible(), "opening the link confirms, without being signed in");
  await elsewhere.getByRole("link", { name: "Go to your profile" }).click();
  await elsewhere.getByRole("heading", { name }).waitFor();
  check(new URL(elsewhere.url()).pathname === `/player/${name}`, "and leads to the profile");

  const again = await api(elsewhere, "POST", "/confirm", { token });
  check(refusal(again) === "badLink", "a link works only once");
  await elsewhere.context().close();

  await you.reload();
  await you.getByRole("heading", { name }).waitFor();
  check(!(await banner(you).isVisible()), "and your profile stops asking");
  const me = JSON.parse((await api(you, "GET", "/me")).text);
  check(me.unconfirmed === null, "the address is confirmed");
  check(refusal(await api(you, "POST", "/confirm/again")) === "nothingToConfirm", "and no more links are sent");
}

await done();
