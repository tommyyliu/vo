// What a bot game does with the bot's answer beyond playing it: give a lost game up to counting once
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

/** `move`: play what the search chose, a stone or its own pass. */
export type Decision = "move" | "pass" | "resign";

/**
 * Remembers the bot's value at each of its turns, by the turn's number, so the run of hopeless moves
 * is read off the game as it stands: a turn taken back is searched again, and overwritten, before
 * anything reads it. One for each game.
 */
export class Endgame {
  readonly #values = new Map<number, number>();

  /**
   * @param turn the number of the move the bot is making
   * @param value the search's value for the bot, or null when it gave none
   * @param opponentPassed whether the move before was its opponent's pass
   */
  decide(turn: number, value: number | null, opponentPassed: boolean): Decision {
    if (value === null) {
      this.#values.delete(turn);
      return "move";
    }
    this.#values.set(turn, value);
    if (opponentPassed && value <= PASS_WHEN_LOST_BELOW) return "pass";
    // The bot has every other turn.
    let run = 0;
    for (let at = turn; run < RESIGN_AFTER_MOVES; at -= 2) {
      const earlier = this.#values.get(at);
      if (earlier === undefined || earlier > RESIGN_BELOW) break;
      run += 1;
    }
    return run >= RESIGN_AFTER_MOVES ? "resign" : "move";
  }
}
