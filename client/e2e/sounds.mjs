// Listen at the Web Audio boundary. Use the real clips and decoder, with no
// microphone or speakers required on the machine that runs these checks.
import { SITE, check, clickBoard, done, newPage, stonesSoon, yourMenu } from "./lib.mjs";

const page = await newPage("listener");
const files = [];
page.on("request", (request) => {
  if (request.url().endsWith(".wav")) files.push(request.url());
});
await page.addInitScript(() => {
  window.played = [];
  const start = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function (time, ...args) {
    window.played.push({ time, rate: this.playbackRate.value });
    return start.call(this, time, ...args);
  };
});
const played = () => page.evaluate(() => window.played);
const board = async (path) => {
  await page.goto(SITE + path);
  await page.locator(".board").waitFor();
};
const setting = async () => (await yourMenu(page)).getByRole("switch", { name: "Board sounds" });

await board("/play/local");
await clickBoard(page, 0.2, 0.2);
check((await stonesSoon(page, 1)) === 1 && !files.length && !(await played()).length, "off by default, with no sound downloads");
await (await setting()).check();
await page.keyboard.press("Escape");
await page.waitForLoadState("networkidle");
await clickBoard(page, 0.7, 0.7);
await page.waitForFunction(() => window.played.length, null, { timeout: 3000 });
await page.getByRole("button", { name: "Undo" }).click();
await page.getByRole("button", { name: "Pass" }).click();
check((await played()).length === 1, "one sound for a move, none for the aim, undo or pass");

await board("/lessons/rules/4");
check(await (await setting()).isChecked(), "the sound choice survives a reload");
await page.keyboard.press("Escape");
await page.waitForLoadState("networkidle");
await clickBoard(page, 0.5, 0.5);
await page.waitForFunction(() => window.played.length >= 2, null, { timeout: 3000 });
const times = await played();
check(times.length === 2 && Math.round((times[1].time - times[0].time) * 1000) === 108, "taking two stones adds one pickup 108 ms after placement");
check(Math.abs(times[1]?.rate - 1.04) < 0.001, "the pickup rate reflects the two stones removed");

await board("/analysis?size=9");
await clickBoard(page, 0.5, 0.5);
await page.waitForFunction(() => window.played.length, null, { timeout: 3000 });
await page.keyboard.press("ArrowUp");
await page.keyboard.press("ArrowDown");
await (await setting()).uncheck();
await page.keyboard.press("Escape");
await clickBoard(page, 0.3, 0.3);
check((await stonesSoon(page, 2)) === 2 && (await played()).length === 1, "silent history and immediate mute on a working board");
await done();
