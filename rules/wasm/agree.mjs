// Checks that the browser's rules agree with the server's. Plays the games that
// `cargo run --example agreement` prints through the WebAssembly the client ships, and compares
// every position's fingerprint and both scores, bit for bit, with what the native rules got. Each
// move is also taken back, which must give the position before it.
//
//     rules/wasm/build.sh && node rules/wasm/agree.mjs

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../..", import.meta.url));
const built = new URL("../../client/src/lib/board/wasm/", import.meta.url);

const wasm = await import(new URL("rules_wasm.js", built).href);
wasm.initSync({ module: readFileSync(new URL("rules_wasm_bg.wasm", built)) });

let printed;
try {
  printed = execFileSync(
    "cargo",
    ["run", "--quiet", "--release", "-p", "rules", "--example", "agreement"],
    { cwd: root, encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "inherit"] },
  );
} catch {
  console.error("Couldn't play the native games: cargo's output is above.");
  process.exit(1);
}
const games = printed
  .trim()
  .split("\n")
  .map((line) => JSON.parse(line));

/** The bits of a number, as the 16 hex digits Rust prints for `f64::to_bits`. */
function bits(number) {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, number);
  return view.getBigUint64(0).toString(16).padStart(16, "0");
}

let moves = 0;
const disagreements = [];
for (const [g, game] of games.entries()) {
  let position = { radius: game.radius, komi: game.komi, stones: [], toMove: "B", passes: 0 };
  for (const [m, move] of game.moves.entries()) {
    const played = wasm.rulesPlay(position, move);
    if (played.refused) {
      disagreements.push(`game ${g + 1}, move ${m + 1}: refused as ${played.refused}`);
      break;
    }
    if (wasm.rulesFingerprint(wasm.rulesUnplay(played.after, played.undo)) !== wasm.rulesFingerprint(position)) {
      disagreements.push(`game ${g + 1}, move ${m + 1}: taken back, it isn't the position before`);
      break;
    }
    position = played.after;
    const native = game.after[m];
    const { score } = wasm.rulesAnalyze(position);
    const browser = {
      fingerprint: wasm.rulesFingerprint(position),
      black: bits(score.B),
      white: bits(score.W),
    };
    const differing = Object.keys(native).filter((key) => native[key] !== browser[key]);
    if (differing.length) {
      const verb = differing.length > 1 ? "differ" : "differs";
      disagreements.push(`game ${g + 1}, move ${m + 1}: ${differing.join(" and ")} ${verb}`);
      break;
    }
    moves++;
  }
}

if (disagreements.length) {
  console.error(`The browser's rules disagree with the server's:\n  ${disagreements.join("\n  ")}`);
  process.exit(1);
}
console.log(`The browser's rules agree with the server's: ${games.length} games, ${moves} moves.`);
