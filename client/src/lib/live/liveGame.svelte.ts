// A game being played between two people on different devices, as one page follows it: its
// socket, and what comes over it. The server referees: a move goes to it, and the board moves
// only when the server sends the move back, checked against the server's fingerprint of the
// position each time. The server keeps the time too: with each move it says how long each side
// has left, and the page counts the running clock down from there. It says who has the game open,
// and when the one still here may claim the win from one who left. While it goes on, a player may
// ask to take back their last move, and the board steps back if the opponent allows it (see
// server/src/rooms/undo.rs). Once the game is over, either player may ask for a rematch, anyone
// with a name may go over it in a review (see server/src/reviews.rs), and any of its moves can be
// shown, to step through it. Anyone with a name may talk in the game's chat, players and watchers
// each among themselves until the game is over (see server/src/rooms/chat.rs). Two passes in a row
// stop play for both players to mark dead stones, and end the game once they accept the same
// marks; a player who disagrees resumes play, and a board both then pass on again is scored as it
// stands (see server/src/rooms/marking.rs).
//
// Kept apart from the game's page, which only shows it, so it can be tested without a page: the
// socket, the clock and the rules are passed in, and stood in for in the tests. It keeps the
// position and every move as played, not every board: a move taken back is taken back with the
// rules' `unplay`, and only the position shown is analysed. Drawing it is the page's.

import { marked, type Marked } from "../board/marking";
import type { Aim } from "../board/model";
import { boardOf, emptyPosition, isStep, passWouldEnd, type Board, type Color, type Move, type Played, type Position, type Rules } from "../board/rules";
import { liveSocket, type LiveHandlers, type LiveSocket } from "./socket";
import type {
  Clocks,
  FromBrowser,
  GameRatings,
  GameResult,
  Marking,
  PlayerName,
  Presence,
  Refusal,
  Rematch,
  Reviewing,
  Said,
  SideRating,
  ToBrowser,
  UndoRequest,
} from "./wire";

type GameMessage = Extract<ToBrowser, { type: "game" }>;
type MovedMessage = Extract<ToBrowser, { type: "moved" }>;
type UndoneMessage = Extract<ToBrowser, { type: "undone" }>;
type ResumedMessage = Extract<ToBrowser, { type: "resumed" }>;

/** Why the server didn't do what this page sent, in words. */
export const REFUSED: Record<Refusal, string> = {
  gameOver: "The game is over.",
  watching: "You're watching this game.",
  notYourMove: "It's not your move.",
  outOfDate: "Your board was behind. It has caught up.",
  illegal: "The rules don't allow that move.",
  notSaved: "The server couldn't save that. Try again.",
  notClaimable: "Your opponent is back, or hasn't been away 30 seconds yet.",
  notOver: "The game isn't over yet.",
  nameless: "Join the chat first.",
  emptyMessage: "Say something first.",
  longMessage: "That's too long to send: 500 characters at most.",
  nothingToUndo: "There's no move of yours to take back.",
  undoDeclined: "Your opponent declined to let you undo that move.",
  noUndoAsked: "Your opponent hasn't asked to take a move back.",
  marking: "Both passed: mark the dead groups, or resume play first.",
  notMarking: "Play has resumed.",
  noSuchStone: "There's no stone there.",
};

export interface LiveGameOptions {
  /** A rematch of this game has started, with this page's player in it: the page goes to it. */
  rematchStarted(game: number): void;
  /** The opponent asked this page's player for a rematch. */
  rematchAsked?(): void;
  /** The opponent asked this page's player to let them take back their last move. */
  undoAsked?(): void;
  /** The game is being gone over in this review, which this page asked for or was taken along to: the page goes to it. */
  reviewStarted?(review: string): void;
  /** Opens a socket that reconnects by itself; `liveSocket` unless stood in for. */
  openSocket?: <In, Out>(path: string, handlers: LiveHandlers<In>) => LiveSocket<Out>;
  /** This page's clock, in milliseconds: `performance.now` unless stood in for. */
  clock?: () => number;
}

/** What a game uses of the rules: to play the moves the server sends, and check where they lead. */
export type GameRules = Pick<Rules, "version" | "analyze" | "play" | "unplay" | "fingerprint">;

/** What the server last said of something that runs on, and when that arrived, by this page's clock. */
interface Told<T> {
  readonly told: T;
  readonly at: number;
}

export class LiveGame {
  /** The players, and the side this page plays, or null when it's watching. */
  players = $state.raw<{ B: PlayerName; W: PlayerName; you: Color | null } | null>(null);
  /** The board's size, in stones across: 9, 13 or 19. Null while the page waits for the game. */
  size = $state<number | null>(null);
  /** Whether each side has made a first move: until then, a side slow to make one calls the game off, and no clock runs. */
  started = $state(false);
  result = $state.raw<GameResult | null>(null);
  clocks = $state.raw<Told<Clocks> | null>(null);
  presence = $state.raw<Told<Presence> | null>(null);
  rematch = $state.raw<Rematch | null>(null);
  /** Whether taking back the last move was asked for, or declined. */
  undo = $state.raw<UndoRequest | null>(null);
  /** A rated game's ratings: each side's before it, and after once it's over. Null for a casual game. */
  ratings = $state.raw<GameRatings | null>(null);
  /** Whether the game began from a link rather than a search, or is a rematch of one that did. */
  byLink = $state(false);
  /** What's been said in the game that this page sees, in the order it was said. */
  chat = $state.raw<readonly Said[]>([]);
  /** The marking of dead stones, while two passes have stopped play for it. */
  marking = $state.raw<Told<Marking> | null>(null);
  /** Once the game is over, the stones its players agreed were dead, by index. */
  dead = $state.raw<readonly number[]>([]);
  /**
   * The board as it stands with the stones marked dead taken off, while marking, or once the game
   * is over if any were: scored without them, and drawn with them crossed. Null otherwise. Worked
   * out only when read.
   */
  readonly marked: Marked | null = $derived.by(() => {
    const dead = this.marking?.told.dead ?? (this.result && this.dead.length > 0 ? this.dead : null);
    return this.board && dead ? marked(this.#rules, this.board, dead) : null;
  });
  /** The review of the game going on when this page joined, once it's over: as the server said then. */
  reviewing = $state.raw<Reviewing | null>(null);
  connected = $state(false);
  /** Why the page can't go on, when it can't: shown in place of the game. */
  stopped = $state.raw<{ text: string; reload: boolean } | null>(null);
  /** What this page sent and the server hasn't answered yet. A placement stays drawn until then. */
  sent = $state.raw<Aim | "pass" | null>(null);
  /** Something to tell the player over the board, such as why a move wasn't played. */
  notice = $state.raw<{ text: string } | null>(null);

  /** The position after every move the server has sent, or null while the page waits for the game. */
  position = $state.raw<Position | null>(null);
  /** `position` as the page draws it, analysed each time it changes. */
  board = $state.raw<Board | null>(null);

  /** Every move the server has sent, as played: what a move taken back is taken back with. */
  #played = $state.raw<readonly Played[]>([]);
  /** After how many moves play last resumed from marking, as the server keeps it. */
  #resumedAfter = $state<number | null>(null);

  readonly #id: number;
  readonly #rules: GameRules;
  readonly #options: LiveGameOptions;
  readonly #clock: () => number;
  #socket: LiveSocket<FromBrowser> | null = null;
  /** Whether the server has sent the game since the socket last opened, so it hears what's sent. */
  #joined = false;
  /** A review asked for before the game came, public or private, sent once it has. */
  #reviewWaiting: { private: boolean } | null = null;

  constructor(id: number, rules: GameRules, options: LiveGameOptions) {
    this.#id = id;
    this.#rules = rules;
    this.#options = options;
    this.#clock = options.clock ?? (() => performance.now());
  }

  /** How many moves `position` has had. */
  get played(): number {
    return this.#played.length;
  }

  /** Whether this page may move now: it plays the side to move, and nothing it sent is unanswered. */
  get myMove(): boolean {
    const you = this.players?.you;
    return this.connected && !this.result && !this.marking && !this.sent && !!you && this.position?.toMove === you;
  }

  /** Whether this page may mark dead stones, accept the marks, or resume play: it plays, and the board is being marked. */
  get mayMark(): boolean {
    return this.connected && !this.result && !!this.marking && !!this.players?.you;
  }

  /** Whether this page's player has accepted the marks as they stand. */
  get accepted(): boolean {
    const you = this.players?.you;
    return !!you && !!this.marking?.told.accepted.includes(you);
  }

  /** Whether the opponent has accepted the marks as they stand. */
  get opponentAccepted(): boolean {
    const you = this.players?.you;
    return !!you && !!this.marking?.told.accepted.some((side) => side !== you);
  }

  /** One side's rating in a rated game: before it, and after once it's over. Null for a casual game. */
  ratingOf(side: Color): SideRating | null {
    return this.ratings && (side === "B" ? this.ratings.black : this.ratings.white);
  }

  /** Whether passing now would end the game, as the rules say. Only ever on this page's move. */
  get passEnds(): boolean {
    return this.myMove && !!this.position && passWouldEnd(this.#rules, this.position);
  }

  /**
   * Whether the board as it stands has been marked without agreement, only passes having been made
   * since play resumed: both passing on it again ends the game, with every stone alive.
   */
  get markedAlready(): boolean {
    return !!this.position && !this.marking && !this.result && this.#resumedAfter === this.played - this.position.passes;
  }

  /**
   * Whether this page may ask to take back the last move: it's this player's, the game goes on, and
   * nobody has asked about it yet.
   */
  get mayAskUndo(): boolean {
    const you = this.players?.you;
    return this.connected && !this.result && !this.marking && !this.undo && !!you && this.played > 0 && this.position?.toMove !== you;
  }

  /** Opens the game's socket. */
  connect(): void {
    const open = this.#options.openSocket ?? liveSocket;
    this.#socket = open<ToBrowser, FromBrowser>(`/ws/game/${this.#id}`, {
      onopen: () => {
        this.connected = true;
        this.#join();
      },
      onmessage: (message) => this.#receive(message),
      ondrop: () => {
        this.connected = false;
        this.#joined = false;
      },
    });
  }

  close(): void {
    this.#socket?.close();
  }

  /** Opens the game's socket again, as whoever this browser now plays as: after it becomes a guest, say. */
  reconnect(): void {
    this.close();
    this.connected = false;
    this.#joined = false;
    this.connect();
  }

  /** Tells the player something over the board, such as why a press played nothing. */
  tell(text: string): void {
    this.notice = { text };
  }

  /** Plays the move aimed at, if it's this page's move. */
  place(aim: Aim): void {
    if (!this.myMove) return;
    this.#send({ kind: "place", x: aim.at.x, y: aim.at.y });
    this.sent = aim;
  }

  pass(): void {
    if (!this.myMove) return;
    this.#send({ kind: "pass" });
    this.sent = "pass";
  }

  resign(): void {
    this.#socket?.send({ type: "resign" });
  }

  claimWin(): void {
    this.#socket?.send({ type: "claimWin" });
  }

  /** Asks for a rematch, or agrees to the one the opponent asked for. */
  askRematch(): void {
    this.#socket?.send({ type: "rematch" });
  }

  /** Declines the rematch the opponent asked for, or takes back this player's asking. */
  noRematch(): void {
    this.#socket?.send({ type: "noRematch" });
  }

  /** Asks the opponent to let this player take back their last move. */
  askUndo(): void {
    this.#socket?.send({ type: "askUndo", number: this.played });
  }

  /** Lets the opponent take back their last move, as they asked. */
  allowUndo(): void {
    this.#socket?.send({ type: "allowUndo", number: this.played });
  }

  /** Doesn't let the opponent take back their last move. */
  declineUndo(): void {
    this.#socket?.send({ type: "declineUndo", number: this.played });
  }

  /**
   * Goes over the game, once it's over, in a review: the one going on, or this player's own, which
   * takes everyone here along; or, `private`, this player's own private one. Sent once the game has
   * come, when it hasn't yet, as after `reconnect`.
   */
  review(options: { private: boolean }): void {
    if (this.#joined) this.#socket?.send({ type: "review", private: options.private });
    else this.#reviewWaiting = options;
  }

  /**
   * The board after the game's first `moves` moves, of those played: to step through a finished
   * game. Null while the page waits for the game.
   */
  boardAfter(moves: number): Board | null {
    if (!this.position) return null;
    let position = this.position;
    const kept = Math.max(0, Math.min(moves, this.played));
    for (let at = this.#played.length - 1; at >= kept; at--) position = this.#rules.unplay(position, this.#played[at]!.undo);
    return boardOf(this.#rules, position, kept > 0 ? this.#played[kept - 1]! : null);
  }

  /** Marks the group of stone `stone` dead, or alive again if it's marked. It shows once the server sends it back. */
  mark(stone: number): void {
    if (!this.mayMark || !this.marking) return;
    this.#socket?.send({ type: "mark", stone, dead: !this.marking.told.dead.includes(stone) });
  }

  /** Accepts the marks as this page shows them. */
  accept(): void {
    if (!this.mayMark || !this.marking) return;
    this.#socket?.send({ type: "accept", version: this.marking.told.version });
  }

  /** Doesn't accept the marks: both passes are taken back, and play goes on. */
  resume(): void {
    if (this.mayMark) this.#socket?.send({ type: "resume" });
  }

  /**
   * How long is left to agree on the marks at `now`, by this page's clock, in milliseconds: never
   * more than the server said, though the page's clock may not have ticked since it did.
   */
  markingLeft(now: number): number {
    if (!this.marking) return 0;
    const { told, at } = this.marking;
    return Math.max(0, told.leftMs - Math.max(0, now - at));
  }

  /** Says something in the game's chat. It shows once the server sends it back. */
  say(text: string): void {
    this.#socket?.send({ type: "say", text });
  }

  /** A side's time left at `now`, by this page's clock, in milliseconds: as told, less the time since if theirs is running. */
  timeLeft(side: Color, now: number): number {
    if (!this.clocks) return 0;
    const { told, at } = this.clocks;
    const left = side === "B" ? told.blackMs : told.whiteMs;
    return told.running === side ? Math.max(0, left - (now - at)) : left;
  }

  /** How long a player has been away at `now`, by this page's clock, in milliseconds, or null while they have the game open. */
  awayFor(side: Color, now: number): number | null {
    if (!this.presence) return null;
    const { told, at } = this.presence;
    const away = side === "B" ? told.blackAwayMs : told.whiteAwayMs;
    return away === null ? null : away + (now - at);
  }

  /** Asks for the game, saying how many of its moves this page already has. */
  #join(): void {
    this.#socket?.send({ type: "join", rules: this.#rules.version, seen: this.played });
  }

  #send(move: Move): void {
    this.#socket?.send({ type: "move", number: this.played + 1, move });
  }

  #receive(message: ToBrowser): void {
    switch (message.type) {
      case "game":
        return this.#start(message);
      case "moved":
        return this.#moved(message);
      case "ended":
        this.result = message.result;
        this.clocks = this.#told(message.clocks);
        this.ratings = message.ratings;
        this.chat = message.chat;
        this.marking = null;
        this.dead = message.dead;
        return;
      case "marking":
        this.marking = this.#told(message.marking);
        return;
      case "resumed":
        return this.#resumed(message);
      case "said":
        this.chat = [...this.chat, message.said];
        return;
      case "undo":
        return this.#undoSaid(message.request);
      case "undone":
        return this.#undone(message);
      case "presence":
        this.presence = this.#told(message.presence);
        return;
      case "rematch":
        return this.#rematchSaid(message.rematch);
      case "review":
        return this.#options.reviewStarted?.(message.review);
      case "refused":
        this.sent = null;
        this.tell(REFUSED[message.reason]);
        if (message.reason === "outOfDate") this.#startOver();
        return;
      case "reload":
        return this.#stop("This page is out of date: the rules have changed since it was loaded.", true);
      case "missing":
        return this.#stop("There's no such game.", false);
      case "unreadable":
        return this.#stop(
          `This game can't be shown: the rules have changed since it was played, and from move ${message.from} they no longer replay it as it went.`,
          false,
        );
    }
  }

  /** Takes in the game: the players, and the moves this page doesn't have yet. */
  #start(game: GameMessage): void {
    this.players = { B: game.black, W: game.white, you: game.you };
    this.size = game.size;
    this.result = game.result;
    this.started = game.started;
    this.clocks = this.#told(game.clocks);
    this.presence = this.#told(game.presence);
    // Taken as it stands: a rematch that started while this page was away isn't gone to.
    this.rematch = game.rematch;
    this.undo = game.undo;
    this.ratings = game.ratings;
    this.byLink = game.byLink;
    this.chat = game.chat;
    this.reviewing = game.reviewing;
    this.marking = game.marking && this.#told(game.marking);
    this.#resumedAfter = game.resumedAfter;
    this.dead = game.dead;
    this.#joined = true;
    if (this.#reviewWaiting) {
      this.#socket?.send({ type: "review", ...this.#reviewWaiting });
      this.#reviewWaiting = null;
    }
    this.sent = null; // a move sent before a reconnection is among `game.moves` if it was played
    const fromScratch = game.first === 0;
    if (fromScratch) {
      this.position = emptyPosition(game.radius, game.komi);
      this.#played = [];
    }
    if (game.first !== this.played || !game.moves.every((move) => this.#apply(move))) return this.#startOver();
    if (this.#rules.fingerprint(this.position!) !== game.fingerprint) {
      // Behind is mended by starting over. A board that differs even then disagrees with the
      // server's rules, and playing on would only show a game the server isn't refereeing.
      if (fromScratch) this.#stop("This board disagrees with the server's.", true);
      else this.#startOver();
      return;
    }
    this.#show();
  }

  /** Takes in a move the server played: this page's own, its opponent's, or one it's watching. */
  #moved({ number, move, fingerprint, started, clocks }: MovedMessage): void {
    this.clocks = this.#told(clocks);
    this.started = started;
    // Nobody has asked to take back a move just played, and one asked of the move before has lapsed.
    this.undo = null;
    // While starting over, the game asked for will include this move.
    if (!this.position) return;
    if (number !== this.played + 1 || !this.#apply(move) || this.#rules.fingerprint(this.position!) !== fingerprint) {
      return this.#startOver();
    }
    this.sent = null;
    this.#show();
  }

  /** Takes back the last move, as the server did: the board steps back to the position before it. */
  #undone({ number, fingerprint, clocks, undo }: UndoneMessage): void {
    this.clocks = this.#told(clocks);
    this.undo = undo;
    // While starting over, the game asked for won't have this move.
    if (!this.position) return;
    const last = this.#played.at(-1);
    if (!last || number !== this.played) return this.#startOver();
    this.position = this.#rules.unplay(this.position, last.undo);
    this.#played = this.#played.slice(0, -1);
    if (this.#resumedAfter !== null && this.#resumedAfter > this.played) this.#resumedAfter = null;
    if (this.#rules.fingerprint(this.position) !== fingerprint) return this.#startOver();
    this.#show();
  }

  /** Takes back both passes, as the server did on leaving marking: play goes on from before them. */
  #resumed({ number, fingerprint, clocks }: ResumedMessage): void {
    this.clocks = this.#told(clocks);
    this.marking = null;
    this.undo = null;
    // While starting over, the game asked for won't have the passes.
    if (!this.position) return;
    if (number !== this.played || this.played < 2) return this.#startOver();
    for (const pass of this.#played.slice(-2).reverse()) this.position = this.#rules.unplay(this.position!, pass.undo);
    this.#played = this.#played.slice(0, -2);
    this.#resumedAfter = this.played;
    if (this.#rules.fingerprint(this.position!) !== fingerprint) return this.#startOver();
    this.#show();
  }

  /** Takes in what the server says of a request to take back the last move. */
  #undoSaid(request: UndoRequest): void {
    this.undo = request;
    const you = this.players?.you;
    if (request === "asked" && you && this.position?.toMove === you) this.#options.undoAsked?.();
  }

  /** Plays a move the server played on this page's position. False if the rules here refuse it. */
  #apply(move: Move): boolean {
    if (!this.position) return false;
    const step = this.#rules.play(this.position, move);
    if (!isStep(step)) return false;
    this.#played = [...this.#played, { move: step.move, removed: step.removed, undo: step.undo }];
    this.position = step.after;
    return true;
  }

  /** Draws the position as it now stands. */
  #show(): void {
    this.board = this.position && boardOf(this.#rules, this.position, this.#played.at(-1) ?? null);
  }

  /** Takes in what the server says of the rematch, as it happens. */
  #rematchSaid(said: Rematch | null): void {
    this.rematch = said;
    const you = this.players?.you;
    if (!you) return;
    if (said?.state === "started") this.#options.rematchStarted(said.game);
    else if (said?.state === "asked" && said.by !== you) this.#options.rematchAsked?.();
  }

  #told<T>(told: T): Told<T> {
    return { told, at: this.#clock() };
  }

  /** Forgets the game's moves and asks for all of them again. */
  #startOver(): void {
    this.position = null;
    this.board = null;
    this.#played = [];
    this.sent = null;
    this.#join();
  }

  #stop(text: string, reload: boolean): void {
    this.stopped = { text, reload };
    this.#socket?.close();
  }
}
