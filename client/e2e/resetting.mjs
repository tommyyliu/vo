// Setting a forgotten password again (server/src/resetting.rs). The log-in page leads to asking for a
// link, which answers the same whether the address has an account or not, and sends at most one a
// minute and five a day. Opening the link and choosing a password logs in there and out everywhere
// else, confirms the address, and uses up every link sent for it. A link works once, and not after an
// hour.
//
// The server here has no key to send email with, so a link's token is written straight into the
// database, as one sent would be.

import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { DB, SITE, api, check, done, nameOf, newPage, person, refusal, signUp } from "./lib.mjs";

const sql = (query) => execFileSync("psql", ["-d", DB, "-qtAc", query]).toString().trim();

/** A link for `name`'s address, made `age` ago: its token, as the email would hold it. */
function linkFor(name, age = "0 seconds") {
  const token = randomBytes(32).toString("hex");
  sql(`insert into password_reset (token_hash, subject, created)
       values (sha256('${token}'::bytea), '${name.toLowerCase()}@example.com', now() - interval '${age}')`);
  return token;
}

const linksSentTo = (name) => Number(sql(`select count(*) from password_reset where subject = '${name.toLowerCase()}@example.com'`));

const you = await person("you");
const name = await signUp(you);

// ---- Asking for a link, from the log-in page ----
{
  const page = await newPage("forgetful");
  await page.goto(`${SITE}/login`);
  await page.getByRole("link", { name: "Forgot your password?" }).click();
  await page.getByRole("heading", { name: "Forgot your password?" }).waitFor();
  await page.getByRole("button", { name: "Send a link" }).click();
  check(await page.getByText("Enter your email address").isVisible(), "an empty email is said, and nothing is sent");

  await page.getByLabel("Email").fill(`${name}@example.com`);
  await page.getByRole("button", { name: "Send a link" }).click();
  await page.getByRole("status").waitFor();
  check((await page.getByRole("status").innerText()).includes("on its way"), "asking says a link is on its way");
  check(linksSentTo(name) === 1, "and one is made for the account's address");

  const nobody = await api(page, "POST", "/reset/ask", { email: `nobody-${name}@example.com` });
  const twice = await api(page, "POST", "/reset/ask", { email: `${name}@example.com` });
  check(twice.status === 204 && linksSentTo(name) === 1, "asking again straight away answers the same, and sends no other");
  check(nobody.status === 204, "an address with no account answers the same too");

  // Four more a minute apart, as if sent through the day: five is the day's last.
  for (let sent = 1; sent <= 4; sent++) {
    sql(`update password_reset set created = created - interval '2 minutes' where subject = '${name.toLowerCase()}@example.com'`);
    await api(page, "POST", "/reset/ask", { email: `${name}@example.com` });
  }
  check(linksSentTo(name) === 5, "asked for through the day, links go, five of them");
  sql(`update password_reset set created = created - interval '2 minutes' where subject = '${name.toLowerCase()}@example.com'`);
  const sixth = await api(page, "POST", "/reset/ask", { email: `${name}@example.com` });
  check(sixth.status === 204 && linksSentTo(name) === 5, "and a sixth that day isn't sent, though the answer is the same");
  sql(`update password_reset set created = created - interval '1 day' where subject = '${name.toLowerCase()}@example.com'`);
  await api(page, "POST", "/reset/ask", { email: `${name}@example.com` });
  check(linksSentTo(name) === 1, "the next day one goes again, and the day before's are cleared out");
  await page.context().close();
}

// ---- Links that don't work ----
{
  const page = await newPage("old link");
  await page.goto(`${SITE}/reset?token=${linkFor(name, "2 hours")}`);
  await page.getByLabel("New password").fill("a newer password");
  check(new URL(page.url()).search === "", "the token is taken out of the address");
  await page.getByRole("button", { name: "Set password" }).click();
  await page.getByRole("alert").waitFor();
  check((await page.getByRole("alert").innerText()).includes("expired"), "a link from two hours ago doesn't work");
  check(await page.getByRole("button", { name: "Send a link" }).isVisible(), "and the page offers to send another");

  const nonsense = await api(page, "POST", "/reset", { token: "f".repeat(64), password: "a newer password" });
  check(refusal(nonsense) === "badLink", "nor does one never sent");
  await page.context().close();
}

// ---- Opening the link, in another browser ----
{
  const token = linkFor(name);
  const elsewhere = await newPage("elsewhere");
  await elsewhere.goto(`${SITE}/reset?token=${token}`);
  await elsewhere.getByLabel("New password").fill("short");
  await elsewhere.getByRole("button", { name: "Set password" }).click();
  check(await elsewhere.getByText("At least 8 characters").isVisible(), "a password too short is said at its field");
  const tooShort = await api(elsewhere, "POST", "/reset", { token, password: "short" });
  check(refusal(tooShort) === "badPassword", "and refused, leaving the link working");

  await elsewhere.getByLabel("New password").fill("a newer password");
  await elsewhere.getByRole("button", { name: "Set password" }).click();
  await elsewhere.getByText("Your password is changed").waitFor();
  check((await nameOf(elsewhere)) === name, "setting it logs in there");
  check(refusal(await api(elsewhere, "POST", "/reset", { token, password: "another password" })) === "badLink", "a link works only once");
  check(linksSentTo(name) === 0, "and every other link sent for the account stops working");
  await elsewhere.context().close();

  check(refusal(await api(you, "GET", "/me")) === "notSignedIn", "every other browser is logged out");
  const old = await api(you, "POST", "/login", { email: `${name}@example.com`, password: "a long password" });
  check(refusal(old) === "wrongLogin", "the old password no longer works");
  const fresh = await api(you, "POST", "/login", { email: `${name}@example.com`, password: "a newer password" });
  check(fresh.status === 200, "the new one does");
  const me = JSON.parse((await api(you, "GET", "/me")).text);
  check(me.unconfirmed === null, "and the address is confirmed, as the link reached it");
}

await done();
