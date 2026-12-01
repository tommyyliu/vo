// The Play page's lobby with its socket stood in for: what it sends, and what it does with what it
// hears. See ./playLobby.svelte.ts.

import { afterEach, describe, expect, it, vi } from "vitest";
import { CALLED_OFF, PlayLobby, REFUSED, type PlayLobbyOptions } from "./playLobby.svelte";
import type { LiveHandlers, LiveSocket } from "./socket";
import type { FromPlay, Notice, OpenGame, PlayerName, ToPlay } from "./wire";

type Hello = Extract<ToPlay, { type: "hello" }>;

const ANN: PlayerName = { name: "Odd Otter", guest: true };
const lobbies: PlayLobby[] = [];

afterEach(() => {
  for (const lobby of lobbies.splice(0)) lobby.close();
  vi.useRealTimers();
});

interface StandIn {
  path: string;
  handlers: LiveHandlers<ToPlay | Notice>;
  sent: FromPlay[];
  closed: boolean;
}

/** A lobby whose sockets are stand-ins, which record what it sends and let the test be the server. */
function lobbyFor(player: PlayerName = ANN) {
  const sockets: StandIn[] = [];
  const started: number[] = [];
  const ensurePlayer = vi.fn<NonNullable<PlayLobbyOptions["ensurePlayer"]>>(async () => player);
  const lobby = new PlayLobby({
    started: (game) => started.push(game),
    ensurePlayer,
    openSocket: <In, Out>(path: string, handlers: LiveHandlers<In>): LiveSocket<Out> => {
      const socket: StandIn = { path, handlers: handlers as LiveHandlers<ToPlay | Notice>, sent: [], closed: false };
      sockets.push(socket);
      return {
        send: (message) => socket.sent.push(message as FromPlay),
        close: () => (socket.closed = true),
      };
    },
  });
  lobbies.push(lobby);
  const socket = (): StandIn => sockets.at(-1)!;
  const hear = (message: ToPlay | Notice): void => socket().handlers.onmessage(message);
  const hello = (more: Partial<Hello> = {}): void =>
    hear({ type: "hello", player, started: [], calledOff: [], ...more });
  const searching = (size: number): void =>
    hear({ type: "lobby", yours: { size, waited: 0 }, open: [], here: 1 });
  /** Connected, as the player: where most tests begin. */
  const ready = (): void => {
    lobby.connect(player.name);
    hello();
  };
  return { lobby, sockets, socket, started, hear, hello, ready, searching, ensurePlayer };
}

describe("PlayLobby", () => {
  it("keeps its id across connections, in the socket's address", () => {
    const t = lobbyFor();
    t.lobby.connect(null);
    t.lobby.connect(ANN.name);
    expect(t.lobby.tab).toMatch(/^[0-9a-f]{32}$/);
    expect(t.sockets.map((socket) => socket.path)).toEqual([
      `/ws/lobby?tab=${t.lobby.tab}`,
      `/ws/lobby?tab=${t.lobby.tab}`,
    ]);
    expect(t.sockets[0].closed).toBe(true);
  });

  it("searches only once its socket speaks for a player", async () => {
    const t = lobbyFor();
    t.lobby.connect(null);
    t.hello({ player: null });
    await t.lobby.playOnline(9);
    expect(t.lobby.busy).toBe(true);
    expect(t.sockets).toHaveLength(2);
    expect(t.socket().sent).toEqual([]);

    // The page observed the guest name too. It reuses the connection that's already opening.
    t.lobby.connect(ANN.name);
    expect(t.sockets).toHaveLength(2);
    t.hello();
    expect(t.socket().sent).toEqual([{ type: "search", size: 9 }]);
    expect(t.lobby.busy).toBe(true);
    t.searching(9);
    expect(t.lobby.busy).toBe(false);
    expect(t.lobby.yours?.size).toBe(9);
  });

  it("re-enables Play after three seconds without a hello and ignores a late hello", async () => {
    vi.useFakeTimers();
    const t = lobbyFor();
    t.lobby.connect(ANN.name);
    await t.lobby.playOnline(9);

    vi.advanceTimersByTime(2999);
    expect(t.lobby.busy).toBe(true);
    expect(t.lobby.error).toBe("");
    vi.advanceTimersByTime(1);
    expect(t.lobby.busy).toBe(false);
    expect(t.lobby.error).toMatch(/try again/i);

    t.hello();
    expect(t.socket().sent).toEqual([]);

    const expiredSocket = t.socket();
    await t.lobby.playOnline(13);
    expect(t.ensurePlayer).toHaveBeenLastCalledWith(expect.objectContaining({ refresh: true }));
    expect(expiredSocket.closed).toBe(true);
    expiredSocket.handlers.onmessage({ type: "hello", player: ANN, started: [], calledOff: [] });
    expect(t.socket().sent).toEqual([]);
    t.hello();
    t.searching(13);
    expect(t.lobby.error).toBe("");
    expect(t.socket().sent).toEqual([{ type: "search", size: 13 }]);
  });

  it("explains a missing session as soon as the new socket answers anonymously", async () => {
    const t = lobbyFor();
    t.lobby.connect(null);
    t.hello({ player: null });
    await t.lobby.playOnline(9);
    expect(t.lobby.busy).toBe(true);

    t.hello({ player: null });
    expect(t.lobby.busy).toBe(false);
    expect(t.lobby.error).toMatch(/cookies/i);
    expect(t.socket().sent).toEqual([]);
  });

  it("abandons guest creation if it is still waiting when joining times out", async () => {
    vi.useFakeTimers();
    const t = lobbyFor();
    t.lobby.connect(null);
    const guest = Promise.withResolvers<PlayerName>();
    t.ensurePlayer.mockReturnValueOnce(guest.promise);
    const pressed = t.lobby.playOnline(9);

    vi.advanceTimersByTime(3000);
    expect(t.lobby.busy).toBe(false);
    expect(t.ensurePlayer.mock.lastCall?.[0]?.signal?.aborted).toBe(true);
    guest.resolve(ANN);
    await pressed;
    expect(t.sockets).toHaveLength(1);
    expect(t.socket().sent).toEqual([]);
  });

  it("cancels an unconfirmed search when joining times out", async () => {
    vi.useFakeTimers();
    const t = lobbyFor();
    t.ready();
    await t.lobby.playOnline(9);
    vi.advanceTimersByTime(3000);

    expect(t.lobby.busy).toBe(false);
    expect(t.lobby.error).toMatch(/try again/i);
    t.hello();
    expect(t.socket().sent).toEqual([{ type: "search", size: 9 }, { type: "cancel" }]);
  });

  it("searches again after a dropped connection", async () => {
    const t = lobbyFor();
    t.ready();
    await t.lobby.playOnline(13);
    t.socket().handlers.ondrop?.();
    expect(t.lobby.connected).toBe(false);
    t.hello();
    expect(t.lobby.connected).toBe(true);
    expect(t.socket().sent).toEqual([
      { type: "search", size: 13 },
      { type: "search", size: 13 },
    ]);
  });

  it("forgets the previous player's search when the tab changes accounts", async () => {
    const t = lobbyFor();
    const other = { name: "Calm Camel", guest: false };
    t.ready();
    await t.lobby.playOnline(13);
    t.searching(13);

    t.lobby.connect(other.name);
    t.hello({ player: other });
    expect(t.socket().sent).toEqual([]);

    t.lobby.connect(ANN.name);
    t.hello();
    expect(t.socket().sent).toEqual([]);
  });

  it("doesn't search again once cancelled", async () => {
    const t = lobbyFor();
    t.ready();
    await t.lobby.playOnline(9);
    t.lobby.cancel();
    t.hello();
    expect(t.socket().sent).toEqual([{ type: "search", size: 9 }, { type: "cancel" }]);
  });

  it("goes to its game when the server says it has begun", () => {
    const t = lobbyFor();
    t.ready();
    t.hear({ type: "gameStarted", game: 5 });
    expect(t.started).toEqual([5]);
  });

  it("opens a game it was paired into while away, rather than searching again", async () => {
    const t = lobbyFor();
    t.ready();
    await t.lobby.playOnline(9);
    t.hello({ started: [42] });
    expect(t.started).toEqual([42]);
    expect(t.socket().sent).toEqual([{ type: "search", size: 9 }]);
  });

  it("says once that its game was called off, and doesn't search again", async () => {
    const t = lobbyFor();
    t.ready();
    await t.lobby.playOnline(9);
    t.hello({ calledOff: [7] });
    expect(t.lobby.error).toBe(CALLED_OFF);
    expect(t.socket().sent).toEqual([{ type: "search", size: 9 }]);

    // The server says so on every reconnect for a minute; the page has said it already.
    t.lobby.error = "";
    t.hello({ calledOff: [7] });
    expect(t.lobby.error).toBe("");
  });

  it("keeps searching when a take finds its game gone, but not when its search is refused", async () => {
    const t = lobbyFor();
    t.ready();
    await t.lobby.playOnline(9);
    t.hear({ type: "refused", reason: "gone" });
    expect(t.lobby.error).toBe(REFUSED.gone);
    t.hello();
    expect(t.socket().sent).toHaveLength(2);

    t.hear({ type: "refused", reason: "notSaved" });
    t.hello();
    expect(t.socket().sent).toHaveLength(2);
  });

  it("takes an open game by its search", async () => {
    const t = lobbyFor();
    t.ready();
    const game: OpenGame = { search: 3, player: { name: "Calm Camel", guest: true }, size: 13, waited: 4 };
    await t.lobby.take(game);
    expect(t.socket().sent).toEqual([{ type: "take", search: 3 }]);
  });

  it("shows the lobby as the server sends it", () => {
    const t = lobbyFor();
    t.ready();
    const open: OpenGame[] = [{ search: 1, player: { name: "Calm Camel", guest: true }, size: 9, waited: 12 }];
    t.hear({ type: "lobby", yours: { size: 13, waited: 3 }, open, here: 2 });
    expect(t.lobby.yours).toEqual({ size: 13, waited: 3 });
    expect(t.lobby.open).toEqual(open);
    expect(t.lobby.here).toBe(2);
  });
});
