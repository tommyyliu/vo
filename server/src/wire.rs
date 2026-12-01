//! What the server and a browser say over sockets. Every message is a JSON object whose "type"
//! names it. The browser's copies of these types are generated from them: `cargo test` writes
//! them to client/src/lib/live/bindings (see .cargo/config.toml), so they can't drift apart.
//!
//! `PlayerName` is here too, though the API's answers use it as well: it's how a browser is told
//! who anyone is. Besides these messages, every socket carries a heartbeat (see `sockets`).

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::games::{GameResult, Move, Side};

/// A player as others see them: their name, and whether they're a guest, so a page can mark it.
#[derive(Clone, Serialize, TS)]
#[ts(export)]
pub struct PlayerName {
    pub name: String,
    pub guest: bool,
}

/// From a tab on a game's page, over `/ws/game/<id>`.
#[derive(Deserialize, TS)]
#[ts(export)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum FromBrowser {
    /// Sent each time the socket opens: the rules the tab runs, and how many of the game's moves
    /// it already has, so the server sends only the rest.
    Join {
        rules: String,
        seen: usize,
    },
    /// Plays a move as move number `number`, counting from 1. The number keeps a move sent twice,
    /// or sent from a tab that's behind, from being played as a later one.
    Move {
        number: usize,
        #[serde(rename = "move")]
        chosen: Move,
    },
    Resign,
}

/// To a tab on a game's page.
#[derive(Serialize, TS)]
#[ts(export)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum ToBrowser {
    /// The game as it stands, in answer to `join`. `first` moves come before those in `moves`:
    /// the tab's `seen`, or 0 when it must start over. `fingerprint` is the position after every
    /// move, for the tab to check its board against. `you` is the side this tab plays, if any.
    Game {
        black: PlayerName,
        white: PlayerName,
        size: i32,
        radius: f64,
        komi: f64,
        you: Option<Side>,
        first: usize,
        moves: Vec<Move>,
        fingerprint: String,
        result: Option<GameResult>,
    },
    /// Move `number` was played, by whichever side was to move; `fingerprint` is the position
    /// after it.
    Moved {
        number: usize,
        #[serde(rename = "move")]
        played: Move,
        fingerprint: String,
    },
    /// The game is over.
    Ended { result: GameResult },
    /// The move or resignation this tab sent was not played.
    Refused { reason: Refusal },
    /// This tab runs other rules than the server: it was loaded before a deploy, and has to reload.
    Reload,
    /// There's no game with this id.
    Missing,
    /// The game can't be shown: the rules this server runs no longer replay it as it was played,
    /// from move `from` on, so it's not shown at all rather than shown wrong.
    Unreadable { from: usize },
}

/// Why a move or resignation wasn't played.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub enum Refusal {
    GameOver,
    /// The tab isn't one of the game's players.
    Watching,
    NotYourMove,
    /// The move's number isn't the next one: the tab is behind, and should catch up.
    OutOfDate,
    /// The rules don't allow it there.
    Illegal,
    /// The server couldn't save it.
    NotSaved,
}

/// From the Play page, over `/ws/lobby`.
#[derive(Deserialize, TS)]
#[ts(export)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum FromPlay {
    /// Look for a game on a board this size: take someone's search, or list this tab's,
    /// replacing any it had.
    Search { size: i32 },
    /// Stop this tab's search.
    Cancel,
    /// Take this search from Open games.
    Take {
        #[ts(type = "number")]
        search: u64,
    },
}

/// To the Play page, over `/ws/lobby`.
#[derive(Serialize, TS)]
#[ts(export)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum ToPlay {
    /// The first message on each connection: who the socket speaks for, and the games this tab
    /// was paired into while it was away, in case their news was lost with the connection.
    /// `started` are still being played, and `called_off` were aborted before it got back.
    Hello {
        player: Option<PlayerName>,
        #[ts(type = "Array<number>")]
        started: Vec<i64>,
        #[serde(rename = "calledOff")]
        #[ts(type = "Array<number>")]
        called_off: Vec<i64>,
    },
    /// Sent whenever the lobby changes: this tab's search, if it has one, everyone else's, the
    /// longest waiting first, and how many people have the Play page open.
    Lobby {
        yours: Option<Searching>,
        open: Vec<OpenGame>,
        here: usize,
    },
    /// What the page asked for couldn't be done.
    Refused { reason: LobbyRefusal },
}

/// This tab's search.
#[derive(Serialize, TS)]
#[ts(export)]
pub struct Searching {
    pub size: i32,
    /// Seconds waited so far.
    pub waited: f64,
}

/// Someone else's search, waiting for anyone to take it.
#[derive(Serialize, TS)]
#[ts(export)]
pub struct OpenGame {
    #[ts(type = "number")]
    pub search: u64,
    pub player: PlayerName,
    pub size: i32,
    /// Seconds waited so far.
    pub waited: f64,
}

/// Why the lobby didn't do what the Play page asked.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub enum LobbyRefusal {
    /// Nobody is signed in on this socket.
    NotSignedIn,
    /// Not a board size games can have.
    BadSize,
    /// The search was taken, or its page left, before this got there.
    Gone,
    /// The server couldn't save the game.
    NotSaved,
}

/// To a page that's waiting for a game, Play or a link's own page: it has begun.
#[derive(Serialize, TS)]
#[ts(export)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Notice {
    GameStarted {
        #[ts(type = "number")]
        game: i64,
    },
}
