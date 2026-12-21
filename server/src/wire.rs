//! What the server and a browser say over sockets. Every message is a JSON object whose "type"
//! names it. The browser's copies of these types are generated from them: `cargo test` writes
//! them to client/src/lib/live/bindings (see .cargo/config.toml), so they can't drift apart.
//!
//! `PlayerName` is here too, though the API's answers use it as well: it's how a browser is told
//! who anyone is. Besides these messages, every socket carries a heartbeat (see `sockets`).
//!
//! There are three sockets: a game's (`FromBrowser`, `ToBrowser`), a review's (`FromReview`,
//! `ToReview`), and the Play page's (`FromPlay`, `ToPlay`).

use serde::de::Error;
use serde::{Deserialize, Deserializer, Serialize};
use ts_rs::TS;

use crate::games::{GameRecord, GameResult, Move, Side};
use crate::ratings::{Estimate, GameRatings};
use crate::reviews::tree::LONGEST_LINE;

/// A player as others see them: their name, and whether they're a guest, so a page can mark it.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
pub struct PlayerName {
    pub name: String,
    pub guest: bool,
}

/// Who's signed in, as only they are told it (`GET /api/me`).
#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
pub struct Me {
    #[serde(flatten)]
    #[ts(flatten)]
    pub player: PlayerName,
    /// The email address they've yet to confirm (server/src/confirming.rs), if they have one.
    pub unconfirmed: Option<String>,
}

/// A message in a game's chat, as tabs are sent it. Who's sent which is `rooms::chat`'s.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct Said {
    pub by: PlayerName,
    /// The side its player plays in the game, or None for a watcher's.
    pub side: Option<Side>,
    /// How many moves had been played when it was said.
    pub after_moves: usize,
    pub text: String,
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
    /// Wins the game: the opponent has left it, and been away long enough (see `Presence`).
    ClaimWin,
    /// Once the game is over: asks for a rematch, or agrees to the one the opponent asked for.
    Rematch,
    /// Declines the rematch the opponent asked for, or takes back one this side asked for.
    NoRematch,
    /// Says something in the game's chat. Anyone with a name may: see `rooms::chat`.
    Say {
        text: String,
    },
    /// Asks the opponent to let this side take back its move `number`, the last one played: see
    /// `rooms::undo`. Each `number` names the move the tab means, so an answer that crosses
    /// another move answers nothing.
    AskUndo {
        number: usize,
    },
    /// Lets the opponent take back their move `number`, as they asked.
    AllowUndo {
        number: usize,
    },
    /// Doesn't let the opponent take back their move `number`; they may not ask again for it.
    DeclineUndo {
        number: usize,
    },
    /// Once the game is over: goes over it in a review. A public one goes to the review of it
    /// going on, if there is one, or else to this player's own, taking everyone at the game along;
    /// a private one, to this player's own private review of it. See `reviews`.
    Review {
        private: bool,
    },
    /// While both players mark dead stones, after two passes: marks the group of stone `stone`
    /// dead, or alive again. An index into the stones of the game's position, in order. Said
    /// outright rather than toggled, so two players tapping one group at once can't undo each
    /// other. See `rooms::marking`.
    Mark {
        stone: usize,
        dead: bool,
    },
    /// Agrees to the marks as they stood at `version`. Marks changed since aren't agreed to.
    Accept {
        version: u32,
    },
    /// Leaves marking, both passes taken back, and plays on.
    Resume,
}

/// To a tab on a game's page.
#[derive(Serialize, TS)]
#[ts(export)]
// A message is written as JSON as soon as it's made, so its size in memory matters little.
#[allow(clippy::large_enum_variant)]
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
        /// Whether each side has made a first move: until then, a side slow to make one calls
        /// the game off, and no clock runs.
        started: bool,
        result: Option<GameResult>,
        clocks: Clocks,
        presence: Presence,
        rematch: Option<Rematch>,
        /// Whether taking back the last move was asked for, or declined.
        undo: Option<UndoRequest>,
        /// A rated game's ratings: each side's before it, and after once it's over.
        ratings: Option<GameRatings>,
        /// Whether it began from a link rather than a search, or is a rematch of one that did.
        #[serde(rename = "byLink")]
        by_link: bool,
        /// What's been said in the game that this tab sees, in the order it was said.
        chat: Vec<Said>,
        /// The review of it going on now, if there's one, once it's over.
        reviewing: Option<Reviewing>,
        /// The marking of dead stones, while two passes have stopped play for it.
        marking: Option<Marking>,
        /// After how many moves play last resumed from marking, or None if it never has, or one of
        /// them has been taken back since. Both passing with nothing played after them ends the
        /// game.
        #[serde(rename = "resumedAfter")]
        resumed_after: Option<usize>,
        /// Once it's over, the stones its players agreed were dead: see `GameRecord::dead`.
        dead: Vec<usize>,
    },
    /// Move `number` was played, by whichever side was to move; `fingerprint` is the position
    /// after it. Nobody has asked to take it back yet, and an undo asked for the move before it
    /// has lapsed.
    Moved {
        number: usize,
        #[serde(rename = "move")]
        played: Move,
        fingerprint: String,
        /// Whether the game has started, which this move may have done.
        started: bool,
        clocks: Clocks,
    },
    /// The game is over, the clocks stopped where they were, and a rated game's ratings moved.
    /// `chat` is everything said in it, which everyone sees now it's over.
    Ended {
        result: GameResult,
        clocks: Clocks,
        ratings: Option<GameRatings>,
        chat: Vec<Said>,
        /// The stones its players agreed were dead, when two passes and their agreement ended
        /// it: see `GameRecord::dead`.
        dead: Vec<usize>,
    },
    /// Two passes have stopped play to mark dead stones, or the marks or who has accepted them
    /// changed.
    Marking { marking: Marking },
    /// Marking ended without agreement, by a player or its time running out: both passes,
    /// moves `number` - 1 and `number`, were taken back, and play goes on. `fingerprint` is the
    /// position before them, now the game's. If both pass again at once, the game ends.
    Resumed {
        number: usize,
        fingerprint: String,
        clocks: Clocks,
    },
    /// Something was said in the game that this tab sees.
    Said { said: Said },
    /// Taking back the last move was asked for, or declined.
    Undo { request: UndoRequest },
    /// Move `number`, the last, was taken back. `fingerprint` is the position before it, now the
    /// game's, and `undo` says whether taking back the move now last was asked for before, and
    /// declined.
    Undone {
        number: usize,
        fingerprint: String,
        clocks: Clocks,
        undo: Option<UndoRequest>,
    },
    /// A player left or came back, or the one still here may now claim the win.
    Presence { presence: Presence },
    /// A rematch was asked for, declined or taken back, or started.
    Rematch { rematch: Option<Rematch> },
    /// Goes over the game in this review: the one this tab asked for, or one someone at the game
    /// started, which takes everyone along.
    Review { review: String },
    /// What this tab sent was not done.
    Refused { reason: Refusal },
    /// This tab runs other rules than the server: it was loaded before a deploy, and has to reload.
    Reload,
    /// There's no game with this id.
    Missing,
    /// The game can't be shown: the rules this server runs no longer replay it as it was played,
    /// from move `from` on, so it's not shown at all rather than shown wrong.
    Unreadable { from: usize },
}

/// The marking of dead stones, as the message is sent: the stones marked, as indices into the
/// stones of the game's position, the version of the marks, which goes up with every change,
/// the sides that have accepted that version, and how long is left to agree, in milliseconds.
/// A page counts that down from when the message arrives. See `rooms::marking`.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct Marking {
    pub dead: Vec<usize>,
    pub version: u32,
    pub accepted: Vec<Side>,
    pub left_ms: u32,
}

/// Each side's time left as the message is sent, in milliseconds, and whose clock is running: a
/// page counts that one down from when the message arrives. None runs until both sides have made
/// their first move, nor once the game is over.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct Clocks {
    pub black_ms: u32,
    pub white_ms: u32,
    pub running: Option<Side>,
}

/// Whether the players have the game open: how long each has been away, in milliseconds, or
/// None while they have a tab on it, as the message is sent. A page counts the time away on from
/// when the message arrives. While the game is being played, once a player has been away long
/// enough, the other may claim the win: `claimable` is the side that may, as the server says.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct Presence {
    pub black_away_ms: Option<u32>,
    pub white_away_ms: Option<u32>,
    pub claimable: Option<Side>,
}

/// A review of a finished game going on now: people are in it.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
pub struct Reviewing {
    pub review: String,
    /// How many people are in it.
    pub here: usize,
}

/// A rematch, once the game is over: asked for by one side, or started as a new game.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
#[serde(tag = "state", rename_all = "camelCase")]
pub enum Rematch {
    Asked {
        by: Side,
    },
    Started {
        #[ts(type = "number")]
        game: i64,
    },
}

/// What's become of a player's asking to take back their last move: see `rooms::undo`. Asked
/// until the opponent answers or plays on; declined if they don't allow it, or play on instead.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub enum UndoRequest {
    Asked,
    Declined,
}

/// Why what a tab sent wasn't done.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub enum Refusal {
    GameOver,
    /// The tab isn't one of the game's players.
    Watching,
    NotYourMove,
    /// The move number it names isn't the one it should be, the next for a move or the last for
    /// an undo: the tab is behind, and should catch up.
    OutOfDate,
    /// The rules don't allow it there.
    Illegal,
    /// The server couldn't save it.
    NotSaved,
    /// The win can't be claimed: the opponent is here, or hasn't been away long enough.
    NotClaimable,
    /// A rematch is for once the game is over.
    NotOver,
    /// Nobody plays from this tab, so it has no name to talk under. The page offers a name
    /// before it offers to talk, so only a page out of date is told this.
    Nameless,
    /// A message must say something.
    EmptyMessage,
    /// A message says more than `rooms::chat::LONGEST` characters, which the client's
    /// GameChat.svelte holds to as well.
    LongMessage,
    /// There's no move of this side's to take back: it's their move, or nobody has moved.
    NothingToUndo,
    /// The opponent declined to let this move be taken back already.
    UndoDeclined,
    /// The opponent hasn't asked to take back their last move.
    NoUndoAsked,
    /// Both have passed: the board is being marked, so no move can be played or taken back
    /// until a player resumes play.
    Marking,
    /// Marking, accepting and resuming are for once both have passed.
    NotMarking,
    /// There's no stone with that index on the board.
    NoSuchStone,
}

/// A node in a review's tree, as the child taken at each step from the start: 0 for the line it
/// goes on with, 1 for the first variation, and so on. The game's move 3 is [0, 0, 0]. One from a
/// tab has no more steps than a line has nodes: a message with a longer one isn't from a page of
/// ours, and can't be read.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
pub struct NodePath(pub Vec<u16>);

impl<'de> Deserialize<'de> for NodePath {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let steps = Vec::<u16>::deserialize(deserializer)?;
        if steps.len() > LONGEST_LINE {
            return Err(D::Error::custom("a path longer than any line"));
        }
        Ok(NodePath(steps))
    }
}

impl NodePath {
    /// The node `moves` moves along the main line: where the game stood after them.
    pub fn along_main_line(moves: usize) -> Self {
        NodePath(vec![0; moves])
    }
}

/// From a tab on a review's page, over `/ws/review/<key>`. See `reviews::room`.
#[derive(Deserialize, TS)]
#[ts(export)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum FromReview {
    /// Sent each time the socket opens: the rules the tab runs.
    Join { rules: String },
    /// From the leader: their tree changed, a move tried or deleted or a note written, and this is
    /// all of it, as SGF, with where they are in it.
    Change { tree: String, at: NodePath },
    /// From the leader: they went to another node.
    Show { at: NodePath },
    /// Says something in the review's chat, at the node `at`, `moves` moves in.
    Say {
        text: String,
        at: NodePath,
        moves: u16,
    },
    /// Hands the lead to someone here, by name: the host may, or whoever leads.
    HandLead { to: String },
    /// The host takes the lead.
    TakeLead,
    /// The host removes someone here from the review, by name: they can't come back into it.
    Remove { name: String },
    /// The host renames the review.
    Rename { title: String },
    /// The host opens a private review to anyone. A public one never goes private.
    MakePublic,
    /// The host deletes the review, and its chat.
    Delete,
    /// Asks whoever leads, and the host, to be handed the lead, to show something.
    AskToShow,
    /// Starts a review of the tab's player's own from this one as it stands: `tree`, at `at`, the
    /// leader's node, which is `moves` moves in. This review's chat links to it there.
    NewReview {
        tree: String,
        at: NodePath,
        moves: u16,
    },
}

/// To a tab on a review's page.
#[derive(Serialize, TS)]
#[ts(export)]
// A message is written as JSON as soon as it's made, so its size in memory matters little.
#[allow(clippy::large_enum_variant)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum ToReview {
    /// The review as it stands, in answer to `join`. `tree` is None until anything's been done
    /// to it: it's the game's own moves, as played. `at` is where the leader is, or last was.
    Review {
        title: String,
        host: PlayerName,
        public: bool,
        /// The game it goes over, and its record: None for a review of a tree alone, such as a
        /// file's, whose tree says everything.
        #[ts(type = "number | null")]
        game: Option<i64>,
        record: Option<GameRecord>,
        tree: Option<String>,
        at: NodePath,
        here: Here,
        /// Who this tab is, or None for nobody: it can follow, but not talk or lead.
        you: Option<PlayerName>,
        chat: Vec<Remark>,
    },
    /// The leader's tree changed: all of it, and where they are in it.
    Changed {
        tree: String,
        at: NodePath,
    },
    /// The leader went to another node.
    Shown {
        at: NodePath,
    },
    /// The review's tree as it stands, and where the leader is: to a tab whose change came after
    /// the lead had gone to someone else, which takes it in place of its own.
    Tree {
        tree: Option<String>,
        at: NodePath,
    },
    /// Someone came or went, or the lead changed hands.
    Here {
        here: Here,
    },
    Said {
        remark: Remark,
    },
    Renamed {
        title: String,
    },
    MadePublic,
    /// The review this tab's player just started from its board: the tab goes to it.
    Opened {
        review: String,
    },
    /// The host deleted the review: what's on the tab's board stays, unsaved.
    Deleted,
    /// To whoever leads, and the host: someone here asks to be handed the lead, to show something.
    Asked {
        name: String,
    },
    /// The host removed this tab's player from the review.
    Removed,
    /// What this tab sent was not done.
    Refused {
        reason: ReviewRefusal,
    },
    /// This tab runs other rules than the server, and has to reload.
    Reload,
    /// There's no such review, or it's private and not this tab's player's.
    Missing,
}

/// Who's in a review's room: the people with it open, in the order they came, and the name of
/// whoever leads, if anyone does. Someone with it open as nobody isn't listed.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
pub struct Here {
    pub people: Vec<PlayerName>,
    pub leader: Option<String>,
}

/// Something in a review's chat: from its game's chat, carried on, or said in the review. Each is
/// at the node its sender was on, `moves` moves in.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
pub struct Remark {
    pub by: PlayerName,
    pub at: NodePath,
    pub moves: usize,
    pub what: Remarked,
}

/// What a remark is.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Remarked {
    Said {
        text: String,
    },
    /// They started a review of their own from here: its key.
    Opened {
        review: String,
    },
}

/// Why what a tab sent to a review wasn't done.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub enum ReviewRefusal {
    /// Only whoever leads may change the tree or move everyone's board.
    NotLeading,
    /// Only the host may do that.
    NotHost,
    /// Nobody plays from this tab, so it has no name to talk or start a review under.
    Nameless,
    /// The lead can only go to someone here.
    NotHere,
    /// The host can't remove themselves.
    Yourself,
    EmptyMessage,
    /// More than `rooms::chat::LONGEST` characters.
    LongMessage,
    /// A title is 1 to 80 characters.
    BadTitle,
    /// A tree larger than a review may keep: see `reviews::tree`.
    TooBig,
    /// The server couldn't save it.
    NotSaved,
}

/// From the Play page, over `/ws/lobby`.
#[derive(Deserialize, TS)]
#[ts(export)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum FromPlay {
    /// Look for a game on a board this size: pair with someone's search that fits, or wait for
    /// one, replacing any search this tab had.
    /// `rated` asks for a rated game, or a casual one: between two accounts, a search meets only
    /// one that asked the same. A guest's games are never rated, so theirs meets either.
    Search { size: i32, rated: bool },
    /// Take the game someone is waiting for, from the list of who's waiting: their size, rated
    /// or casual as they asked, replacing any search this tab had.
    Take {
        #[ts(type = "number")]
        id: u64,
    },
    /// Stop this tab's search.
    Cancel,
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
    /// This tab's search, if it has one, and everyone else's, for the page to list: sent when the
    /// tab arrives, and whenever any search starts or stops.
    Lobby {
        yours: Option<Searching>,
        waiting: Vec<Waiter>,
    },
    /// What the page asked for couldn't be done.
    Refused { reason: LobbyRefusal },
}

/// This tab's search.
#[derive(Serialize, TS)]
#[ts(export)]
pub struct Searching {
    pub size: i32,
    pub rated: bool,
    /// Seconds waited so far.
    pub waited: f64,
}

/// Someone else's search, as a Play page lists it. A player's own searches, in their other tabs,
/// aren't listed to them: they can't take their own game.
#[derive(Serialize, TS)]
#[ts(export)]
pub struct Waiter {
    /// Which search it is, to take it.
    #[ts(type = "number")]
    pub id: u64,
    pub player: PlayerName,
    pub size: i32,
    pub rated: bool,
    /// An account's rating at the search's size, if it's one of the ladder's.
    pub rating: Option<Estimate>,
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
    /// A guest asked for a rated game: only an account may.
    RatedNeedsAccount,
    /// A rated game was asked for at a size off the ladder: games at a custom size are casual.
    RatedNeedsLadderSize,
    /// The page had already left the lobby, and whatever it asked went with it.
    Gone,
    /// The search the page asked to take had ended, or someone else had taken it.
    NoLongerWaiting,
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

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::{FromReview, NodePath};
    use crate::reviews::tree::LONGEST_LINE;

    #[test]
    fn a_path_or_a_count_of_moves_no_tree_has_is_not_read() {
        let say = |at: Vec<u64>, moves: u64| {
            let message = json!({ "type": "say", "text": "Here", "at": at, "moves": moves });
            serde_json::from_value::<FromReview>(message)
        };
        assert!(matches!(
            say(vec![0, 2], 2),
            Ok(FromReview::Say { at: NodePath(steps), moves: 2, .. }) if steps == [0, 2]
        ));
        assert!(say(vec![0; LONGEST_LINE], 2).is_ok());
        assert!(say(vec![0; LONGEST_LINE + 1], 2).is_err(), "too long");
        assert!(say(vec![3_000_000_000], 2).is_err(), "no node has so many");
        assert!(say(vec![0, 2], 3_000_000_000).is_err(), "nor any line");
    }
}
