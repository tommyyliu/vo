// A game as a page follows it, with its socket, clock and rules stood in for (the rules by
// ../board/standInRules.ts): what it sends, and what it does with what it hears. See
// ./liveGame.svelte.ts.

import { describe, expect, it } from "vitest";
import type { Aim } from "../board/model";
import { emptyPosition, isStep, type Move, type Position } from "../board/rules";
import { standInRules } from "../board/standInRules";
import { LiveGame, REFUSED, type GameRules } from "./liveGame.svelte";
import type { LiveHandlers, LiveSocket } from "./socket";
import type { Clocks, FromBrowser, Presence, ToBrowser } from "./wire";

type GameMessage = Extract<ToBrowser, { type: "game" }>;

const rules = standInRules();
const RADIUS = 1 / 18;
const KOMI = 0.09;
const CENTRE: Move = { kind: "place", x: 0.5, y: 0.5 };
const CORNER: Move = { kind: "place", x: 0.2, y: 0.2 };
const CLOCKS: Clocks = { blackMs: 600_000, whiteMs: 600_000, running: null };
const BOTH_HERE: Presence = { blackAwayMs: null, whiteAwayMs: null, claimable: null };

/** The position after these moves, from an empty board. */
function after(moves: Move[]): Position {
  let position = emptyPosition(RADIUS, KOMI);
  for (const move of moves) {
    const step = rules.play(position, move);
    if (!isStep(step)) throw new Error("a test's moves are legal");
    position = step.after;
  }
  return position;
}

/** The game as the server sends it, with these moves played, to Black's page unless told otherwise. */
function gameMessage(moves: Move[], more: Partial<GameMessage> = {}): ToBrowser {
  return {
    type: "game",
    black: { name: "Odd Otter", guest: true },
    white: { name: "Bold Bee", guest: true },
    size: 9,
    radius: RADIUS,
    komi: KOMI,
    you: "B",
    first: 0,
    moves,
    fingerprint: rules.fingerprint(after(moves)),
    started: moves.length >= 2,
    result: null,
    clocks: CLOCKS,
    presence: BOTH_HERE,
    rematch: null,
    undo: null,
    ratings: null,
    byLink: false,
    chat: [],
    reviewing: null,
    marking: null,
    resumedAfter: null,
    dead: [],
    ...more,
  };
}

/** A game whose socket is a stand-in, which records what it sends and lets the test be the server. */
function gameFor(gameRules: GameRules = rules) {
  const sent: FromBrowser[] = [];
  const started: number[] = [];
  let asked = 0;
  let undoAsked = 0;
  let handlers!: LiveHandlers<ToBrowser>;
  let clock = 1000;
  const game = new LiveGame(7, gameRules, {
    rematchStarted: (rematch) => started.push(rematch),
    rematchAsked: () => asked++,
    undoAsked: () => undoAsked++,
    clock: () => clock,
    openSocket: <In, Out>(_path: string, given: LiveHandlers<In>): LiveSocket<Out> => {
      handlers = given as LiveHandlers<ToBrowser>;
      return { send: (message) => sent.push(message as FromBrowser), close: () => {} };
    },
  });
  game.connect();
  const open = (): void => handlers.onopen!();
  const hear = (message: ToBrowser): void => handlers.onmessage(message);
  const tick = (ms: number): void => void (clock += ms);
  return { game, sent, started, asked: () => asked, undoAsked: () => undoAsked, open, hear, tick, now: () => clock };
}

describe("LiveGame", () => {
  it("asks for the whole game on connecting, and takes it in", () => {
    const t = gameFor();
    t.open();
    expect(t.sent).toEqual([{ type: "join", rules: rules.version, seen: 0 }]);
    t.hear(gameMessage([]));
    expect(t.game.players?.you).toBe("B");
    expect(t.game.size).toBe(9);
    expect(t.game.myMove).toBe(true);
  });

  it("asks the rules whether passing would end the game, and only on its own move", () => {
    // The stand-in never ends a game; these rules end it on a second pass in a row, as Vo's do.
    const twoPassesEnd: GameRules = {
      ...rules,
      play: (position, move) => {
        const step = rules.play(position, move);
        return isStep(step) ? { ...step, finished: move.kind === "pass" && position.passes > 0 } : step;
      },
    };
    const PASS: Move = { kind: "pass" };
    const t = gameFor(twoPassesEnd);
    t.open();
    t.hear(gameMessage([]));
    expect(t.game.passEnds).toBe(false);
    t.hear(gameMessage([CENTRE, PASS]));
    expect(t.game.passEnds).toBe(true);
    t.hear(gameMessage([CENTRE, PASS], { you: "W" }));
    expect(t.game.passEnds).toBe(false);
  });

  it("sends a move with its number, and keeps it as sent until the server plays it", () => {
    const t = gameFor();
    t.open();
    t.hear(gameMessage([]));
    // Of an aim, a game uses only where the stone goes.
    const aimed = { at: { x: 0.5, y: 0.5 } } as Aim;
    t.game.place(aimed);
    expect(t.sent.at(-1)).toEqual({ type: "move", number: 1, move: CENTRE });
    expect(t.game.sent).toBe(aimed);
    expect(t.game.myMove).toBe(false);

    t.hear({ type: "moved", number: 1, move: CENTRE, fingerprint: rules.fingerprint(after([CENTRE])), started: false, clocks: CLOCKS });
    expect(t.game.played).toBe(1);
    expect(t.game.sent).toBeNull();
    expect(t.game.position?.toMove).toBe("W");
  });

  it("asks for only the moves it lacks on reconnecting", () => {
    const t = gameFor();
    t.open();
    t.hear(gameMessage([CENTRE]));
    t.open();
    expect(t.sent.at(-1)).toEqual({ type: "join", rules: rules.version, seen: 1 });
  });

  it("starts over on a move out of order, or a board that differs from the server's", () => {
    const t = gameFor();
    t.open();
    t.hear(gameMessage([CENTRE]));
    t.hear({ type: "moved", number: 3, move: CORNER, fingerprint: "", started: true, clocks: CLOCKS });
    expect(t.game.board).toBeNull();
    expect(t.sent.at(-1)).toEqual({ type: "join", rules: rules.version, seen: 0 });

    t.hear(gameMessage([CENTRE]));
    t.hear({ type: "moved", number: 2, move: CORNER, fingerprint: "0000000000000000", started: true, clocks: CLOCKS });
    expect(t.sent.at(-1)).toEqual({ type: "join", rules: rules.version, seen: 0 });
  });

  it("stops when the whole game, from the start, still disagrees with the server", () => {
    const t = gameFor();
    t.open();
    t.hear(gameMessage([CENTRE], { fingerprint: "0000000000000000" }));
    expect(t.game.stopped).toEqual({ text: "This board disagrees with the server's.", reload: true });
  });

  it("says why the server refused, and catches up when it was behind", () => {
    const t = gameFor();
    t.open();
    t.hear(gameMessage([]));
    t.game.pass();
    t.hear({ type: "refused", reason: "notSaved" });
    expect(t.game.notice).toEqual({ text: REFUSED.notSaved });
    expect(t.game.sent).toBeNull();
    t.hear({ type: "refused", reason: "outOfDate" });
    expect(t.sent.at(-1)).toEqual({ type: "join", rules: rules.version, seen: 0 });
  });

  it("counts the running clock down from when it was told, and a player's time away up", () => {
    const t = gameFor();
    t.open();
    t.hear(gameMessage([CENTRE, CORNER], { clocks: { ...CLOCKS, running: "B" } }));
    t.tick(1500);
    expect(t.game.timeLeft("B", t.now())).toBe(598_500);
    expect(t.game.timeLeft("W", t.now())).toBe(600_000);

    t.hear({ type: "presence", presence: { blackAwayMs: null, whiteAwayMs: 4000, claimable: null } });
    t.tick(2000);
    expect(t.game.awayFor("W", t.now())).toBe(6000);
    expect(t.game.awayFor("B", t.now())).toBeNull();
  });

  it("takes the end of the game, after which it isn't anyone's move", () => {
    const t = gameFor();
    t.open();
    t.hear(gameMessage([]));
    t.hear({ type: "ended", result: { endedBy: "resignation", winner: "W", margin: null }, clocks: CLOCKS, ratings: null, chat: [], dead: [] });
    expect(t.game.result?.winner).toBe("W");
    expect(t.game.myMove).toBe(false);
  });

  it("tells its player of a rematch asked for, and goes to one started", () => {
    const t = gameFor();
    t.open();
    t.hear(gameMessage([], { result: { endedBy: "time", winner: "W", margin: null } }));
    t.hear({ type: "rematch", rematch: { state: "asked", by: "B" } });
    expect(t.asked()).toBe(0);
    t.hear({ type: "rematch", rematch: { state: "asked", by: "W" } });
    expect(t.asked()).toBe(1);
    t.hear({ type: "rematch", rematch: { state: "started", game: 8 } });
    expect(t.started).toEqual([8]);
  });

  it("goes nowhere for a rematch that started while it was away, or one it's only watching", () => {
    const started = { state: "started", game: 8 } as const;
    const returning = gameFor();
    returning.open();
    returning.hear(gameMessage([], { rematch: started }));
    expect(returning.game.rematch).toEqual(started);
    expect(returning.started).toEqual([]);

    const watching = gameFor();
    watching.open();
    watching.hear(gameMessage([], { you: null }));
    watching.hear({ type: "rematch", rematch: started });
    expect(watching.started).toEqual([]);
  });

  it("keeps a rated game's ratings, before it and then after", () => {
    const at = (rating: number) => ({ rating, deviation: 200, provisional: true });
    const before = { black: { before: at(1500), after: null }, white: { before: at(1500), after: null } };
    const after = { black: { before: at(1500), after: at(1662) }, white: { before: at(1500), after: at(1338) } };
    const t = gameFor();
    t.open();
    t.hear(gameMessage([], { ratings: before }));
    expect(t.game.ratings).toEqual(before);
    t.hear({ type: "ended", result: { endedBy: "resignation", winner: "B", margin: null }, clocks: CLOCKS, ratings: after, chat: [], dead: [] });
    expect(t.game.ratings).toEqual(after);
  });

  it("asks to take back its own last move, and steps back when that's allowed", () => {
    const t = gameFor();
    t.open();
    t.hear(gameMessage([]));
    expect(t.game.mayAskUndo, "nothing to take back").toBe(false);
    t.hear(gameMessage([CENTRE], { first: 0 }));
    expect(t.game.mayAskUndo).toBe(true);
    t.game.askUndo();
    expect(t.sent.at(-1)).toEqual({ type: "askUndo", number: 1 });
    t.hear({ type: "undo", request: "asked" });
    expect(t.game.mayAskUndo, "asked already").toBe(false);

    t.hear({ type: "undone", number: 1, fingerprint: rules.fingerprint(after([])), clocks: CLOCKS, undo: null });
    expect(t.game.played).toBe(0);
    expect(t.game.myMove).toBe(true);
    expect(t.game.undo).toBeNull();
  });

  it("is asked by the opponent, with a chime, and answers for the move it has as last", () => {
    const t = gameFor();
    t.open();
    t.hear(gameMessage([CENTRE], { you: "W" }));
    expect(t.game.mayAskUndo, "the last move is the opponent's").toBe(false);
    t.hear({ type: "undo", request: "asked" });
    expect(t.undoAsked()).toBe(1);
    t.game.allowUndo();
    expect(t.sent.at(-1)).toEqual({ type: "allowUndo", number: 1 });
    t.game.declineUndo();
    expect(t.sent.at(-1)).toEqual({ type: "declineUndo", number: 1 });
  });

  it("steps back as far as moves are taken back, and remembers one declined before", () => {
    const t = gameFor();
    t.open();
    t.hear(gameMessage([CENTRE, CORNER]));
    t.hear({ type: "undone", number: 2, fingerprint: rules.fingerprint(after([CENTRE])), clocks: CLOCKS, undo: "declined" });
    expect(t.game.undo).toBe("declined");
    expect(t.game.mayAskUndo, "declined before").toBe(false);
    t.hear({ type: "undone", number: 1, fingerprint: rules.fingerprint(after([])), clocks: CLOCKS, undo: null });
    expect(t.game.played).toBe(0);
    expect(t.sent.filter((message) => message.type === "join")).toHaveLength(1);
  });

  it("marks, accepts and resumes only while marking, and takes back both passes on resuming", () => {
    const PASS: Move = { kind: "pass" };
    const t = gameFor();
    t.open();
    t.hear(gameMessage([CENTRE, CORNER, PASS, PASS]));
    expect(t.game.mayMark, "play goes on until the server says").toBe(false);
    t.game.mark(0);
    expect(t.sent.at(-1)?.type).toBe("join");

    t.hear({ type: "marking", marking: { dead: [], version: 0, accepted: [], leftMs: 90_000 } });
    expect(t.game.mayMark).toBe(true);
    expect(t.game.myMove, "no move while marking").toBe(false);
    expect(t.game.mayAskUndo, "no undo while marking").toBe(false);
    t.game.mark(1);
    expect(t.sent.at(-1)).toEqual({ type: "mark", stone: 1, dead: true });

    t.hear({ type: "marking", marking: { dead: [1], version: 1, accepted: ["W"], leftMs: 60_000 } });
    expect(t.game.opponentAccepted).toBe(true);
    expect(t.game.accepted).toBe(false);
    expect(t.game.markingLeft(t.now() - 1000), "a page clock behind the message shows what was told").toBe(60_000);
    t.game.mark(1);
    expect(t.sent.at(-1), "a marked stone is unmarked").toEqual({ type: "mark", stone: 1, dead: false });
    t.game.accept();
    expect(t.sent.at(-1), "the marks as shown").toEqual({ type: "accept", version: 1 });
    t.tick(10_000);
    expect(t.game.markingLeft(t.now())).toBe(50_000);

    t.game.resume();
    expect(t.sent.at(-1)).toEqual({ type: "resume" });
    t.hear({ type: "resumed", number: 4, fingerprint: rules.fingerprint(after([CENTRE, CORNER])), clocks: CLOCKS });
    expect(t.game.marking).toBeNull();
    expect(t.game.played).toBe(2);
    expect(t.game.position?.passes).toBe(0);
    expect(t.game.myMove, "the first to pass moves").toBe(true);
    expect(t.sent.filter((message) => message.type === "join")).toHaveLength(1);
  });

  it("knows a board marked without agreement until a stone is played, or a move before it is taken back", () => {
    const PASS: Move = { kind: "pass" };
    const t = gameFor();
    t.open();
    const moved = (number: number, moves: Move[]) =>
      t.hear({ type: "moved", number, move: moves.at(-1)!, fingerprint: rules.fingerprint(after(moves)), started: true, clocks: CLOCKS });
    const undone = (number: number, moves: Move[]) =>
      t.hear({ type: "undone", number, fingerprint: rules.fingerprint(after(moves)), clocks: CLOCKS, undo: null });
    t.hear(gameMessage([CENTRE, CORNER, PASS, PASS], { marking: { dead: [], version: 0, accepted: [], leftMs: 90_000 } }));
    expect(t.game.markedAlready, "while it's being marked").toBe(false);
    t.hear({ type: "resumed", number: 4, fingerprint: rules.fingerprint(after([CENTRE, CORNER])), clocks: CLOCKS });
    expect(t.game.markedAlready).toBe(true);
    moved(3, [CENTRE, CORNER, PASS]);
    expect(t.game.markedAlready, "passing leaves the board as it was").toBe(true);

    undone(3, [CENTRE, CORNER]);
    const elsewhere: Move = { kind: "place", x: 0.8, y: 0.8 };
    moved(3, [CENTRE, CORNER, elsewhere]);
    expect(t.game.markedAlready, "a stone makes it another board").toBe(false);
    undone(3, [CENTRE, CORNER]);
    expect(t.game.markedAlready, "and taking it back, the same one").toBe(true);
    undone(2, [CENTRE]);
    moved(2, [CENTRE, elsewhere]);
    expect(t.game.markedAlready, "one played instead of a move before").toBe(false);
  });

  it("joins a game whose board has been marked already", () => {
    const t = gameFor();
    t.open();
    t.hear(gameMessage([CENTRE, CORNER, { kind: "pass" }], { resumedAfter: 2 }));
    expect(t.game.markedAlready).toBe(true);
  });

  it("joins a game midway through marking, and keeps the agreed dead stones once it ends", () => {
    const PASS: Move = { kind: "pass" };
    const t = gameFor();
    t.open();
    const marking = { dead: [0], version: 3, accepted: ["B" as const], leftMs: 30_000 };
    t.hear(gameMessage([CENTRE, CORNER, PASS, PASS], { marking }));
    expect(t.game.marking?.told).toEqual(marking);
    expect(t.game.accepted).toBe(true);

    t.hear({ type: "ended", result: { endedBy: "passes", winner: "W", margin: 0.4 }, clocks: CLOCKS, ratings: null, chat: [], dead: [0] });
    expect(t.game.marking).toBeNull();
    expect(t.game.dead).toEqual([0]);
    expect(t.game.mayMark).toBe(false);
  });

  it("forgets an asking once a move is played, and starts over on a step back it can't follow", () => {
    const t = gameFor();
    t.open();
    t.hear(gameMessage([CENTRE], { you: "W" }));
    t.hear({ type: "undo", request: "asked" });
    t.hear({ type: "moved", number: 2, move: CORNER, fingerprint: rules.fingerprint(after([CENTRE, CORNER])), started: true, clocks: CLOCKS });
    expect(t.game.undo).toBeNull();

    t.hear({ type: "undone", number: 1, fingerprint: rules.fingerprint(after([])), clocks: CLOCKS, undo: null });
    expect(t.game.board, "not its last move").toBeNull();
    expect(t.sent.at(-1)).toEqual({ type: "join", rules: rules.version, seen: 0 });

    t.hear(gameMessage([CENTRE, CORNER], { you: "W" }));
    t.hear({ type: "undone", number: 2, fingerprint: "0000000000000000", clocks: CLOCKS, undo: null });
    expect(t.game.board, "a board that differs from the server's").toBeNull();
  });

  it("keeps what's said: what it's sent as it joins, each message as it's said, and everything at the end", () => {
    const said = (name: string, side: "B" | "W" | null, text: string) => ({ by: { name, guest: true }, side, afterMoves: 2, text });
    const t = gameFor();
    t.open();
    t.hear(gameMessage([], { chat: [said("Odd Otter", "B", "hi")] }));
    t.game.say("good luck");
    expect(t.sent.at(-1)).toEqual({ type: "say", text: "good luck" });
    expect(t.game.chat.map((m) => m.text)).toEqual(["hi"]);
    t.hear({ type: "said", said: said("Bold Bee", "W", "good luck") });
    expect(t.game.chat.map((m) => m.text)).toEqual(["hi", "good luck"]);
    const everything = [said("Odd Otter", "B", "hi"), said("Kind Kea", null, "nice"), said("Bold Bee", "W", "good luck")];
    t.hear({ type: "ended", result: { endedBy: "resignation", winner: "B", margin: null }, clocks: CLOCKS, ratings: null, chat: everything, dead: [] });
    expect(t.game.chat).toEqual(everything);
  });
});
