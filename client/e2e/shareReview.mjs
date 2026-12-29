// A review shared by link: follow live, explore a variation, then read it after the host leaves.
import { SITE, check, done, newPage, pathOf, wait } from "./lib.mjs";

const button = (page, name) => page.getByRole("button", { name, exact: true });
const move = (page, title) => page.getByRole("heading", { name: title, exact: true }).waitFor();
const host = await newPage("host");
await host.goto(`${SITE}/analysis`);
await host.locator("input[type=file]").setInputFiles({
  name: "opening.sgf",
  mimeType: "application/x-go-sgf",
  buffer: Buffer.from("(;GM[VO]RA[0.05]KM[0.09];B[0.2,0.5](;W[0.7,0.5])(;W[0.3,0.3]C[Look at the corner.]))"),
});
await move(host, "Move 2");
await button(host, "Save as review").first().click();
await host.waitForURL(/\/review\//);
await button(host, "Pass").waitFor();
const path = pathOf(host);
const name = await host.evaluate(async () => (await (await fetch("/api/me")).json()).name);
const profile = `${SITE}/player/${encodeURIComponent(name)}`;
await host.keyboard.press("ArrowRight");
await move(host, "Move 2, tried");
await button(host, "Share").click();
const field = host.getByLabel("Review link");
check((await field.count()) === 0, "a private review offers to enable sharing first");
await button(host, "Make unlisted").click();
await field.waitFor();
const link = await field.inputValue();
check(link === SITE + path, "an unlisted review has an ordinary review link");
await host.getByRole("checkbox", { name: /Open in Explore/ }).check();
const position = await field.inputValue();
await button(host, "Copy link").click();
await button(host, "Copied").waitFor();
check(position.startsWith(link + "?at=0.1&board="), "the position link identifies the variation");
await button(host, "Done").click();
await host.keyboard.press("Home");
await move(host, "The start");

const viewer = await newPage("viewer");
await viewer.goto(link);
await move(viewer, "The start");
await button(viewer, "Explore").click();
await viewer.locator(".tree .move").last().click();
await move(viewer, "Move 2, tried");
await viewer.getByText("Look at the corner.").waitFor();
check((await viewer.locator("textarea").count()) === 0, "an anonymous viewer can read a variation's note without editing");
await button(viewer, "Back a move").click();
await move(viewer, "Move 1");
await button(viewer, "On a move").click();
await move(viewer, "Move 2");
await move(host, "The start");
await host.keyboard.press("ArrowDown");
await move(host, "Move 1");
await button(viewer, "Back to live").click();
await move(viewer, "Move 1");
check(true, "Back to live catches up to the host");

await viewer.goto(position);
await move(viewer, "Move 2, tried");
await button(viewer, "Back to live").waitFor();
await move(host, "Move 1");
check(true, "a position link opens in Explore without moving the host");
await viewer.goto(profile);
await viewer.locator("main h1").waitFor();
check((await viewer.locator(`a[href="${path}"]`).count()) === 0, "the host's public profile omits the review");
await viewer.goto(`${SITE}/watch`);
await viewer.getByRole("heading", { name: /Live now/ }).waitFor();
check((await viewer.locator(`a[href="${path}"]`).count()) === 0, "Watch omits the unlisted review");

await viewer.goto(link);
await button(viewer, "Explore").waitFor();
await host.goto(profile);
await host.locator(".reviews li", { hasText: "Unlisted" }).waitFor();
await viewer.getByText("Exploring", { exact: true }).waitFor();
await viewer.keyboard.press("Home");
await move(viewer, "The start");
await viewer.reload();
await move(viewer, "Move 1");
await viewer.getByText("Exploring", { exact: true }).waitFor();
check(true, "the host leaving enables Explore and local steps don't change the saved position");

await viewer.setViewportSize({ width: 320, height: 800 });
await button(viewer, "On a move").click();
await move(viewer, "Move 2");
await host.locator(`a[href="${path}"]`).click();
await button(host, "Pass").waitFor();
await button(viewer, "Back to live").waitFor();
await move(viewer, "Move 2");
await button(viewer, "Back to live").click();
await move(viewer, "Move 1");
check(true, "a phone can step through the review and keep its place when the host returns");
// A copy has its own host. Publishing the original must not advertise the copy.
const reader = await newPage("reader");
await reader.goto(link);
await button(reader, "Join the chat as a guest").click();
await reader.getByRole("textbox", { name: "Message" }).waitFor();
await button(reader, "Review").click();
await reader.getByRole("menuitem", { name: "New review from here" }).click();
await reader.waitForURL((url) => url.pathname.startsWith("/review/") && url.pathname !== path);
await reader.locator(".bar .tag", { hasText: "Unlisted" }).waitFor();
const copy = pathOf(reader);
await reader.close();
await button(host, "Share").click();
await button(host, "Make public").click();
await viewer.locator(".bar .tag").waitFor({ state: "detached" });
check((await viewer.locator(`.review-chat a[href="${copy}"]`).count()) === 0, "publishing the original keeps the unlisted copy out of its chat");
await viewer.goto(profile);
await viewer.locator(`a[href="${path}"]`).waitFor();
check(true, "making an unlisted review public lists it on the profile");
await button(host, "Make unlisted").click();
await host.locator(".bar .tag", { hasText: "Unlisted" }).waitFor();
await host.goto(profile);
await host.locator(".reviews li", { hasText: "Unlisted" }).waitFor();
// Let the server release the room after its five-second reconnect grace period.
await wait(5500);
await viewer.goto(link);
await move(viewer, "Move 1");
await viewer.getByText("Exploring", { exact: true }).waitFor();
check(true, "an unlisted review reopens by link with nobody else in the room");
// Removing the first line shifts the variation into the old main line's slot.
await host.goto(link);
await button(host, "Pass").waitFor();
await host.keyboard.press("ArrowDown");
await move(host, "Move 2");
await button(host, "Share").click();
await host.getByRole("checkbox", { name: /Open in Explore/ }).check();
const oldMain = await field.inputValue();
await button(host, "Done").click();
await button(host, "Delete from here").click();
await move(host, "Move 1");
await viewer.waitForFunction(() => document.querySelectorAll(".tree .move").length === 3);
await viewer.goto(oldMain);
await viewer.locator(".notice", { hasText: "That link no longer matches" }).waitFor();
await move(viewer, "Move 1");
check(true, "a shifted variation cannot silently replace the move in a shared link");
await done();
