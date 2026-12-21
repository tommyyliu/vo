//! Live games. Every game someone has open has a room in memory: the game, its position after
//! every move, and every tab connected to it, playing or watching. A room handles one message at
//! a time, so moves are refereed in order: checked with the rules, saved to the database, and
//! only then sent to every tab in the room.
//!
//! A new game's room is made as the game starts, so it can call the game off if a first move
//! doesn't come. Any other game's room is made from the database the first time a tab opens it,
//! by replaying its moves, each checked against the fingerprint saved with it. A game that the
//! rules this server runs no longer replay as it was played can't be shown, and says so. A room
//! goes once its game is over and nothing holds it: no tab has it open, and its time is no longer
//! kept. The database holds everything a room knows but a rematch's asking (below), so a tab that
//! opens the game again gets a room made afresh, as it would after a restart.
//!
//! The room keeps the game's time. Each side has 20 seconds for its first move, or the game is
//! called off; after both first moves, the side to move's clock runs. The server's time is the
//! time: a move counts when it gets here, and a clock that runs out here has run out. Every tab is
//! told both clocks, and whose is running, with every move, and counts that one down itself.
//!
//! The room knows which players have the game open (`attendance`). A player whose last tab leaves
//! is away, and every tab is told how long; their clock keeps running. Once both first moves are
//! made, a player left alone for `CLAIM_AFTER` may claim the win, and the room says when they
//! may: it keeps that time as it keeps the clocks.
//!
//! A game ends one of six ways, each saved before anyone hears of it: two passes, once the dead
//! stones are marked (`marking`), a resignation, a game called off, a clock run out and a win
//! claimed from an absent player are saved by `finish`; and a game interrupted by a restart is
//! ended in the database before any room opens (`games::interrupt_unfinished`).
//!
//! Once it's over, either player may ask for a rematch, and the other may agree: the same board,
//! colours swapped. The asking lives in the room alone, since it only matters while both are here,
//! and goes with the room: if both come back to the game later, they may play it again.
//!
//! While it goes on, a player may ask to take back their last move, and the other may allow it
//! (`undo`). Anyone with a name may talk in the game, players and watchers each among themselves
//! while it goes on, and all together once it's over (`chat`).
//!
//! Once it's over, anyone with a name may go over it in a review (`crate::reviews`): the one of it
//! going on, if there is one, or else their own, which takes everyone at the game along with them.

mod attendance;
pub mod chat;
mod marking;
#[cfg(test)]
mod testing;
mod undo;

use std::collections::{BTreeMap, HashMap};
use std::sync::{Arc, Mutex as SyncMutex};
use std::time::Duration;

use axum::extract::ws::{Message, WebSocket};
use axum::extract::{Path, State, WebSocketUpgrade};
use axum::http::HeaderMap;
use axum::response::{IntoResponse, Response};
use rules::{Color, MoveError, MoveResult, Phase, Position, Undo};
use sqlx::PgPool;
use tokio::sync::{Mutex, Notify};
use tokio::time::Instant;

use crate::App;
use crate::auth;
use crate::errors::internal;
use crate::games::{self, EndedBy, Game, GameResult, Move, SavedMove, Side, TimeLeft};
use crate::ratings::GameRatings;
use crate::reviews::{self, NewReview, NotMade};
use crate::sockets::{self, Connection};
use crate::watch::{Ended, ShownPosition, WatchedGame};
use crate::wire::{
    Clocks, FromBrowser, NodePath, Presence, Refusal, Rematch, Reviewing, Said, ToBrowser,
    UndoRequest,
};
use attendance::Attendance;

/// How long each side has to make its first move before the game is called off.
const FIRST_MOVE: Duration = Duration::from_secs(20);

/// How long a player must be away from a game being played before the other may claim the win.
const CLAIM_AFTER: Duration = Duration::from_secs(30);

/// How soon to try again to end a game whose time ran out, when its result couldn't be saved.
const RETRY_SAVE: Duration = Duration::from_secs(1);

/// How long a review that takes everyone at a game along is kept open for them to arrive, so it
/// counts as going on, and a second Review pressed meanwhile goes to it.
const ARRIVING: Duration = Duration::from_secs(10);

/// Every game with a room, by id.
#[derive(Clone, Default)]
pub struct Rooms(Arc<SyncMutex<HashMap<i64, Held>>>);

/// A room, and what holds it: the tabs that have it open, and the task keeping its game's time.
/// They're counted under the lock that hands rooms out, so a room is never taken away from under
/// a tab that has just been handed it.
struct Held {
    room: Arc<Mutex<Room>>,
    holders: usize,
    /// Whether the game is over, as any holder letting go has found it: one that found it going on
    /// may have looked just before it ended.
    over: bool,
}

impl Rooms {
    /// Opens the room for a game, made from the database if nobody holds it, and holds it, until
    /// `let_go`. None when there's no such game.
    async fn open(&self, db: &PgPool, id: i64) -> sqlx::Result<Option<Arc<Mutex<Room>>>> {
        if let Some(room) = self.hold(id) {
            return Ok(Some(room));
        }
        let Some(game) = games::load(db, id).await? else {
            return Ok(None);
        };
        let said = chat::load(db, &game).await?;
        Ok(Some(self.hold_new(id, Room::new(game, said))))
    }

    /// Holds the room for a game, if it has one.
    fn hold(&self, id: i64) -> Option<Arc<Mutex<Room>>> {
        let mut rooms = self.0.lock().expect("no panic while holding it");
        let held = rooms.get_mut(&id)?;
        held.holders += 1;
        Some(held.room.clone())
    }

    /// Holds `room` as a game's room, or the room it has already: another tab may have made one
    /// while this one was loading, and theirs wins.
    fn hold_new(&self, id: i64, room: Room) -> Arc<Mutex<Room>> {
        let mut rooms = self.0.lock().expect("no panic while holding it");
        let held = rooms.entry(id).or_insert_with(|| Held {
            room: Arc::new(Mutex::new(room)),
            holders: 0,
            over: false,
        });
        held.holders += 1;
        held.room.clone()
    }

    /// Lets go of a game's room, whose game was `over`, or not, when the holder last looked. Once
    /// the game is over and nothing holds its room, the room goes.
    fn let_go(&self, id: i64, over: bool) {
        let mut rooms = self.0.lock().expect("no panic while holding it");
        let Some(held) = rooms.get_mut(&id) else {
            return;
        };
        held.holders -= 1;
        held.over |= over;
        if held.holders == 0 && held.over {
            rooms.remove(&id);
        }
    }

    /// What Watch shows of a game that's over: its board as it ended. From its room when it has
    /// one; otherwise its moves are replayed, but no room is made, as nobody is at the game. None
    /// when there's no such game.
    pub async fn ended(&self, db: &PgPool, id: i64) -> sqlx::Result<Option<Ended>> {
        let room = self
            .0
            .lock()
            .expect("no panic while holding it")
            .get(&id)
            .map(|held| held.room.clone());
        if let Some(room) = room {
            let room = room.lock().await;
            return Ok(Some(ended(&room.game, &room.position)));
        }
        let Some(game) = games::load(db, id).await? else {
            return Ok(None);
        };
        Ok(Some(ended(&game, &replay(&game).position)))
    }

    /// Every game being played, as it stands. Every such game has a room from its start, so the
    /// rooms are the whole list.
    pub async fn live(&self) -> Vec<WatchedGame> {
        // The handles are copied out and the map let go of at once: a room's own lock is waited
        // on, and the map's mustn't be held across that.
        let rooms: Vec<_> = self
            .0
            .lock()
            .expect("no panic while holding it")
            .values()
            .map(|held| held.room.clone())
            .collect();
        let mut live = Vec::new();
        for room in rooms {
            if let Some(game) = room.lock().await.watched() {
                live.push(game);
            }
        }
        live
    }
}

/// Opens the room of a game that has just started, and keeps its time until it ends: it's called
/// off if a side doesn't make its first move in time (Black within `FIRST_MOVE` of the start,
/// White within `FIRST_MOVE` of Black's first move), which frees a player whose opponent never
/// arrives, and it's lost by whoever's clock runs out. A player left alone is told as soon as
/// they may claim the win. The room is held until the game ends.
pub async fn keep_time(app: &App, game: i64) {
    let room = match app.rooms.open(&app.db, game).await {
        Ok(Some(room)) => room,
        Ok(None) => return,
        Err(error) => {
            tracing::error!(game, %error, "couldn't open a new game's room");
            return;
        }
    };
    let db = app.db.clone();
    let rooms = app.rooms.clone();
    tokio::spawn(async move {
        loop {
            // Looked at and acted on under one lock, so a move can't slip in between.
            let (wait, deadline_moved) = {
                let mut room = room.lock().await;
                let now = Instant::now();
                let wait = match room.next_wait(now) {
                    Wait::Over => break,
                    Wait::OutOfTime if room.out_of_time(&db, now).await => break,
                    // Not saved: tried again shortly, so the game doesn't stay open at zero.
                    Wait::OutOfTime => RETRY_SAVE,
                    // Looked at again at once: the turn's clock runs from here.
                    Wait::MarkingOver if room.resume_play(&db).await.is_ok() => Duration::ZERO,
                    Wait::MarkingOver => RETRY_SAVE,
                    Wait::For(wait) => wait,
                };
                (wait, room.deadline_moved.clone())
            };
            // A move gives the other side the turn, whose deadline may come sooner, and a player
            // leaving or coming back starts or ends the wait to claim the win.
            tokio::select! {
                () = tokio::time::sleep(wait) => {}
                () = deadline_moved.notified() => {}
            }
        }
        rooms.let_go(game, true);
    });
}

/// Opens a game's socket, for a player or a watcher: anyone may follow a game, and only its
/// players may move in it.
pub async fn socket(
    ws: WebSocketUpgrade,
    State(app): State<App>,
    Path(game): Path<i64>,
    headers: HeaderMap,
) -> Response {
    let player = match auth::signed_in(&app.db, &headers).await {
        Ok(player) => player.map(|player| player.id),
        Err(error) => return internal(error).into_response(),
    };
    sockets::limited(ws, sockets::SMALL_MESSAGES)
        .on_upgrade(move |socket| serve(app, game, player, socket))
}

async fn serve(app: App, game: i64, player: Option<i64>, mut socket: WebSocket) {
    let room = match app.rooms.open(&app.db, game).await {
        Ok(Some(room)) => room,
        Ok(None) => {
            let missing = sockets::to_json(&ToBrowser::Missing);
            let _ = socket.send(Message::Text(missing.into())).await;
            return;
        }
        Err(error) => {
            // Closing the socket makes the tab try again shortly.
            tracing::error!(game, %error, "couldn't open a game");
            return;
        }
    };
    let (me, mut tab) = sockets::open(socket);
    while let Some(text) = tab.next_text().await {
        // Anything else isn't from a page of ours, and is ignored.
        if let Ok(message) = serde_json::from_str::<FromBrowser>(&text) {
            room.lock().await.handle(&app, &me, player, message).await;
        }
    }
    let over = {
        let mut room = room.lock().await;
        room.leave(me.id, player, Instant::now());
        !room.going_on()
    };
    app.rooms.let_go(game, over);
}

/// What keeping a game's time comes to at a moment: see `Room::next_wait`.
#[derive(Debug, PartialEq, Eq)]
enum Wait {
    /// The game is over, so there's no more time to keep.
    Over,
    /// The side to move is out of time: the game is to be ended.
    OutOfTime,
    /// Marking has run out without agreement: play is to resume.
    MarkingOver,
    /// Nothing falls due for this long.
    For(Duration),
}

/// What a player asking for a rematch does.
#[derive(Debug, PartialEq, Eq)]
enum Asking {
    /// Asks the other player.
    Ask,
    /// Agrees to what the other player asked for, so the rematch starts.
    Agree,
    /// Nothing: they've asked already, or it has started.
    Nothing,
}

pub struct Room {
    game: Game,
    /// The position after every move so far.
    position: Position,
    /// What it takes to take back each move so far, in step with `game.moves`: see `undo`.
    undos: Vec<Undo>,
    /// The move from which the rules no longer replay the game as it was played, if they don't.
    /// Such a game can't be shown, or played on.
    unreadable_from: Option<usize>,
    /// Every tab that has joined, playing or watching, and who's away.
    attendance: Attendance,
    /// The side tabs were last told may claim the win, so they're told again when that changes.
    claim_told: Option<Side>,
    /// The rematch, once one is asked for.
    rematch: Option<Rematch>,
    /// Each move a player has asked to take back, by its number, and what became of that: see
    /// `undo`.
    undo_requests: BTreeMap<usize, UndoRequest>,
    /// Everything said in the game, in the order it was said.
    chat: Vec<Said>,
    /// When the side to move got the turn.
    turn_started: Instant,
    /// Each side's time left when the turn started, or when the game ended.
    left: TimeLeft,
    /// The marking of dead stones, while two passes have stopped play for it: see `marking`.
    marking: Option<marking::Marking>,
    /// After how many moves play last resumed from marking, or None if it never has, or one of
    /// them has been taken back since.
    resumed_after: Option<usize>,
    /// Told when a deadline may have changed: a move, a player leaving or coming back, or the
    /// game's end.
    deadline_moved: Arc<Notify>,
}

impl Room {
    /// A room for a game, its position worked out by replaying its moves, each checked against
    /// the fingerprint saved with it. Each side's time left is as the game's end left it, or
    /// while it goes on, as their last move did. `chat` is everything said in it so far.
    fn new(game: Game, chat: Vec<Said>) -> Self {
        let Replayed {
            position,
            undos,
            unreadable_from,
        } = replay(&game);
        if let Some(from) = unreadable_from {
            tracing::warn!(game = game.id, from, "a game no longer replays");
        }
        Self {
            left: game.stopped.unwrap_or_else(|| time_left(&game)),
            game,
            position,
            undos,
            unreadable_from,
            attendance: Attendance::new(Instant::now()),
            claim_told: None,
            rematch: None,
            undo_requests: BTreeMap::new(),
            marking: None,
            resumed_after: None,
            chat,
            turn_started: Instant::now(),
            deadline_moved: Arc::new(Notify::new()),
        }
    }

    /// Handles one message from the tab `me`, whose player is `player` (None when nobody is
    /// signed in there).
    async fn handle(
        &mut self,
        app: &App,
        me: &Connection,
        player: Option<i64>,
        message: FromBrowser,
    ) {
        let db = &app.db;
        let done = match message {
            FromBrowser::Join { rules, seen } => {
                // Once it's over, a review of it with people in it is news: one only kept open for
                // the people on their way to it isn't, yet.
                let reviewing = if self.going_on() {
                    None
                } else {
                    let going = app.reviews.reviewing(self.game.id).await;
                    going.filter(|going| going.here > 0)
                };
                self.join(me, player, &rules, seen, reviewing);
                Ok(())
            }
            FromBrowser::Move { number, chosen } => self.play(db, player, number, chosen).await,
            FromBrowser::Resign => self.resign(db, player).await,
            FromBrowser::ClaimWin => self.claim_win(db, player).await,
            FromBrowser::Rematch => self.ask_rematch(app, player).await,
            FromBrowser::NoRematch => self.no_rematch(player),
            FromBrowser::Say { text } => self.say(db, player, &text).await,
            FromBrowser::AskUndo { number } => self.ask_undo(db, player, number).await,
            FromBrowser::AllowUndo { number } => self.allow_undo(db, player, number).await,
            FromBrowser::DeclineUndo { number } => self.decline_undo(player, number),
            FromBrowser::Review { private } => self.review(app, me, player, private).await,
            FromBrowser::Mark { stone, dead } => self.mark(player, stone, dead),
            FromBrowser::Accept { version } => self.accept(db, player, version).await,
            FromBrowser::Resume => self.resume(db, player).await,
        };
        if let Err(reason) = done {
            me.send(&ToBrowser::Refused { reason });
        }
    }

    /// Adds the tab to the room and sends it the game, or tells it to reload when it runs other
    /// rules, or that the game can't be shown. `seen` is how many moves it has; it's sent only
    /// the rest. `reviewing` is the review of it going on, if there is one.
    fn join(
        &mut self,
        me: &Connection,
        player: Option<i64>,
        rules: &str,
        seen: usize,
        reviewing: Option<Reviewing>,
    ) {
        if rules != rules::VERSION {
            me.send(&ToBrowser::Reload);
            return;
        }
        if let Some(from) = self.unreadable_from {
            me.send(&ToBrowser::Unreadable { from });
            return;
        }
        let now = Instant::now();
        // A player coming back is here again before they're sent the game.
        let side = self.game.side_of(player);
        let back = self.attendance.join(me, side);
        // A tab claiming more moves than there are is confused; it starts over.
        let first = if seen <= self.game.moves.len() {
            seen
        } else {
            0
        };
        me.send(&ToBrowser::Game {
            black: self.game.black.shown(),
            white: self.game.white.shown(),
            size: self.game.size,
            radius: games::radius(self.game.size),
            komi: self.game.komi,
            you: side,
            first,
            moves: self.game.moves[first..]
                .iter()
                .map(|saved| saved.chosen)
                .collect(),
            fingerprint: fingerprint(&self.position),
            started: self.game.started,
            result: self.game.result.clone(),
            clocks: self.clocks(),
            presence: self.presence(now),
            rematch: self.rematch,
            undo: self.undo_request(),
            ratings: self.game.ratings,
            by_link: self.game.by_link,
            chat: self.chat_seen_by(side),
            reviewing,
            marking: self.marking_shown(now),
            resumed_after: self.resumed_after,
            dead: self.game.dead.clone(),
        });
        // The others are told; this tab has it in the game it was just sent.
        if back {
            self.tell_presence(now, Some(me.id));
            self.deadline_moved.notify_one();
        }
    }

    /// Plays `player`'s move as move `number`, if it's theirs to play and the rules allow it. Two
    /// passes in a row stop play: see `marking`.
    async fn play(
        &mut self,
        db: &PgPool,
        player: Option<i64>,
        number: usize,
        chosen: Move,
    ) -> Result<(), Refusal> {
        // One reading of the time for the whole move, so the work of refereeing it isn't charged.
        let now = Instant::now();
        self.unless_out_of_time(db, now).await?;
        let played = self.check_move(player, number, chosen)?;
        let saved = self.saved_move(chosen, &played, now);
        // Saved before anyone hears of it, so nothing a player has seen can be lost.
        if let Err(error) = games::record_move(db, &self.game, number, &saved).await {
            tracing::error!(game = self.game.id, number, %error, "couldn't save a move");
            return Err(Refusal::NotSaved);
        }
        self.moved(number, played, saved);
        if self.position.phase() == Phase::Finished {
            self.both_passed(db).await;
        }
        Ok(())
    }

    /// Move `chosen`, which `played` is the rules' word on, as it's saved once made at `now`.
    fn saved_move(&self, chosen: Move, played: &MoveResult, now: Instant) -> SavedMove {
        SavedMove {
            chosen,
            fingerprint: fingerprint(&played.position),
            left: self.left_after_moving(self.to_move(), now),
        }
    }

    /// Plays move `number`, saved already as `saved`, and tells every tab.
    fn moved(&mut self, number: usize, played: MoveResult, saved: SavedMove) {
        let mover = self.to_move();
        let chosen = saved.chosen;
        let after = saved.fingerprint.clone();
        // While the move before is still the last: playing on declines taking it back.
        self.decline_unanswered_undo();
        self.left.set(mover, saved.left);
        // The other side's turn starts as they're told of this move, not when it came.
        self.turn_started = Instant::now();
        self.position = played.position;
        self.undos.push(played.undo);
        self.game.moves.push(saved);
        if number == games::STARTING_MOVE {
            self.game.started = true;
        }
        self.deadline_moved.notify_one();
        self.broadcast(&ToBrowser::Moved {
            number,
            played: chosen,
            fingerprint: after,
            started: self.game.started,
            clocks: self.clocks(),
        });
    }

    /// Whether `player` may play `chosen` as move `number` now, and what it does if so.
    fn check_move(
        &self,
        player: Option<i64>,
        number: usize,
        chosen: Move,
    ) -> Result<MoveResult, Refusal> {
        let side = self.may_act(player)?;
        self.unless_marking()?;
        // The number first: a tab sending anything but the next move is behind, whoever's move
        // it is now, and the answer that makes it catch up is the useful one.
        if number != self.game.moves.len() + 1 {
            return Err(Refusal::OutOfDate);
        }
        if side != self.to_move() {
            return Err(Refusal::NotYourMove);
        }
        apply(&self.position, chosen).map_err(|_| Refusal::Illegal)
    }

    /// Says `text` in the game as `player`, who may be playing or watching: saved, then sent to
    /// every tab that sees it.
    async fn say(&mut self, db: &PgPool, player: Option<i64>, text: &str) -> Result<(), Refusal> {
        let player = player.ok_or(Refusal::Nameless)?;
        let text = chat::checked(text)?;
        let after_moves = self.game.moves.len();
        let said = match chat::save(db, &self.game, player, after_moves, text).await {
            Ok(said) => said,
            Err(error) => {
                tracing::error!(game = self.game.id, %error, "couldn't save a message");
                return Err(Refusal::NotSaved);
            }
        };
        let over = !self.going_on();
        let json = sockets::to_json(&ToBrowser::Said { said: said.clone() });
        self.attendance
            .send_where(&json, |viewer| chat::sees(viewer, &said, over));
        self.chat.push(said);
        Ok(())
    }

    /// What's been said that a tab playing `viewer`, or watching, sees.
    fn chat_seen_by(&self, viewer: Option<Side>) -> Vec<Said> {
        let over = !self.going_on();
        self.chat
            .iter()
            .filter(|said| chat::sees(viewer, said, over))
            .cloned()
            .collect()
    }

    /// Ends the game with `player`'s resignation.
    async fn resign(&mut self, db: &PgPool, player: Option<i64>) -> Result<(), Refusal> {
        let now = Instant::now();
        self.unless_out_of_time(db, now).await?;
        let side = self.may_act(player)?;
        let resigned = GameResult {
            ended_by: EndedBy::Resignation,
            winner: Some(side.other()),
            margin: None,
        };
        self.finish(db, resigned, now, &[]).await
    }

    /// Ends the game with `player`'s claim of the win, their opponent having left it.
    async fn claim_win(&mut self, db: &PgPool, player: Option<i64>) -> Result<(), Refusal> {
        let now = Instant::now();
        self.unless_out_of_time(db, now).await?;
        let side = self.may_act(player)?;
        if self.claimable(now) != Some(side) {
            return Err(Refusal::NotClaimable);
        }
        let claimed = GameResult {
            ended_by: EndedBy::Abandonment,
            winner: Some(side),
            margin: None,
        };
        self.finish(db, claimed, now, &[]).await
    }

    /// Asks for a rematch for `player`, or agrees to the one their opponent asked for, which
    /// starts it.
    async fn ask_rematch(&mut self, app: &App, player: Option<i64>) -> Result<(), Refusal> {
        let side = self.may_rematch(player)?;
        match self.asking(side) {
            Asking::Nothing => return Ok(()),
            Asking::Ask => self.rematch = Some(Rematch::Asked { by: side }),
            Asking::Agree => {
                let game = self.start_rematch(app).await?;
                self.rematch = Some(Rematch::Started { game });
            }
        }
        self.broadcast(&ToBrowser::Rematch {
            rematch: self.rematch,
        });
        Ok(())
    }

    /// What `side` asking for a rematch does now.
    fn asking(&self, side: Side) -> Asking {
        match self.rematch {
            None => Asking::Ask,
            Some(Rematch::Asked { by }) if by != side => Asking::Agree,
            Some(_) => Asking::Nothing,
        }
    }

    /// Starts the rematch: the same players on the same board and clock, colours swapped.
    async fn start_rematch(&self, app: &App) -> Result<i64, Refusal> {
        let (black, white) = (self.game.white.id, self.game.black.id);
        // A rematch is rated as its game was, and between the same people, found as it was.
        let game = games::create(
            &app.db,
            black,
            white,
            self.game.size,
            self.game.clock,
            self.game.rated,
            self.game.by_link,
        )
        .await
        .map_err(|error| {
            tracing::error!(game = self.game.id, %error, "couldn't start a rematch");
            Refusal::NotSaved
        })?;
        keep_time(app, game).await;
        Ok(game)
    }

    /// Goes over the game, once it's over, in a review for `player`, whose tab is `me`. A private
    /// one is their own, made the first time. A public one is the review of the game going on, if
    /// there is one; or else their own, which takes every tab at the game along.
    async fn review(
        &mut self,
        app: &App,
        me: &Connection,
        player: Option<i64>,
        private: bool,
    ) -> Result<(), Refusal> {
        let player = player.ok_or(Refusal::Nameless)?;
        if self.going_on() {
            return Err(Refusal::NotOver);
        }
        if !private && let Some(going) = app.reviews.reviewing(self.game.id).await {
            me.send(&ToBrowser::Review {
                review: going.review,
            });
            return Ok(());
        }
        let review = self
            .own_review(&app.db, player, !private)
            .await
            .map_err(|error| {
                tracing::error!(game = self.game.id, %error, "couldn't start a review");
                Refusal::NotSaved
            })?;
        if private {
            me.send(&ToBrowser::Review { review });
            return Ok(());
        }
        app.reviews.keep_open(&app.db, &review, ARRIVING).await;
        self.broadcast(&ToBrowser::Review { review });
        Ok(())
    }

    /// The key of `player`'s latest review of the game that's `public`, or not: a new one, on the
    /// game's last move, if they have none.
    async fn own_review(&self, db: &PgPool, player: i64, public: bool) -> Result<String, NotMade> {
        if let Some(review) = reviews::latest_of(db, self.game.id, player, public).await? {
            return Ok(review);
        }
        let new = NewReview {
            game: Some(self.game.id),
            host: player,
            title: &reviews::first_title(&self.game),
            public,
            tree: None,
            at: &NodePath::along_main_line(self.game.moves.len()),
        };
        reviews::create(db, new).await
    }

    /// Declines the rematch `player`'s opponent asked for, or takes back their own asking.
    fn no_rematch(&mut self, player: Option<i64>) -> Result<(), Refusal> {
        self.may_rematch(player)?;
        if matches!(self.rematch, Some(Rematch::Asked { .. })) {
            self.rematch = None;
            self.broadcast(&ToBrowser::Rematch { rematch: None });
        }
        Ok(())
    }

    /// The side `player` plays, if they may ask for a rematch: they play in this game, and it's
    /// over.
    fn may_rematch(&self, player: Option<i64>) -> Result<Side, Refusal> {
        let side = self.game.side_of(player).ok_or(Refusal::Watching)?;
        if self.going_on() {
            return Err(Refusal::NotOver);
        }
        Ok(side)
    }

    /// Ends the game if the side to move has run out of time by `now`, as `out_of_time` does,
    /// and then refuses whatever was asked, since the game is over.
    async fn unless_out_of_time(&mut self, db: &PgPool, now: Instant) -> Result<(), Refusal> {
        if self.deadline_in(now) != Some(Duration::ZERO) {
            return Ok(());
        }
        self.out_of_time(db, now).await;
        Err(Refusal::GameOver)
    }

    /// Ends the game, the side to move having run out of time by `now`. False if that couldn't
    /// be saved, which `finish` logs.
    async fn out_of_time(&mut self, db: &PgPool, now: Instant) -> bool {
        self.finish(db, self.out_of_time_result(), now, &[])
            .await
            .is_ok()
    }

    /// How a game ends when the side to move runs out of time: before both sides' first moves,
    /// it's called off; after, that side loses on time.
    fn out_of_time_result(&self) -> GameResult {
        match self.running() {
            None => GameResult {
                ended_by: EndedBy::Aborted,
                winner: None,
                margin: None,
            },
            Some(side) => GameResult {
                ended_by: EndedBy::Time,
                winner: Some(side.other()),
                margin: None,
            },
        }
    }

    /// Ends the game at `now` with a result no move brought, the clocks stopped where they are,
    /// and `dead` the stones its players agreed were dead: saved first, then told.
    async fn finish(
        &mut self,
        db: &PgPool,
        result: GameResult,
        now: Instant,
        dead: &[usize],
    ) -> Result<(), Refusal> {
        let stopped = self.time_left_at(now);
        let ratings = match games::record_result(db, &self.game, &result, stopped, dead).await {
            Ok(ratings) => ratings,
            Err(error) => {
                tracing::error!(game = self.game.id, %error, "couldn't save how a game ended");
                return Err(Refusal::NotSaved);
            }
        };
        self.ended(result, stopped, ratings, dead);
        Ok(())
    }

    /// The game has ended, saved already, with the clocks stopped at `stopped`, `dead` the stones
    /// its players agreed were dead, and, if it was rated, these ratings: every tab is told.
    fn ended(
        &mut self,
        result: GameResult,
        stopped: TimeLeft,
        ratings: Option<GameRatings>,
        dead: &[usize],
    ) {
        self.left = stopped;
        self.marking = None;
        self.game.result = Some(result.clone());
        self.game.dead = dead.to_vec();
        if ratings.is_some() {
            self.game.ratings = ratings;
        }
        self.deadline_moved.notify_one();
        self.broadcast(&ToBrowser::Ended {
            result,
            clocks: self.clocks(),
            ratings: self.game.ratings,
            // All of it, though each tab has some already: a game's chat is short, and one
            // message for everyone is simpler than working out what each tab is missing.
            chat: self.chat.clone(),
            dead: self.game.dead.clone(),
        });
    }

    /// The side `player` plays, if they may act in this game now: they play in it, and it's
    /// still being played.
    fn may_act(&self, player: Option<i64>) -> Result<Side, Refusal> {
        if !self.going_on() {
            return Err(Refusal::GameOver);
        }
        self.game.side_of(player).ok_or(Refusal::Watching)
    }

    /// The game as Watch shows it while it's being played: its board as it stands. None once it's
    /// over.
    fn watched(&self) -> Option<WatchedGame> {
        self.going_on().then(|| WatchedGame {
            id: self.game.id,
            black: self.game.black.shown(),
            white: self.game.white.shown(),
            size: self.game.size,
            played: self.game.moves.len(),
            position: ShownPosition::of(&self.position),
            last: self.game.moves.last().map(|saved| saved.chosen),
            dead: self
                .marking_shown(Instant::now())
                .map(|marking| marking.dead)
                .unwrap_or_default(),
            ratings: self.game.ratings,
        })
    }

    /// Whether the game goes on: it has no result, and the rules replay it.
    fn going_on(&self) -> bool {
        self.game.result.is_none() && self.unreadable_from.is_none()
    }

    /// The side whose move it is.
    fn to_move(&self) -> Side {
        Side::from(self.position.to_move())
    }

    /// The side whose clock is running: the side to move, once the game has started, while it
    /// goes on, and not while the board is being marked.
    fn running(&self) -> Option<Side> {
        (self.playing() && self.marking.is_none()).then(|| self.to_move())
    }

    /// Whether the game goes on and has started: both sides have made their first move.
    fn playing(&self) -> bool {
        self.going_on() && self.game.started
    }

    /// Each side's time left at `now`: the running clock less the time its turn has taken.
    fn time_left_at(&self, now: Instant) -> TimeLeft {
        let mut left = self.left;
        if let Some(side) = self.running() {
            let taken = now.saturating_duration_since(self.turn_started);
            left.set(side, left.of(side).saturating_sub(taken));
        }
        left
    }

    /// The time `mover` has left once the move they're making at `now` is played: their time
    /// left, plus the increment. A first move, made before the clocks start, changes neither.
    fn left_after_moving(&self, mover: Side, now: Instant) -> Duration {
        if self.running() == Some(mover) {
            self.time_left_at(now).of(mover) + self.game.clock.increment
        } else {
            self.left.of(mover)
        }
    }

    /// How long from `now` until the side to move is out of time: the time allowed for a first
    /// move while a side still has one to make, then their clock. None once the game is over, and
    /// while the board is being marked, which has a deadline of its own (`until_marked`).
    fn deadline_in(&self, now: Instant) -> Option<Duration> {
        if !self.going_on() || self.marking.is_some() {
            return None;
        }
        Some(match self.running() {
            Some(side) => self.time_left_at(now).of(side),
            None => FIRST_MOVE.saturating_sub(now.saturating_duration_since(self.turn_started)),
        })
    }

    /// Both clocks as they stand, for a tab.
    fn clocks(&self) -> Clocks {
        let left = self.time_left_at(Instant::now());
        Clocks {
            black_ms: millis(left.of(Side::B)),
            white_ms: millis(left.of(Side::W)),
            running: self.running(),
        }
    }

    /// The side left alone in the game, and for how long by `now`: the one player with a tab
    /// on it, while the game goes on and both first moves are made, marking included. Before
    /// then, an absent player is seen to by the first-move deadline instead.
    fn left_alone(&self, now: Instant) -> Option<(Side, Duration)> {
        if !self.playing() {
            return None;
        }
        self.attendance.alone(now)
    }

    /// The side that may claim the win at `now`: one left alone for `CLAIM_AFTER`.
    fn claimable(&self, now: Instant) -> Option<Side> {
        self.left_alone(now)
            .filter(|&(_, alone)| alone >= CLAIM_AFTER)
            .map(|(side, _)| side)
    }

    /// How long from `now` until the side left alone may claim the win. None when nobody is
    /// waiting for that.
    fn until_claimable(&self, now: Instant) -> Option<Duration> {
        self.left_alone(now)
            .map(|(_, alone)| CLAIM_AFTER.saturating_sub(alone))
            .filter(|until| !until.is_zero())
    }

    /// Who has the game open, as it stands at `now`, for a tab.
    fn presence(&self, now: Instant) -> Presence {
        let away = |side| self.attendance.away_for(side, now).map(millis);
        Presence {
            black_away_ms: away(Side::B),
            white_away_ms: away(Side::W),
            claimable: self.claimable(now),
        }
    }

    /// What keeping the game's time comes to at `now`: the game is over, or its side to move is
    /// out of time, or marking has run out, or else how long until something falls due. A claim
    /// that has fallen due is told to every tab here, as it does.
    fn next_wait(&mut self, now: Instant) -> Wait {
        let deadline = match (self.until_marked(now), self.deadline_in(now)) {
            (Some(until), _) if until.is_zero() => return Wait::MarkingOver,
            (Some(until), _) => until,
            (None, Some(deadline)) if deadline.is_zero() => return Wait::OutOfTime,
            (None, Some(deadline)) => deadline,
            (None, None) => return Wait::Over,
        };
        if self.claimable(now) != self.claim_told {
            self.tell_presence(now, None);
        }
        let claim = self.until_claimable(now);
        Wait::For(claim.map_or(deadline, |claim| claim.min(deadline)))
    }

    /// Tells every tab but `except`, if one is named, who has the game open, and who may claim the
    /// win, at `now`.
    fn tell_presence(&mut self, now: Instant, except: Option<u64>) {
        self.claim_told = self.claimable(now);
        let presence = self.presence(now);
        self.broadcast_except(&ToBrowser::Presence { presence }, except);
    }

    /// Sends a message to every tab in the room, and forgets the tabs that have gone.
    fn broadcast(&mut self, message: &ToBrowser) {
        self.broadcast_except(message, None);
    }

    /// Sends a message to every tab in the room but `except`, if one is named, and forgets the
    /// tabs that have gone.
    fn broadcast_except(&mut self, message: &ToBrowser, except: Option<u64>) {
        self.attendance.send_all(&sockets::to_json(message), except);
    }

    /// The tab `id`, whose player is `player`, has gone at `now`. If it was their last, they're
    /// away, and every tab is told.
    fn leave(&mut self, id: u64, player: Option<i64>, now: Instant) {
        if self.attendance.leave(id, self.game.side_of(player), now) {
            self.tell_presence(now, None);
            self.deadline_moved.notify_one();
        }
    }
}

/// A duration in whole milliseconds, for a tab: a game's times are far below `u32::MAX`, which is
/// over seven weeks.
fn millis(duration: Duration) -> u32 {
    u32::try_from(duration.as_millis()).unwrap_or(u32::MAX)
}

/// A game's moves played over again with the rules.
struct Replayed {
    /// The position after the moves, or after those before `unreadable_from`.
    position: Position,
    /// What it takes to take back each move replayed.
    undos: Vec<Undo>,
    /// The move from which the rules no longer replay the game as it was played, if they don't.
    unreadable_from: Option<usize>,
}

/// Plays a game's saved moves over again with the rules, each checked against the fingerprint
/// saved with it, as far as the rules replay them as they were played.
fn replay(game: &Game) -> Replayed {
    let mut position = starting_position(game);
    let mut undos = Vec::with_capacity(game.moves.len());
    for (index, saved) in game.moves.iter().enumerate() {
        match apply(&position, saved.chosen) {
            Ok(played) if fingerprint(&played.position) == saved.fingerprint => {
                position = played.position;
                undos.push(played.undo);
            }
            _ => {
                return Replayed {
                    position,
                    undos,
                    unreadable_from: Some(index + 1),
                };
            }
        }
    }
    Replayed {
        position,
        undos,
        unreadable_from: None,
    }
}

/// What Watch shows of a game once it's over, from the position its moves left.
fn ended(game: &Game, position: &Position) -> Ended {
    Ended {
        position: ShownPosition::of(position),
        last: game.moves.last().map(|saved| saved.chosen),
        dead: game.dead.clone(),
        ratings: game.ratings,
    }
}

/// Each side's time left as their last saved move left it: the clock's base before their first.
fn time_left(game: &Game) -> TimeLeft {
    let mut left = TimeLeft {
        black: game.clock.base,
        white: game.clock.base,
    };
    for (index, saved) in game.moves.iter().enumerate() {
        // Black moves first, and the sides take turns: a pass is a move.
        let mover = if index % 2 == 0 { Side::B } else { Side::W };
        left.set(mover, saved.left);
    }
    left
}

/// A game's board before any move.
fn starting_position(game: &Game) -> Position {
    Position::new(games::radius(game.size), Vec::new(), Color::Black).with_komi(game.komi)
}

/// Plays a move on a position with the rules.
fn apply(position: &Position, chosen: Move) -> Result<MoveResult, MoveError> {
    match chosen {
        Move::Place { x, y } => rules::place(position, x, y),
        Move::Pass => rules::pass(position),
    }
}

/// A position's fingerprint as the browser writes it: 16 hex digits.
fn fingerprint(position: &Position) -> String {
    format!("{:016x}", position.fingerprint())
}

#[cfg(test)]
mod tests {
    //! A room's refereeing, checked without a database: games are built in memory, played
    //! through the rules, and time is tokio's paused clock.

    use std::sync::Arc;
    use std::time::Duration;

    use serde_json::Value;

    use tokio::time::Instant;

    use super::testing::{BLACK, CENTRE, CORNER, WHITE, game, heard};
    use super::{Asking, CLAIM_AFTER, FIRST_MOVE, Room, Rooms, Wait, fingerprint};
    use crate::games::{Clock, EndedBy, GameResult, Move, SavedMove, Side, TimeLeft};
    use crate::sockets::test_connection;
    use crate::wire::{PlayerName, Refusal, Rematch, Said};

    const OFF_THE_BOARD: Move = Move::Place { x: 0.01, y: 0.5 };

    #[test]
    fn a_game_is_replayed_as_it_was_played() {
        let room = Room::new(game(&[CENTRE, CORNER, Move::Pass]), Vec::new());
        assert_eq!(room.unreadable_from, None);
        assert_eq!(fingerprint(&room.position), room.game.moves[2].fingerprint);
    }

    #[test]
    fn a_game_the_rules_no_longer_replay_is_unreadable_from_that_move() {
        // As if the rules had changed what a move does: its saved fingerprint no longer matches.
        let mut changed = game(&[CENTRE, CORNER, Move::Pass]);
        changed.moves[1].fingerprint = "0000000000000000".into();
        assert_eq!(Room::new(changed, Vec::new()).unreadable_from, Some(2));

        // As if the rules had stopped allowing a move.
        let mut refused = game(&[CENTRE, CORNER]);
        refused.moves.push(SavedMove {
            chosen: OFF_THE_BOARD,
            fingerprint: "0000000000000000".into(),
            left: Clock::STANDARD.base,
        });
        assert_eq!(Room::new(refused, Vec::new()).unreadable_from, Some(3));
    }

    #[test]
    fn an_unreadable_game_says_so_to_whoever_opens_it_and_takes_no_moves() {
        let mut changed = game(&[CENTRE]);
        changed.moves[0].fingerprint = "0000000000000000".into();
        let mut room = Room::new(changed, Vec::new());
        let (tab, mut sent) = test_connection();
        room.join(&tab, Some(WHITE), rules::VERSION, 0, None);
        let said: Value = serde_json::from_str(&sent.try_recv().unwrap()).unwrap();
        assert_eq!(said["type"], "unreadable");
        assert_eq!(said["from"], 1);
        assert_eq!(room.attendance.tabs(), 0, "nobody joins it");
        assert_eq!(
            room.check_move(Some(WHITE), 2, CORNER).err(),
            Some(Refusal::GameOver)
        );
    }

    #[test]
    fn a_move_is_checked_for_its_number_then_whose_turn_then_the_rules() {
        let room = Room::new(game(&[CENTRE]), Vec::new());
        // Black sending move 1 again is behind, though it isn't Black's move either.
        assert_eq!(
            room.check_move(Some(BLACK), 1, CORNER).err(),
            Some(Refusal::OutOfDate)
        );
        assert_eq!(
            room.check_move(Some(BLACK), 2, CORNER).err(),
            Some(Refusal::NotYourMove)
        );
        assert_eq!(
            room.check_move(Some(WHITE), 3, CORNER).err(),
            Some(Refusal::OutOfDate)
        );
        assert_eq!(
            room.check_move(Some(WHITE), 2, OFF_THE_BOARD).err(),
            Some(Refusal::Illegal)
        );
        assert_eq!(
            room.check_move(Some(WHITE), 2, CENTRE).err(),
            Some(Refusal::Illegal),
            "on a stone"
        );
        assert!(room.check_move(Some(WHITE), 2, CORNER).is_ok());
    }

    #[test]
    fn only_the_players_may_act_and_only_while_the_game_goes_on() {
        let mut room = Room::new(game(&[]), Vec::new());
        assert_eq!(room.may_act(None).err(), Some(Refusal::Watching));
        assert_eq!(room.may_act(Some(99)).err(), Some(Refusal::Watching));
        assert!(room.may_act(Some(BLACK)).is_ok());
        room.game.result = Some(GameResult {
            ended_by: EndedBy::Resignation,
            winner: None,
            margin: None,
        });
        assert_eq!(room.may_act(Some(BLACK)).err(), Some(Refusal::GameOver));
    }

    const BASE: Duration = Clock::STANDARD.base;
    const INCREMENT: Duration = Clock::STANDARD.increment;
    const SECOND: Duration = Duration::from_secs(1);

    #[tokio::test(start_paused = true)]
    async fn first_moves_fall_due_twenty_seconds_after_each_turn_begins() {
        let room = Room::new(game(&[]), Vec::new());
        assert_eq!(room.deadline_in(Instant::now()), Some(FIRST_MOVE));
        tokio::time::advance(15 * SECOND).await;
        assert_eq!(room.deadline_in(Instant::now()), Some(5 * SECOND));
        tokio::time::advance(10 * SECOND).await;
        assert_eq!(
            room.deadline_in(Instant::now()),
            Some(Duration::ZERO),
            "overdue"
        );
        assert_eq!(room.out_of_time_result().ended_by, EndedBy::Aborted);

        // After Black's first move, White's time starts from that move.
        let mut white_to_move = Room::new(game(&[CENTRE]), Vec::new());
        white_to_move.turn_started = Instant::now();
        tokio::time::advance(SECOND).await;
        assert_eq!(white_to_move.deadline_in(Instant::now()), Some(19 * SECOND));
    }

    #[tokio::test(start_paused = true)]
    async fn the_clocks_start_once_both_sides_have_made_their_first_move() {
        let black_to_move = Room::new(game(&[]), Vec::new());
        tokio::time::advance(5 * SECOND).await;
        let now = Instant::now();
        assert_eq!(black_to_move.running(), None);
        assert_eq!(
            black_to_move.time_left_at(now).of(Side::B),
            BASE,
            "a first move takes no time"
        );
        assert_eq!(
            black_to_move.left_after_moving(Side::B, now),
            BASE,
            "nor gains any"
        );

        let black_runs = Room::new(game(&[CENTRE, CORNER]), Vec::new());
        assert_eq!(black_runs.running(), Some(Side::B));
        tokio::time::advance(30 * SECOND).await;
        let now = Instant::now();
        let left = black_runs.time_left_at(now);
        assert_eq!(left.of(Side::B), BASE - 30 * SECOND);
        assert_eq!(left.of(Side::W), BASE, "White's clock waits");
        assert_eq!(black_runs.deadline_in(now), Some(BASE - 30 * SECOND));
        assert_eq!(
            black_runs.left_after_moving(Side::B, now),
            BASE - 30 * SECOND + INCREMENT
        );
        let clocks = black_runs.clocks();
        assert_eq!((clocks.black_ms, clocks.white_ms), (570_000, 600_000));
        assert_eq!(clocks.running, Some(Side::B));
    }

    #[tokio::test(start_paused = true)]
    async fn a_move_is_charged_the_time_it_came_in_not_after() {
        let room = Room::new(game(&[CENTRE, CORNER]), Vec::new());
        tokio::time::advance(BASE - SECOND).await;
        let came_in = Instant::now();
        // Refereeing it takes a while, longer than the time Black had left.
        tokio::time::advance(2 * SECOND).await;
        assert_eq!(room.deadline_in(came_in), Some(SECOND));
        assert_eq!(room.left_after_moving(Side::B, came_in), SECOND + INCREMENT);
    }

    #[tokio::test(start_paused = true)]
    async fn a_clock_run_out_loses_the_game() {
        let room = Room::new(game(&[CENTRE, CORNER]), Vec::new());
        tokio::time::advance(BASE + SECOND).await;
        let now = Instant::now();
        assert_eq!(room.time_left_at(now).of(Side::B), Duration::ZERO);
        assert_eq!(room.deadline_in(now), Some(Duration::ZERO));
        let lost = room.out_of_time_result();
        assert_eq!((lost.ended_by, lost.winner), (EndedBy::Time, Some(Side::W)));
    }

    #[tokio::test(start_paused = true)]
    async fn the_clocks_stop_when_the_game_ends() {
        let mut room = Room::new(game(&[CENTRE, CORNER]), Vec::new());
        tokio::time::advance(5 * SECOND).await;
        let stopped = room.time_left_at(Instant::now());
        let resigned = GameResult {
            ended_by: EndedBy::Resignation,
            winner: Some(Side::W),
            margin: None,
        };
        room.ended(resigned, stopped, None, &[]);
        tokio::time::advance(60 * SECOND).await;
        let clocks = room.clocks();
        assert_eq!((clocks.black_ms, clocks.running), (595_000, None));
        assert_eq!(room.deadline_in(Instant::now()), None);
    }

    #[test]
    fn a_room_takes_each_sides_time_left_from_its_last_move_until_the_game_ends() {
        let mut played = game(&[CENTRE, CORNER, Move::Pass]);
        played.moves[0].left = 590 * SECOND;
        played.moves[1].left = 580 * SECOND;
        played.moves[2].left = 570 * SECOND;
        let going_on = Room::new(played.clone(), Vec::new());
        assert_eq!(going_on.left.of(Side::B), 570 * SECOND);
        assert_eq!(going_on.left.of(Side::W), 580 * SECOND);

        // White ran out on the next turn: the clocks show it, not the time White's last move left.
        played.result = Some(GameResult {
            ended_by: EndedBy::Time,
            winner: Some(Side::B),
            margin: None,
        });
        let stopped = TimeLeft {
            black: 570 * SECOND,
            white: Duration::ZERO,
        };
        played.stopped = Some(stopped);
        assert_eq!(Room::new(played, Vec::new()).left, stopped);
    }

    /// What a tab joining as `player` is sent of the chat, as each message's text.
    fn chat_on_joining(room: &mut Room, player: Option<i64>) -> Vec<String> {
        let (tab, mut sent) = test_connection();
        room.join(&tab, player, rules::VERSION, 0, None);
        let game: Value = serde_json::from_str(&sent.try_recv().unwrap()).unwrap();
        game["chat"]
            .as_array()
            .unwrap()
            .iter()
            .map(|said| said["text"].as_str().unwrap().to_owned())
            .collect()
    }

    #[test]
    fn a_tab_joining_is_sent_its_own_side_of_the_chat_until_the_game_is_over() {
        let said = |side, text: &str| Said {
            by: PlayerName {
                name: "ann".into(),
                guest: true,
            },
            side,
            after_moves: 0,
            text: text.into(),
        };
        let chat = vec![said(Some(Side::B), "good luck"), said(None, "nice")];
        let mut room = Room::new(game(&[CENTRE]), chat);
        assert_eq!(chat_on_joining(&mut room, Some(WHITE)), ["good luck"]);
        assert_eq!(chat_on_joining(&mut room, None), ["nice"]);

        room.game.result = Some(GameResult {
            ended_by: EndedBy::Resignation,
            winner: Some(Side::B),
            margin: None,
        });
        assert_eq!(chat_on_joining(&mut room, None), ["good luck", "nice"]);
    }

    #[test]
    fn a_tab_is_sent_only_the_moves_it_lacks_and_one_confused_starts_over() {
        let mut room = Room::new(game(&[CENTRE, CORNER]), Vec::new());
        let (tab, mut sent) = test_connection();
        room.join(&tab, Some(BLACK), rules::VERSION, 1, None);
        let caught_up: Value = serde_json::from_str(&sent.try_recv().unwrap()).unwrap();
        assert_eq!(
            (
                caught_up["first"].as_u64(),
                caught_up["moves"].as_array().unwrap().len()
            ),
            (Some(1), 1)
        );
        assert_eq!(caught_up["you"], "B");
        room.join(&tab, Some(BLACK), rules::VERSION, 5, None);
        let confused: Value = serde_json::from_str(&sent.try_recv().unwrap()).unwrap();
        assert_eq!(
            (
                confused["first"].as_u64(),
                confused["moves"].as_array().unwrap().len()
            ),
            (Some(0), 2)
        );
        room.join(&tab, None, "other rules", 0, None);
        let stale: Value = serde_json::from_str(&sent.try_recv().unwrap()).unwrap();
        assert_eq!(stale["type"], "reload");
    }

    #[tokio::test(start_paused = true)]
    async fn a_player_left_alone_for_a_minute_may_claim_the_win() {
        let mut room = Room::new(game(&[CENTRE, CORNER]), Vec::new());
        let (black, _) = test_connection();
        let (white, _) = test_connection();
        let (watcher, _) = test_connection();
        room.join(&black, Some(BLACK), rules::VERSION, 2, None);
        room.join(&white, Some(WHITE), rules::VERSION, 2, None);
        room.join(&watcher, None, rules::VERSION, 2, None);
        room.leave(watcher.id, None, Instant::now());
        assert_eq!(room.until_claimable(Instant::now()), None, "both are here");

        room.leave(white.id, Some(WHITE), Instant::now());
        assert_eq!(room.until_claimable(Instant::now()), Some(CLAIM_AFTER));
        tokio::time::advance(CLAIM_AFTER - SECOND).await;
        assert_eq!(room.claimable(Instant::now()), None, "not yet");
        assert_eq!(room.until_claimable(Instant::now()), Some(SECOND));
        tokio::time::advance(SECOND).await;
        let now = Instant::now();
        assert_eq!(room.claimable(now), Some(Side::B));
        assert_eq!(room.until_claimable(now), None, "nothing more to wait for");
        let presence = room.presence(now);
        assert_eq!(presence.black_away_ms, None);
        assert_eq!(presence.white_away_ms, Some(30_000));

        room.join(&white, Some(WHITE), rules::VERSION, 2, None);
        assert_eq!(room.claimable(Instant::now()), None, "White came back");
    }

    #[tokio::test(start_paused = true)]
    async fn nobody_may_claim_before_both_first_moves_nor_when_both_are_away() {
        // White never came: the first-move deadline calls it off instead.
        let mut one_move = Room::new(game(&[CENTRE]), Vec::new());
        let (black, _) = test_connection();
        one_move.join(&black, Some(BLACK), rules::VERSION, 1, None);
        tokio::time::advance(2 * CLAIM_AFTER).await;
        assert_eq!(one_move.claimable(Instant::now()), None);

        let nobody = Room::new(game(&[CENTRE, CORNER]), Vec::new());
        tokio::time::advance(2 * CLAIM_AFTER).await;
        assert_eq!(nobody.claimable(Instant::now()), None);
    }

    #[test]
    fn a_rematch_one_side_asks_for_starts_when_the_other_agrees() {
        let mut room = Room::new(game(&[CENTRE]), Vec::new());
        assert_eq!(room.asking(Side::B), Asking::Ask);
        room.rematch = Some(Rematch::Asked { by: Side::B });
        assert_eq!(room.asking(Side::B), Asking::Nothing, "asked already");
        assert_eq!(room.asking(Side::W), Asking::Agree);
        room.rematch = Some(Rematch::Started { game: 8 });
        assert_eq!(room.asking(Side::W), Asking::Nothing, "started already");
    }

    #[test]
    fn a_rematch_is_for_the_players_once_the_game_is_over_and_can_be_declined() {
        let mut room = Room::new(game(&[CENTRE]), Vec::new());
        assert_eq!(room.may_rematch(Some(BLACK)).err(), Some(Refusal::NotOver));
        room.game.result = Some(GameResult {
            ended_by: EndedBy::Resignation,
            winner: Some(Side::B),
            margin: None,
        });
        assert_eq!(room.may_rematch(None).err(), Some(Refusal::Watching));
        assert_eq!(room.may_rematch(Some(WHITE)), Ok(Side::W));

        room.rematch = Some(Rematch::Asked { by: Side::B });
        assert_eq!(room.no_rematch(Some(WHITE)), Ok(()));
        assert_eq!(room.rematch, None);
    }

    #[test]
    fn a_player_arriving_is_told_to_the_others_and_not_back_to_them() {
        let mut room = Room::new(game(&[CENTRE, CORNER]), Vec::new());
        let (black, mut told_black) = test_connection();
        let (white, mut told_white) = test_connection();
        room.join(&black, Some(BLACK), rules::VERSION, 2, None);
        room.join(&white, Some(WHITE), rules::VERSION, 2, None);
        let to_white: Vec<_> = heard(&mut told_white)
            .into_iter()
            .map(|m| m["type"].clone())
            .collect();
        assert_eq!(to_white, ["game"]);
        let to_black = heard(&mut told_black);
        assert_eq!(to_black.last().unwrap()["type"], "presence");
        assert_eq!(
            to_black.last().unwrap()["presence"]["whiteAwayMs"],
            Value::Null
        );
    }

    #[tokio::test(start_paused = true)]
    async fn keeping_time_tells_a_claim_as_it_falls_due_and_waits_for_it() {
        let mut room = Room::new(game(&[CENTRE, CORNER]), Vec::new());
        let (black, mut told_black) = test_connection();
        let (white, _) = test_connection();
        room.join(&black, Some(BLACK), rules::VERSION, 2, None);
        room.join(&white, Some(WHITE), rules::VERSION, 2, None);
        room.leave(white.id, Some(WHITE), Instant::now());
        heard(&mut told_black);
        assert_eq!(
            room.next_wait(Instant::now()),
            Wait::For(CLAIM_AFTER),
            "the claim comes before Black's clock runs out"
        );

        tokio::time::advance(CLAIM_AFTER).await;
        assert_eq!(
            room.next_wait(Instant::now()),
            Wait::For(BASE - CLAIM_AFTER),
            "then Black's clock"
        );
        let told = heard(&mut told_black);
        assert_eq!(told.len(), 1);
        assert_eq!(told[0]["presence"]["claimable"], "B");
        room.next_wait(Instant::now());
        assert!(heard(&mut told_black).is_empty(), "told once");
    }

    #[tokio::test(start_paused = true)]
    async fn keeping_time_ends_with_the_game_or_the_clock() {
        let mut overdue = Room::new(game(&[CENTRE, CORNER]), Vec::new());
        tokio::time::advance(BASE).await;
        assert_eq!(overdue.next_wait(Instant::now()), Wait::OutOfTime);
        overdue.game.result = Some(GameResult {
            ended_by: EndedBy::Time,
            winner: Some(Side::W),
            margin: None,
        });
        assert_eq!(overdue.next_wait(Instant::now()), Wait::Over);
    }

    #[test]
    fn watch_sees_a_game_as_it_stands_while_it_goes_on() {
        let mut room = Room::new(game(&[CENTRE, CORNER]), Vec::new());
        let live = room.watched().expect("it goes on");
        assert_eq!(live.played, 2);
        assert_eq!(live.last, Some(CORNER));
        let stones: Vec<_> = live
            .position
            .stones
            .iter()
            .map(|s| (s.x, s.y, s.c))
            .collect();
        assert_eq!(stones, [(0.5, 0.5, Side::B), (0.2, 0.2, Side::W)]);
        assert_eq!(live.position.to_move, Side::B);

        room.game.result = Some(GameResult {
            ended_by: EndedBy::Resignation,
            winner: Some(Side::W),
            margin: None,
        });
        assert!(room.watched().is_none(), "a game over isn't live");
    }

    /// Whether `rooms` has a room for the game `id`.
    fn has_room(rooms: &Rooms, id: i64) -> bool {
        rooms.0.lock().unwrap().contains_key(&id)
    }

    #[test]
    fn a_room_goes_once_its_game_is_over_and_nothing_holds_it() {
        let rooms = Rooms::default();
        let clock = rooms.hold_new(7, Room::new(game(&[]), Vec::new()));
        let tab = rooms.hold(7).expect("the room just made");
        assert!(Arc::ptr_eq(&clock, &tab), "one room for the game");
        rooms.let_go(7, false);
        assert!(has_room(&rooms, 7), "a game going on keeps its room");
        rooms.let_go(7, true);
        assert!(
            !has_room(&rooms, 7),
            "over, with nothing holding it, it goes"
        );
        assert!(
            rooms.hold(7).is_none(),
            "and is made afresh when it's opened again"
        );
    }

    #[test]
    fn a_finished_games_room_stays_while_a_tab_has_it_open() {
        let rooms = Rooms::default();
        rooms.hold_new(7, Room::new(game(&[]), Vec::new()));
        rooms.hold(7);
        rooms.let_go(7, true);
        assert!(has_room(&rooms, 7));
        rooms.let_go(7, true);
        assert!(!has_room(&rooms, 7));
    }

    #[test]
    fn a_room_goes_when_the_last_holder_lets_go_though_it_looked_before_the_end() {
        let rooms = Rooms::default();
        rooms.hold_new(7, Room::new(game(&[]), Vec::new()));
        rooms.hold(7);
        // The game's time ran out, and its clock let go, just as a tab was leaving.
        rooms.let_go(7, true);
        rooms.let_go(7, false);
        assert!(!has_room(&rooms, 7));
    }

    #[test]
    fn a_room_made_twice_at_once_is_kept_once() {
        let rooms = Rooms::default();
        let first = rooms.hold_new(7, Room::new(game(&[]), Vec::new()));
        let second = rooms.hold_new(7, Room::new(game(&[]), Vec::new()));
        assert!(Arc::ptr_eq(&first, &second), "the one made first wins");
        rooms.let_go(7, true);
        assert!(has_room(&rooms, 7), "held by both");
    }
}
