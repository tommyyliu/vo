// What playing a game costs in the browser: the rules as the client's pages call them
// (client/src/lib/board/rules.ts, over the WebAssembly the client ships), timed in Node. The time
// a move, an analysis and an aim take, a whole game loaded, a move taken back, and the memory a
// page keeps of a game.
// Run it before and after a change to the rules or to how a page keeps a game:
//
//     rules/wasm/build.sh && node --expose-gc rules/wasm/costs.mjs
//
// Its native counterpart is `../examples/costs.rs`.

import { readFileSync } from "node:fs";

const { loadRules, emptyPosition, isStep, boardOf } = await import(
  new URL("../../client/src/lib/board/rules.ts", import.meta.url).href
);
const rules = loadRules(readFileSync(new URL("../../client/src/lib/board/wasm/rules_wasm_bg.wasm", import.meta.url)));

/** A seeded random number in [0, 1). */
function rng(seed) {
  let state = seed;
  return () => (state = (state * 1103515245 + 12345) % 2147483648) / 2147483648;
}

/**
 * A seeded game on a board `size` stones across, `length` moves long or until it ends: each move
 * the legal placement nearest a random point, or a pass when none fits. Answers its moves.
 */
function randomGame(start, length, seed) {
  const next = rng(seed);
  const moves = [];
  let position = start;
  while (moves.length < length) {
    const point = rules.snap(position, { x: next(), y: next() });
    const move = point ? { kind: "place", x: point.x, y: point.y } : { kind: "pass" };
    const step = rules.play(position, move);
    if (!isStep(step)) break;
    moves.push(move);
    position = step.after;
  }
  return moves;
}

/** The shortest of five runs of `run`, in milliseconds. */
function fastest(run) {
  let best = Infinity;
  for (let i = 0; i < 5; i++) {
    const began = performance.now();
    run();
    best = Math.min(best, performance.now() - began);
  }
  return best;
}

/** The heap that `make`'s answer keeps alive, in bytes, measured after collecting garbage. */
function heldBy(make) {
  globalThis.gc();
  const before = process.memoryUsage().heapUsed;
  const kept = make();
  globalThis.gc();
  const held = process.memoryUsage().heapUsed - before;
  if (!kept) throw new Error("nothing kept");
  return held;
}

/** A game's moves played from `start`: each move's step, the last leading to the position the game is at. */
function stepsOf(start, moves) {
  const steps = [];
  let position = start;
  for (const move of moves) {
    const step = rules.play(position, move);
    if (!isStep(step)) throw new Error("a recorded move replays");
    steps.push(step);
    position = step.after;
  }
  return steps;
}

/** What a page keeps of a game it follows: every move as played, without positions, and the board shown. */
function historyOf(start, moves) {
  const steps = stepsOf(start, moves);
  const played = steps.map(({ move, removed, undo }) => ({ move, removed, undo }));
  return { played, shown: boardOf(rules, steps.at(-1).after, played.at(-1)) };
}

if (typeof globalThis.gc !== "function") throw new Error("run with node --expose-gc");
console.log("browser rules, as the pages call them (fastest of 5 runs)");
for (const [size, length] of [[9, 80], [13, 150], [19, 250]]) {
  const radius = 1 / (2 * size);
  const start = emptyPosition(radius, 28 * radius * radius);
  const moves = randomGame(start, length, 7);
  const steps = stepsOf(start, moves);
  const last = steps.at(-1).after;

  const move = fastest(() => stepsOf(start, moves)) / moves.length;
  const shown = fastest(() => { let position = start; for (const m of moves) { const step = rules.play(position, m); position = step.after; rules.analyze(position); } }) / moves.length;
  const load = fastest(() => historyOf(start, moves));
  const undo = fastest(() => { let position = last; for (let i = steps.length - 1; i >= 0; i--) { position = rules.unplay(position, steps[i].undo); rules.analyze(position); } }) / steps.length;
  const analyze = fastest(() => { for (let i = 0; i < 20; i++) rules.analyze(last); }) / 20;
  const aim = rng(11);
  const snap = fastest(() => { for (let i = 0; i < 20; i++) rules.snap(last, { x: aim(), y: aim() }); }) / 20;
  const history = heldBy(() => historyOf(start, moves));
  const positions = heldBy(() => stepsOf(start, moves));

  console.log(
    `size ${String(size).padStart(2)}: ${String(moves.length).padStart(3)} moves, ${String(last.stones.length).padStart(3)} stones left` +
      ` | move ${move.toFixed(2)} ms, shown ${shown.toFixed(2)} ms | load ${load.toFixed(0)} ms | undo ${undo.toFixed(2)} ms` +
      ` | analyze ${analyze.toFixed(2)} ms | snap ${snap.toFixed(2)} ms` +
      ` | history ${(history / 1e6).toFixed(2)} MB, with every position ${(positions / 1e6).toFixed(1)} MB`,
  );
}
