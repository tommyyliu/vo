//! What every socket shares: a browser tab's connection, and the server's end of its socket.
//!
//! Each tab opens its own socket. Whatever the server has to tell a tab goes into that tab's
//! outbox, through its `Connection`, so a room or the lobby can reach it from anywhere. The
//! `Tab` owns the socket itself, and sends the outbox on while it waits for the tab to speak.
//!
//! A socket can look open long after its page has gone, when a phone locks or a laptop loses
//! its network without saying goodbye. So every socket carries a heartbeat: the server sends a
//! ping every 10 seconds, the page's socket code answers it, and a tab that sends nothing in the
//! 5 seconds after a ping is taken as gone, so a tab that vanishes is known to within 5 to 15
//! seconds. Anything the tab sends counts as an answer. The page does the same the other way
//! round (see client/src/lib/live/socket.ts). These are ordinary messages rather than the protocol's own
//! pings, which browsers answer without the page, and which the page can't see.

use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;

use axum::extract::WebSocketUpgrade;
use axum::extract::ws::{Message, WebSocket};
use serde::Serialize;
use tokio::sync::mpsc::{UnboundedReceiver, UnboundedSender, unbounded_channel};
use tokio::time::{Instant, Interval, MissedTickBehavior, interval_at, sleep_until};

/// How often the server pings a tab.
const PING_EVERY: Duration = Duration::from_secs(10);
/// How long a tab has to answer a ping before it's taken as gone. Longer than the few seconds a
/// phone's network can stall, changing masts, so a player still there isn't shown as away.
const ANSWER_WITHIN: Duration = Duration::from_secs(5);
/// The most a tab may send in one message, in bytes, but on a socket that takes more: far more
/// than a move, a chat line or a search, the most any page of ours sends.
pub const SMALL_MESSAGES: usize = 64 << 10;

/// The heartbeat's two messages, exactly as each end writes them.
const PING: &str = r#"{"type":"ping"}"#;
const PONG: &str = r#"{"type":"pong"}"#;

/// A socket's upgrade, taking no message from the tab larger than `largest` bytes. One larger
/// closes the socket, before any of it is read: only a page that isn't ours sends one.
pub fn limited(ws: WebSocketUpgrade, largest: usize) -> WebSocketUpgrade {
    ws.max_message_size(largest)
        .max_frame_size(largest)
        .read_buffer_size(4 << 10)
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
    /// How long the tab has to answer a ping.
    answer_within: Duration,
    /// When the tab must have sent something by, an answer to a ping included, or None while
    /// no ping is waiting for one.
    answer_by: Option<Instant>,
}

impl Tab {
    /// The next text message the tab sends, or None once it has gone: closed, or silent for
    /// too long. Meanwhile, sends it everything that arrives in its outbox, and keeps the
    /// heartbeat, whose messages never come out of here.
    pub async fn next_text(&mut self) -> Option<String> {
        loop {
            tokio::select! {
                incoming = self.socket.recv() => {
                    self.answer_by = None;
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
                    if self.socket.send(Message::Text(PING.into())).await.is_err() {
                        return None;
                    }
                    // A ping already waiting keeps its deadline: a later one doesn't extend it.
                    self.answer_by.get_or_insert_with(|| Instant::now() + self.answer_within);
                }
                // The future is made even while no ping waits, but only polled while one does.
                _ = sleep_until(self.answer_by.unwrap_or_else(Instant::now)), if self.answer_by.is_some() => {
                    return None;
                }
            }
        }
    }
}

/// Takes over a tab's socket: a connection to hand out, and the tab to serve.
pub fn open(socket: WebSocket) -> (Connection, Tab) {
    open_timed(socket, PING_EVERY, ANSWER_WITHIN)
}

/// `open`, with the heartbeat's times given: shorter ones, for tests.
fn open_timed(
    socket: WebSocket,
    ping_every: Duration,
    answer_within: Duration,
) -> (Connection, Tab) {
    let (connection, receiver) = connection();
    let mut pings = interval_at(Instant::now() + ping_every, ping_every);
    pings.set_missed_tick_behavior(MissedTickBehavior::Delay);
    let tab = Tab {
        socket,
        outbox: receiver,
        pings,
        answer_within,
        answer_by: None,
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

#[cfg(test)]
mod tests {
    use std::time::Duration;

    use axum::Router;
    use axum::extract::WebSocketUpgrade;
    use axum::routing::get;
    use futures_util::{SinkExt, StreamExt};
    use tokio::sync::oneshot;
    use tokio::time::{Instant, timeout};
    use tokio_tungstenite::tungstenite::Message;

    use super::{PING, PONG, open_timed};

    // The heartbeat at a hundredth of its real speed, so a test takes a moment, on a real socket.
    const PING_EVERY: Duration = Duration::from_millis(100);
    const ANSWER_WITHIN: Duration = Duration::from_millis(50);

    /// A server with one socket, whose tab is served until it's gone; says when, through the
    /// receiver. Returns the browser's end of the socket too.
    async fn one_tab() -> (
        tokio_tungstenite::WebSocketStream<
            tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>,
        >,
        oneshot::Receiver<Instant>,
    ) {
        let (gone, gone_at) = oneshot::channel();
        let gone = std::sync::Arc::new(std::sync::Mutex::new(Some(gone)));
        let app = Router::new().route(
            "/ws",
            get(move |ws: WebSocketUpgrade| {
                let gone = gone.lock().unwrap().take().expect("one socket");
                async move {
                    ws.on_upgrade(move |socket| async move {
                        let (_connection, mut tab) = open_timed(socket, PING_EVERY, ANSWER_WITHIN);
                        while tab.next_text().await.is_some() {}
                        let _ = gone.send(Instant::now());
                    })
                }
            }),
        );
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        let (browser, _) = tokio_tungstenite::connect_async(format!("ws://{addr}/ws"))
            .await
            .unwrap();
        (browser, gone_at)
    }

    #[tokio::test]
    async fn a_tab_that_answers_every_ping_stays() {
        let (mut browser, mut gone_at) = one_tab().await;
        for _ in 0..8 {
            let ping = browser.next().await.unwrap().unwrap();
            assert_eq!(ping, Message::text(PING));
            browser.send(Message::text(PONG)).await.unwrap();
        }
        assert!(
            gone_at.try_recv().is_err(),
            "eight pings answered, and still here"
        );
    }

    #[tokio::test]
    async fn a_tab_that_stops_answering_is_gone_soon_after_the_next_ping() {
        let (mut browser, gone_at) = one_tab().await;
        let ping = browser.next().await.unwrap().unwrap();
        let pinged = Instant::now();
        assert_eq!(ping, Message::text(PING));
        // Hears the ping, as a page whose network has just gone quiet might, and never answers.
        let gone = timeout(10 * PING_EVERY, gone_at)
            .await
            .expect("let go")
            .unwrap();
        let after = gone - pinged;
        assert!(
            after >= ANSWER_WITHIN - Duration::from_millis(10)
                && after < ANSWER_WITHIN + PING_EVERY,
            "gone {after:?} after the ping it didn't answer"
        );
    }
}
