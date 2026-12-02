// The Play page's lobby: its socket, and what comes over it. Play online is automatch: the page asks
// for a size and a side, and the server pairs it with a search that fits, or it waits. You wait on this
// page: a search lives only as long as the page's socket, so leaving or reloading ends it (see
// server/src/lobby.rs). The socket brings this page's own search as it starts and stops, and the news
// when its game begins. If that news is lost with a dropped connection, the server tells the page
// again when it reconnects, by the page's own id.
//
// Kept apart from PlayOnline.svelte, which only shows it, so it can be tested without a page: the
// socket and the step that makes a browser a player are passed in, and stood in for in the tests.

import { ensurePlayer } from "./me.svelte";
import { liveSocket, type LiveHandlers, type LiveSocket } from "./socket";
import type { ColorChoice, FromPlay, LobbyRefusal, Notice, Searching, ToPlay } from "./wire";

type Hello = Extract<ToPlay, { type: "hello" }>;
type Join = Extract<FromPlay, { type: "search" }>;

interface JoinAttempt {
  request: Join;
  timer: ReturnType<typeof setTimeout>;
  controller: AbortController;
  player?: string;
  sent: boolean;
}

export interface PlayLobbyOptions {
  /** This page's game has begun: the page goes to it. */
  started(game: number): void;
  /** Opens a socket that reconnects by itself; `liveSocket` unless stood in for. */
  openSocket?: <In, Out>(path: string, handlers: LiveHandlers<In>) => LiveSocket<Out>;
  /** Makes this browser a player if needed, checking its session again on a retry. */
  ensurePlayer?: typeof ensurePlayer;
}

/** Why the lobby didn't do what this page asked, in words. */
export const REFUSED: Record<LobbyRefusal, string> = {
  notSignedIn: "You weren't signed in, so nothing was searched for. Reload and try again.",
  badSize: "A board is 9, 13 or 19 stones across.",
  ratedNeedsAccount: "Rated games are for players with an account. Log in or sign up first.",
  gone: "The connection to the server was lost. Try again.",
  notSaved: "The server couldn't start the game. Try again.",
};

export const CALLED_OFF = "Your game was called off: you weren't back in time to make a first move.";
const JOIN_TIMEOUT_MS = 3000;
const JOIN_TIMED_OUT = "Couldn't join online play. Try again.";
const SESSION_MISSING = "Couldn't sign in to online play. Check that cookies are enabled and try again.";

export class PlayLobby {
  /** This tab's search, if it has one. */
  yours = $state.raw<Searching | null>(null);
  /** When the page last heard of its search, by its own clock: the wait counts on from there. */
  arrived = $state(Date.now());
  connected = $state(true);
  error = $state("");

  /** The search waiting for the lobby to confirm it. */
  get joining(): Join | null {
    return this.#attempt?.request ?? null;
  }

  get busy(): boolean {
    return this.joining !== null;
  }

  /**
   * This page's own id, the same across its connections; a reload makes a new page. Made with
   * `getRandomValues`, which, unlike `randomUUID`, works on a plain-HTTP page too, such as a phone
   * trying the site over the local network.
   */
  readonly tab = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");

  readonly #started: (game: number) => void;
  readonly #openSocket: NonNullable<PlayLobbyOptions["openSocket"]>;
  readonly #ensurePlayer: NonNullable<PlayLobbyOptions["ensurePlayer"]>;
  #socket: LiveSocket<FromPlay> | null = null;
  /**
   * What this player was searching for. The server's search went with the old connection,
   * so the page can search again if it reconnects as the same player.
   */
  #wanted: { size: number; color: ColorChoice; rated: boolean; player: string } | null = null;
  /** The browser's player when the socket was opened. */
  #socketFor: string | null = null;
  /** Who the socket speaks for, or undefined while waiting for its hello. */
  #socketPlayer: string | null | undefined;
  #attempt = $state.raw<JoinAttempt | null>(null);
  #retryJoin = false;
  /** Games this page has said were called off. The server says so on every reconnect for a minute. */
  readonly #toldCalledOff = new Set<number>();

  constructor(options: PlayLobbyOptions) {
    this.#started = options.started;
    this.#openSocket = options.openSocket ?? liveSocket;
    this.#ensurePlayer = options.ensurePlayer ?? ensurePlayer;
  }

  /**
   * Opens the socket as whoever this browser plays as now, closing any it had. The server knows a
   * socket's player only from when it connected, so the page does this again whenever that changes.
   */
  connect(player: string | null): void {
    if (this.#socket && this.#socketFor === player) return;
    this.#reconnect(player);
  }

  #reconnect(player: string | null): void {
    this.#socket?.close();
    this.#socketFor = player;
    this.#socketPlayer = undefined;
    const socket = this.#openSocket<ToPlay | Notice, FromPlay>(`/ws/lobby?tab=${this.tab}`, {
      onmessage: (message) => {
        if (this.#socket === socket) this.#received(message);
      },
      ondrop: () => {
        if (this.#socket !== socket) return;
        this.#socketPlayer = undefined;
        this.connected = false;
      },
    });
    this.#socket = socket;
  }

  close(): void {
    this.#socket?.close();
    this.#socket = null;
    this.#socketPlayer = undefined;
    this.#finishJoin();
  }

  playOnline(size: number, color: ColorChoice, rated: boolean): Promise<void> {
    return this.#join({ type: "search", size, color, rated });
  }

  cancel(): void {
    this.#wanted = null;
    this.#finishJoin();
    this.#send({ type: "cancel" });
  }

  #received(message: ToPlay | Notice): void {
    switch (message.type) {
      case "hello":
        return this.#hello(message);
      case "lobby": {
        this.yours = message.yours;
        this.arrived = Date.now();
        // The search this page sent is confirmed once the server says it's waiting on it.
        const sent = this.#attempt?.sent ? this.#attempt.request : null;
        const yours = message.yours;
        if (sent && yours && sent.size === yours.size && sent.color === yours.color && sent.rated === yours.rated) {
          this.#finishJoin();
        }
        return;
      }
      case "refused":
        // A refused search isn't tried again.
        this.#wanted = null;
        if (this.#attempt?.sent) this.#finishJoin();
        this.error = REFUSED[message.reason];
        return;
      case "gameStarted":
        return this.#gameStarted(message.game);
    }
  }

  /** The socket has connected, again or for the first time. */
  #hello(message: Hello): void {
    this.connected = true;
    this.#socketPlayer = message.player?.name ?? null;
    // A game this page was paired into while its socket was down, its news lost with it.
    const missed = message.started.at(-1);
    if (missed !== undefined) return this.#gameStarted(missed);
    const calledOff = message.calledOff.filter((game) => !this.#toldCalledOff.has(game));
    if (calledOff.length > 0) {
      for (const game of calledOff) this.#toldCalledOff.add(game);
      this.#wanted = null;
      this.error = CALLED_OFF;
    }
    if (this.#wanted && this.#wanted.player === this.#socketPlayer) {
      const { size, color, rated } = this.#wanted;
      this.#send({ type: "search", size, color, rated });
    } else {
      this.#wanted = null;
    }
    this.#sendJoin();
  }

  #gameStarted(game: number): void {
    this.#wanted = null;
    this.#finishJoin();
    this.#started(game);
  }

  /** Gets a player if needed, then lets the socket confirm them before sending the request. */
  async #join(request: Join): Promise<void> {
    if (this.#attempt) return;
    this.error = "";
    const retry = this.#retryJoin;
    const previousSocket = this.#socket;
    this.#retryJoin = false;
    const attempt: JoinAttempt = {
      request,
      sent: false,
      controller: new AbortController(),
      timer: setTimeout(() => {
        if (attempt.sent) this.cancel();
        this.#failJoin(JOIN_TIMED_OUT);
      }, JOIN_TIMEOUT_MS),
    };
    this.#attempt = attempt;
    try {
      const player = await this.#ensurePlayer({ refresh: retry, signal: attempt.controller.signal });
      if (this.#attempt !== attempt) return;
      attempt.player = player.name;
      if (retry && this.#socket === previousSocket) this.#reconnect(player.name);
      else this.connect(player.name);
      this.#sendJoin();
    } catch (e) {
      if (this.#attempt === attempt) this.#failJoin(e instanceof Error ? e.message : String(e));
    }
  }

  #sendJoin(): void {
    const attempt = this.#attempt;
    if (!attempt?.player || attempt.sent || this.#socketPlayer === undefined) return;
    if (this.#socketFor !== attempt.player) return;
    if (this.#socketPlayer === null) return this.#failJoin(SESSION_MISSING);
    if (this.#socketPlayer !== attempt.player) return this.#failJoin(JOIN_TIMED_OUT);

    attempt.sent = true;
    const { size, color, rated } = attempt.request;
    this.#wanted = { size, color, rated, player: attempt.player };
    this.#send(attempt.request);
  }

  #failJoin(message: string): void {
    this.#finishJoin();
    this.#retryJoin = true;
    this.error = message;
  }

  #finishJoin(): void {
    const attempt = this.#attempt;
    if (!attempt) return;
    this.#attempt = null;
    clearTimeout(attempt.timer);
    attempt.controller.abort();
  }

  #send(message: FromPlay): void {
    this.#socket?.send(message);
  }
}
