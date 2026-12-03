// What a bot game does with the bot's answer beyond playing it: pass a lost game to counting once
// its opponent has passed, and resign one that has looked hopeless for a long time. The search's own
// value decides both (Answer.value: −1 lost to 1 won, for the bot); otherwise the bot's move, or its
// pass, is played as the search chose it.
//
// The thresholds are cautious starting points, not measurements: a bot that gives up a game it could
// have won is worse than one that plays a lost game a little too long. If games drag, tighten them
// after measuring how often each would have given up a game the bot went on to win.

/**
 * Once its opponent has passed, the bot passes too, so the game is counted, when its value is at or
 * below this: about a 2.5% chance by its own search. Otherwise a losing bot plays on after every
 * pass, since passing back is a certain loss to its search and any move is not.
 */
export const PASS_WHEN_LOST_BELOW = -0.95;
/** The bot resigns once its value has been at or below this, about a 1% chance, */
export const RESIGN_BELOW = -0.98;
/** on this many of its moves in a row. */
export const RESIGN_AFTER_MOVES = 10;

/** `play`: what the search chose, a stone or its own pass. */
export type Verdict = "play" | "pass" | "resign";

/**
 * What the bot does with its answer.
 * @param values the search's value at each of the bot's turns in the game, this one last; null where it gave none
 * @param opponentPassed whether the move before this one was its opponent's pass
 */
export function verdict(values: readonly (number | null)[], opponentPassed: boolean): Verdict {
  const now = values.at(-1) ?? null;
  if (opponentPassed && now !== null && now <= PASS_WHEN_LOST_BELOW) return "pass";
  const recent = values.slice(-RESIGN_AFTER_MOVES);
  const hopeless = recent.length === RESIGN_AFTER_MOVES && recent.every((value) => value !== null && value <= RESIGN_BELOW);
  return hopeless ? "resign" : "play";
}
