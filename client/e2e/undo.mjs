// Taking a move back: a player asks to undo their last move while it's their opponent's turn, and
// the opponent allows or declines it. A move declined can't be asked about again, and playing on
// instead of answering declines it. A move allowed is gone from both boards, and from the game as
// saved: a reload doesn't bring it back.

import { check, clickBoard, done, guestGame, stonesSoon } from "./lib.mjs";

const { black, white, blackName } = await guestGame();
const undo = (page) => page.getByRole("button", { name: "Undo" });

// ---- Declined ----
await clickBoard(black, 0.5, 0.5);
await white.getByText("Your move").waitFor();
await undo(black).click();
await white.getByText(`${blackName} asks to undo their last move.`).waitFor();
await black.getByText("to answer your undo request").waitFor();
await white.getByRole("button", { name: "Decline" }).click();
await black.getByText("declined to let you undo your last move").waitFor();
check((await undo(black).count()) === 0, "a move whose undo was declined can't be asked about again");

// ---- Allowed ----
await clickBoard(white, 0.3, 0.3);
await black.getByText("Your move").waitFor();
await clickBoard(black, 0.7, 0.7);
await white.getByText("Your move").waitFor();
check((await stonesSoon(white, 3)) === 3, "three stones played");
await undo(black).click();
await white.getByRole("button", { name: "Allow" }).click();
await black.getByText("Your move").waitFor();
check((await stonesSoon(black, 2)) === 2 && (await stonesSoon(white, 2)) === 2, "a move allowed is gone from both boards");
check((await white.getByText("Waiting for").count()) === 1, "and the turn is back with its player");

await black.reload();
await black.getByText("Your move").waitFor();
check((await stonesSoon(black, 2)) === 2, "and from the game as saved: a reload doesn't bring it back");

await clickBoard(black, 0.7, 0.7);
await white.getByText("Your move").waitFor();
check((await stonesSoon(white, 3)) === 3, "the game goes on from there");

// ---- Played on ----
await undo(black).click();
await white.getByText(`${blackName} asks to undo their last move.`).waitFor();
await clickBoard(white, 0.2, 0.7);
await black.getByText("Your move").waitFor();
await undo(white).click();
await black.getByRole("button", { name: "Allow" }).click();
await white.getByText("Your move").waitFor();
check((await stonesSoon(black, 3)) === 3, "with Black's move last again, after White's was taken back");
check((await undo(black).count()) === 0, "playing on instead of answering declined it, so it can't be asked about again");

await done();
