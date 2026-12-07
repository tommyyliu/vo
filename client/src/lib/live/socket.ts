// A socket to this site that reconnects by itself, for the pages that are live: Play, a game, or a
// challenge waiting to be accepted.
//
// It keeps the heartbeat too (server/src/sockets.rs). The server sends a ping every 10 seconds, and
// this answers it, so the server can tell the page is still there. The other way round, a
// connection that has said nothing for 15 seconds, a ping 5 seconds late, has died without closing,
// as one can when a network goes away quietly, so it's dropped and opened again.
//
// And it follows the page's own life. Leaving the page closes the socket at once, so the server
// hears of it then, rather than whenever the browser gets round to it, and the browser can keep the
// page for the back button. Coming back to a page it kept, or to a tab that was frozen in the
// background, opens a connection at once if the old one didn't survive.

export interface LiveSocket<Out> {
  /** Sends a message, or drops it while reconnecting: on reconnecting, the page speaks up again in `onopen`. */
  send(message: Out): void;
  /** Closes the socket for good. */
  close(): void;
}

export interface LiveHandlers<In> {
  /** Runs each time the socket connects, the first time and after every reconnection. */
  onopen?(): void;
  onmessage(message: In): void;
  /** Runs when the connection drops, before it tries again. */
  ondrop?(): void;
}

const FIRST_WAIT_MS = 500;
const LONGEST_WAIT_MS = 5000;
/** How long a connection can stay silent before it's taken as dead: a ping 5 seconds late, as the server allows a pong. */
const SILENT_MS = 15_000;
/** The heartbeat's two messages, exactly as each end writes them. */
const PING = '{"type":"ping"}';
const PONG = '{"type":"pong"}';

/**
 * Opens a socket to `path` on this site, with messages written as JSON. When the connection drops, or goes
 * silent, it tries again, waiting twice as long each time, up to 5 seconds, until it connects or is closed.
 */
export function liveSocket<In, Out>(path: string, handlers: LiveHandlers<In>): LiveSocket<Out> {
  const url = `${location.protocol === "https:" ? "wss:" : "ws:"}//${location.host}${path}`;
  let socket: WebSocket | null = null;
  let wait = FIRST_WAIT_MS;
  let retry: ReturnType<typeof setTimeout> | undefined;
  /** When the server last said anything on this connection, or when it was opened. */
  let heard = Date.now();
  let closed = false;

  function connect(): void {
    const opened = new WebSocket(url);
    socket = opened;
    heard = Date.now();
    opened.onopen = () => {
      wait = FIRST_WAIT_MS;
      handlers.onopen?.();
    };
    opened.onmessage = (event) => {
      heard = Date.now();
      if (event.data === PING) opened.send(PONG);
      else handlers.onmessage(JSON.parse(event.data));
    };
    opened.onclose = lost;
  }

  /** Closes the connection, if there is one, and hears nothing more from it. */
  function letGo(): void {
    if (!socket) return;
    const old = socket;
    socket = null;
    // A silent connection may take long to finish closing; nothing more is heard from it meanwhile.
    old.onopen = old.onmessage = old.onclose = null;
    old.close();
  }

  /** The connection has gone, closed or silent: it's let go, and another tried after a wait. */
  function lost(): void {
    if (closed || !socket) return;
    letGo();
    handlers.ondrop?.();
    retry = setTimeout(connect, wait);
    wait = Math.min(2 * wait, LONGEST_WAIT_MS);
  }

  const silent = (): boolean => Date.now() - heard > SILENT_MS;

  // A connection still opening counts as silent too: one that never opens is as dead.
  const listening = setInterval(() => {
    if (socket && silent()) lost();
  }, 1000);

  /** The page is leaving: closes the connection now, without trying again. */
  function leaving(): void {
    clearTimeout(retry);
    letGo();
  }

  /** The page is showing again: connects at once, unless the connection it has is still alive. */
  function back(): void {
    if (closed || document.visibilityState !== "visible") return;
    if (socket && !silent()) return;
    clearTimeout(retry);
    letGo();
    wait = FIRST_WAIT_MS;
    connect();
  }

  window.addEventListener("pagehide", leaving);
  window.addEventListener("pageshow", back);
  document.addEventListener("visibilitychange", back);

  connect();
  return {
    send(message) {
      if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
    },
    close() {
      closed = true;
      clearTimeout(retry);
      clearInterval(listening);
      window.removeEventListener("pagehide", leaving);
      window.removeEventListener("pageshow", back);
      document.removeEventListener("visibilitychange", back);
      socket?.close();
    },
  };
}
