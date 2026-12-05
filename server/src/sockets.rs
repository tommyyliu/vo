//! What every socket shares: a browser tab's connection, and the server's end of its socket.
//!
//! Each tab opens its own socket. Whatever the server has to tell a tab goes into that tab's
//! outbox, through its `Connection`, so a room or the lobby can reach it from anywhere. The
//! `Tab` owns the socket itself, and sends the outbox on while it waits for the tab to speak.
//!
//! A socket can look open long after its page has gone, when a phone locks or a laptop loses
//! its network without saying goodbye. So every socket carries a heartbeat: the server sends a
//! ping every 10 seconds, the page's socket code answers it, and a tab the server hasn't heard
//! from in 20 seconds is taken as gone. The page does the same the other way round (see
//! client/src/lib/live/socket.ts). These are ordinary messages rather than the protocol's own
//! pings, which browsers answer without the page, and which the page can't see.

use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;

use axum::extract::WebSocketUpgrade;
use axum::extract::ws::{Message, WebSocket};
use serde::Serialize;
use tokio::sync::mpsc::{UnboundedReceiver, UnboundedSender, unbounded_channel};
use tokio::time::{Instant, Interval, MissedTickBehavior, interval_at};

/// How often the server pings a tab.
const PING_EVERY: Duration = Duration::from_secs(10);
/// How long a tab can be silent, pings unanswered, before it's taken as gone.
const SILENT_FOR: Duration = Duration::from_secs(20);
/// The most a tab may send in one message, in bytes, but on a socket that takes more: far more
/// than a move, a chat line or a search, the most any page of ours sends.
pub const SMALL_MESSAGES: usize = 64 << 10;

/// The heartbeat's two messages, exactly as each end writes them.
const PING: &str = r#"{"type":"ping"}"#;
const PONG: &str = r#"{"type":"pong"}"#;

/// A socket's upgrade, taking no message from the tab larger than `largest` bytes. One larger
/// closes the socket, before any of it is read: only a page that isn't ours sends one.
pub fn limited(ws: WebSocketUpgrade, largest: usize) -> WebSocketUpgrade {
    ws.max_message_size(largest).max_frame_size(largest)
}

/// A way to send to one tab, kept by whatever needs to reach it.
#[derive(Clone)]
pub struct Connection {
    pub id: u64,
    outbox: UnboundedSender<String>,
}

impl Connection {
    /// Sends a message to this tab. False once the tab has gone.
    pub fn send(&self, message: &impl Serialize) -> bool {
        self.send_json(to_json(message))
    }

    /// Sends a message already written as JSON, for when many tabs get the same one.
    pub fn send_json(&self, json: String) -> bool {
        self.outbox.send(json).is_ok()
    }
}

/// The server's end of one tab's socket.
pub struct Tab {
    socket: WebSocket,
    outbox: UnboundedReceiver<String>,
    pings: Interval,
    /// When the tab last sent anything, an answer to a ping included.
    heard: Instant,
}

impl Tab {
    /// The next text message the tab sends, or None once it has gone: closed, or silent for
    /// too long. Meanwhile, sends it everything that arrives in its outbox, and keeps the
    /// heartbeat, whose messages never come out of here.
    pub async fn next_text(&mut self) -> Option<String> {
        loop {
            tokio::select! {
                incoming = self.socket.recv() => {
                    self.heard = Instant::now();
                    match incoming {
                        Some(Ok(Message::Text(text))) if text.as_str() == PONG => {}
                        Some(Ok(Message::Text(text))) => return Some(text.to_string()),
                        Some(Ok(Message::Close(_)) | Err(_)) | None => return None,
                        // Binary, or the protocol's own pings: nothing a page of ours sends.
                        Some(Ok(_)) => {}
                    }
                },
                outgoing = self.outbox.recv() => {
                    let json = outgoing?;
                    if self.socket.send(Message::Text(json.into())).await.is_err() {
                        return None;
                    }
                }
                _ = self.pings.tick() => {
                    if self.heard.elapsed() >= SILENT_FOR {
                        return None;
                    }
                    if self.socket.send(Message::Text(PING.into())).await.is_err() {
                        return None;
                    }
                }
            }
        }
    }
}

/// Takes over a tab's socket: a connection to hand out, and the tab to serve.
pub fn open(socket: WebSocket) -> (Connection, Tab) {
    let (connection, receiver) = connection();
    let mut pings = interval_at(Instant::now() + PING_EVERY, PING_EVERY);
    pings.set_missed_tick_behavior(MissedTickBehavior::Delay);
    let tab = Tab {
        socket,
        outbox: receiver,
        pings,
        heard: Instant::now(),
    };
    (connection, tab)
}

/// A new connection, with the outbox it sends into.
fn connection() -> (Connection, UnboundedReceiver<String>) {
    static NEXT_ID: AtomicU64 = AtomicU64::new(1);
    let (sender, receiver) = unbounded_channel();
    let connection = Connection {
        id: NEXT_ID.fetch_add(1, Ordering::Relaxed),
        outbox: sender,
    };
    (connection, receiver)
}

/// A connection with no socket behind it, and what it's sent, for tests.
#[cfg(test)]
pub fn test_connection() -> (Connection, UnboundedReceiver<String>) {
    connection()
}

pub fn to_json(message: &impl Serialize) -> String {
    serde_json::to_string(message).expect("every message can be written as JSON")
}
