//! Live games. Every game someone has open has a room in memory: the game, its position after
//! every move, and every tab connected to it, playing or watching. A room handles one message at
//! a time, so moves are refereed in order: checked with the rules, saved to the database, and
//! only then sent to every tab in the room.
//!
//! A new game's room is made as the game starts, so it can call the game off if a first move
//! doesn't come. Any other game's room is made from the database the first time a tab opens it,
//! by replaying its moves, each checked against the fingerprint saved with it. A game that the
//! rules this server runs no longer replay as it was played can't be shown, and says so. A room
//! stays until the server stops. The database holds everything a room knows, so nothing is lost
//! when it goes.
//!
//! A game ends one of four ways, each saved before anyone hears of it: its last pass is saved
//! with its result (`play`); a resignation or a game called off is saved by `finish`; and a game
//! interrupted by a restart is ended in the database before any room opens
//! (`games::interrupt_unfinished`).

use std::collections::HashMap;
use std::sync::{Arc, Mutex as SyncMutex};
use std::time::Duration;

use axum::extract::ws::{Message, WebSocket};
use axum::extract::{Path, State, WebSocketUpgrade};
use axum::http::HeaderMap;
use axum::response::{IntoResponse, Response};
use rules::{Color, MoveError, MoveResult, Phase, Position};
use sqlx::PgPool;
use tokio::sync::Mutex;
use tokio::time::Instant;

use crate::App;
use crate::auth;
use crate::errors::internal;
use crate::games::{self, EndedBy, Game, GameResult, Move, SavedMove, Side};
use crate::sockets::{self, Connection};
use crate::wire::{FromBrowser, Refusal, ToBrowser};

/// How long each side has to make its first move before the game is called off.
const FIRST_MOVE: Duration = Duration::from_secs(20);

/// Every game with a room, by id.
#[derive(Clone, Default)]
pub struct Rooms(Arc<SyncMutex<HashMap<i64, Arc<Mutex<Room>>>>>);

impl Rooms {
    /// The room for a game, made from the database if nobody has opened the game since the
    /// server started. None when there's no such game.
    async fn open(&self, db: &PgPool, id: i64) -> sqlx::Result<Option<Arc<Mutex<Room>>>> {
        if let Some(room) = self.0.lock().expect("no panic while holding it").get(&id) {
            return Ok(Some(room.clone()));
        }
        let Some(game) = games::load(db, id).await? else {
            return Ok(None);
        };
        let room = Room::new(game);
        // Another tab may have made the room while this one was loading; theirs wins.
        let mut rooms = self.0.lock().expect("no panic while holding it");
        let room = rooms
            .entry(id)
            .or_insert_with(|| Arc::new(Mutex::new(room)));
        Ok(Some(room.clone()))
    }
}

/// Opens the room of a game that has just started, and calls the game off if a side doesn't
/// make its first move in time: Black within `FIRST_MOVE` of the start, White within
/// `FIRST_MOVE` of Black's first move. That frees a player whose opponent never arrives.
pub async fn expect_first_moves(app: &App, game: i64) {
    let room = match app.rooms.open(&app.db, game).await {
        Ok(Some(room)) => room,
        Ok(None) => return,
        Err(error) => {
            tracing::error!(game, %error, "couldn't open a new game's room");
            return;
        }
    };
    let db = app.db.clone();
    tokio::spawn(async move {
        loop {
            // Looked at and acted on under one lock, so a move can't slip in between.
            let wait = {
                let mut room = room.lock().await;
                match room.first_move_due_in() {
                    None => return,
                    Some(wait) if wait.is_zero() => {
                        room.call_off(&db).await;
                        return;
                    }
                    Some(wait) => wait,
                }
            };
            tokio::time::sleep(wait).await;
        }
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
    ws.on_upgrade(move |socket| serve(app, game, player, socket))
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
            room.lock()
                .await
                .handle(&app.db, &me, player, message)
                .await;
        }
    }
    room.lock().await.leave(me.id);
}

pub struct Room {
    game: Game,
    /// The position after every move so far.
    position: Position,
    /// The move from which the rules no longer replay the game as it was played, if they don't.
    /// Such a game can't be shown, or played on.
    unreadable_from: Option<usize>,
    /// The tabs that have joined, playing or watching.
    connections: Vec<Connection>,
    /// When the side to move got the turn.
    turn_started: Instant,
}

impl Room {
    /// A room for a game, its position worked out by replaying its moves, each checked against
    /// the fingerprint saved with it.
    fn new(game: Game) -> Self {
        let mut position = starting_position(&game);
        let mut unreadable_from = None;
        for (index, saved) in game.moves.iter().enumerate() {
            match apply(&position, saved.chosen) {
                Ok(played) if fingerprint(&played.position) == saved.fingerprint => {
                    position = played.position;
                }
                _ => {
                    tracing::warn!(game = game.id, from = index + 1, "a game no longer replays");
                    unreadable_from = Some(index + 1);
                    break;
                }
            }
        }
        Self {
            game,
            position,
            unreadable_from,
            connections: Vec::new(),
            turn_started: Instant::now(),
        }
    }

    /// Handles one message from the tab `me`, whose player is `player` (None when nobody is
    /// signed in there).
    async fn handle(
        &mut self,
        db: &PgPool,
        me: &Connection,
        player: Option<i64>,
        message: FromBrowser,
    ) {
        let done = match message {
            FromBrowser::Join { rules, seen } => {
                self.join(me, player, &rules, seen);
                Ok(())
            }
            FromBrowser::Move { number, chosen } => self.play(db, player, number, chosen).await,
            FromBrowser::Resign => self.resign(db, player).await,
        };
        if let Err(reason) = done {
            me.send(&ToBrowser::Refused { reason });
        }
    }

    /// Adds the tab to the room and sends it the game, or tells it to reload when it runs other
    /// rules, or that the game can't be shown. `seen` is how many moves it has; it's sent only
    /// the rest.
    fn join(&mut self, me: &Connection, player: Option<i64>, rules: &str, seen: usize) {
        if rules != rules::VERSION {
            me.send(&ToBrowser::Reload);
            return;
        }
        if let Some(from) = self.unreadable_from {
            me.send(&ToBrowser::Unreadable { from });
            return;
        }
        if !self
            .connections
            .iter()
            .any(|connection| connection.id == me.id)
        {
            self.connections.push(me.clone());
        }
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
            you: self.game.side_of(player),
            first,
            moves: self.game.moves[first..]
                .iter()
                .map(|saved| saved.chosen)
                .collect(),
            fingerprint: fingerprint(&self.position),
            result: self.game.result.clone(),
        });
    }

    /// Plays `player`'s move as move `number`, if it's theirs to play and the rules allow it.
    async fn play(
        &mut self,
        db: &PgPool,
        player: Option<i64>,
        number: usize,
        chosen: Move,
    ) -> Result<(), Refusal> {
        let played = self.check_move(player, number, chosen)?;
        let saved = SavedMove {
            chosen,
            fingerprint: fingerprint(&played.position),
        };
        let result = (played.position.phase() == Phase::Finished).then(|| {
            let outcome = played.analysis.outcome;
            GameResult {
                ended_by: EndedBy::Passes,
                winner: outcome.winner.map(Side::from),
                margin: Some(outcome.margin),
            }
        });

        // Saved before anyone hears of it, so nothing a player has seen can be lost. The pass
        // that ends the game is saved together with its result.
        if let Err(error) =
            games::record_move(db, self.game.id, number, &saved, result.as_ref()).await
        {
            tracing::error!(game = self.game.id, number, %error, "couldn't save a move");
            return Err(Refusal::NotSaved);
        }
        self.broadcast(&ToBrowser::Moved {
            number,
            played: chosen,
            fingerprint: saved.fingerprint.clone(),
        });
        self.game.moves.push(saved);
        self.position = played.position;
        self.turn_started = Instant::now();
        if let Some(result) = result {
            self.ended(result);
        }
        Ok(())
    }

    /// Whether `player` may play `chosen` as move `number` now, and what it does if so.
    fn check_move(
        &self,
        player: Option<i64>,
        number: usize,
        chosen: Move,
    ) -> Result<MoveResult, Refusal> {
        let side = self.may_act(player)?;
        // The number first: a tab sending anything but the next move is behind, whoever's move
        // it is now, and the answer that makes it catch up is the useful one.
        if number != self.game.moves.len() + 1 {
            return Err(Refusal::OutOfDate);
        }
        if side != Side::from(self.position.to_move()) {
            return Err(Refusal::NotYourMove);
        }
        apply(&self.position, chosen).map_err(|_| Refusal::Illegal)
    }

    /// Ends the game with `player`'s resignation.
    async fn resign(&mut self, db: &PgPool, player: Option<i64>) -> Result<(), Refusal> {
        let side = self.may_act(player)?;
        self.finish(
            db,
            GameResult {
                ended_by: EndedBy::Resignation,
                winner: Some(side.other()),
                margin: None,
            },
        )
        .await
    }

    /// Ends the game as aborted, a side's first move not having come.
    async fn call_off(&mut self, db: &PgPool) {
        let aborted = GameResult {
            ended_by: EndedBy::Aborted,
            winner: None,
            margin: None,
        };
        // A failure to save is logged in `finish`; nobody's waiting on an answer here.
        let _ = self.finish(db, aborted).await;
    }

    /// Ends the game with a result no move brought: saved first, then told.
    async fn finish(&mut self, db: &PgPool, result: GameResult) -> Result<(), Refusal> {
        if let Err(error) = games::record_result(db, self.game.id, &result).await {
            tracing::error!(game = self.game.id, %error, "couldn't save how a game ended");
            return Err(Refusal::NotSaved);
        }
        self.ended(result);
        Ok(())
    }

    /// The game has ended, saved already: every tab is told.
    fn ended(&mut self, result: GameResult) {
        self.game.result = Some(result.clone());
        self.broadcast(&ToBrowser::Ended { result });
    }

    /// The side `player` plays, if they may act in this game now: they play in it, and it's
    /// still being played.
    fn may_act(&self, player: Option<i64>) -> Result<Side, Refusal> {
        if self.game.result.is_some() || self.unreadable_from.is_some() {
            return Err(Refusal::GameOver);
        }
        self.game.side_of(player).ok_or(Refusal::Watching)
    }

    /// How long until the side to move must have made its first move, while a side still has
    /// one to make. None once both have moved, or the game is over.
    fn first_move_due_in(&self) -> Option<Duration> {
        if self.game.result.is_some() || self.game.moves.len() >= 2 {
            return None;
        }
        Some(FIRST_MOVE.saturating_sub(self.turn_started.elapsed()))
    }

    /// Sends a message to every tab in the room, and forgets the tabs that have gone.
    fn broadcast(&mut self, message: &ToBrowser) {
        let json = sockets::to_json(message);
        self.connections
            .retain(|connection| connection.send_json(json.clone()));
    }

    fn leave(&mut self, id: u64) {
        self.connections.retain(|connection| connection.id != id);
    }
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

    use std::time::Duration;

    use serde_json::Value;

    use super::{FIRST_MOVE, Room, apply, fingerprint, starting_position};
    use crate::auth::Player;
    use crate::games::{self, EndedBy, Game, GameResult, Move, SavedMove};
    use crate::sockets::test_connection;
    use crate::wire::Refusal;

    const BLACK: i64 = 1;
    const WHITE: i64 = 2;

    fn player(id: i64) -> Player {
        Player {
            id,
            name: format!("Player {id}"),
            guest: true,
        }
    }

    /// A size 9 game with these moves played, each saved with the fingerprint it leads to.
    fn game(moves: &[Move]) -> Game {
        let mut game = Game {
            id: 7,
            black: player(BLACK),
            white: player(WHITE),
            size: 9,
            komi: games::komi(9),
            moves: Vec::new(),
            result: None,
        };
        let mut position = starting_position(&game);
        for &chosen in moves {
            position = apply(&position, chosen).expect("a legal move").position;
            let saved = SavedMove {
                chosen,
                fingerprint: fingerprint(&position),
            };
            game.moves.push(saved);
        }
        game
    }

    const CENTRE: Move = Move::Place { x: 0.5, y: 0.5 };
    const CORNER: Move = Move::Place { x: 0.2, y: 0.2 };
    const OFF_THE_BOARD: Move = Move::Place { x: 0.01, y: 0.5 };

    #[test]
    fn a_game_is_replayed_as_it_was_played() {
        let room = Room::new(game(&[CENTRE, CORNER, Move::Pass]));
        assert_eq!(room.unreadable_from, None);
        assert_eq!(fingerprint(&room.position), room.game.moves[2].fingerprint);
    }

    #[test]
    fn a_game_the_rules_no_longer_replay_is_unreadable_from_that_move() {
        // As if the rules had changed what a move does: its saved fingerprint no longer matches.
        let mut changed = game(&[CENTRE, CORNER, Move::Pass]);
        changed.moves[1].fingerprint = "0000000000000000".into();
        assert_eq!(Room::new(changed).unreadable_from, Some(2));

        // As if the rules had stopped allowing a move.
        let mut refused = game(&[CENTRE, CORNER]);
        refused.moves.push(SavedMove {
            chosen: OFF_THE_BOARD,
            fingerprint: "0000000000000000".into(),
        });
        assert_eq!(Room::new(refused).unreadable_from, Some(3));
    }

    #[test]
    fn an_unreadable_game_says_so_to_whoever_opens_it_and_takes_no_moves() {
        let mut changed = game(&[CENTRE]);
        changed.moves[0].fingerprint = "0000000000000000".into();
        let mut room = Room::new(changed);
        let (tab, mut sent) = test_connection();
        room.join(&tab, Some(WHITE), rules::VERSION, 0);
        let said: Value = serde_json::from_str(&sent.try_recv().unwrap()).unwrap();
        assert_eq!(said["type"], "unreadable");
        assert_eq!(said["from"], 1);
        assert!(room.connections.is_empty(), "nobody joins it");
        assert_eq!(
            room.check_move(Some(WHITE), 2, CORNER).err(),
            Some(Refusal::GameOver)
        );
    }

    #[test]
    fn a_move_is_checked_for_its_number_then_whose_turn_then_the_rules() {
        let room = Room::new(game(&[CENTRE]));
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
        let mut room = Room::new(game(&[]));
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

    #[tokio::test(start_paused = true)]
    async fn first_moves_fall_due_twenty_seconds_after_each_turn_begins() {
        let room = Room::new(game(&[]));
        assert_eq!(room.first_move_due_in(), Some(FIRST_MOVE));
        tokio::time::advance(Duration::from_secs(15)).await;
        assert_eq!(room.first_move_due_in(), Some(Duration::from_secs(5)));
        tokio::time::advance(Duration::from_secs(10)).await;
        assert_eq!(room.first_move_due_in(), Some(Duration::ZERO), "overdue");

        // After Black's first move, White's clock starts from that move; after both, none.
        let mut white_to_move = Room::new(game(&[CENTRE]));
        white_to_move.turn_started = tokio::time::Instant::now();
        tokio::time::advance(Duration::from_secs(1)).await;
        assert_eq!(
            white_to_move.first_move_due_in(),
            Some(Duration::from_secs(19))
        );
        assert_eq!(Room::new(game(&[CENTRE, CORNER])).first_move_due_in(), None);
    }

    #[test]
    fn a_tab_is_sent_only_the_moves_it_lacks_and_one_confused_starts_over() {
        let mut room = Room::new(game(&[CENTRE, CORNER]));
        let (tab, mut sent) = test_connection();
        room.join(&tab, Some(BLACK), rules::VERSION, 1);
        let caught_up: Value = serde_json::from_str(&sent.try_recv().unwrap()).unwrap();
        assert_eq!(
            (
                caught_up["first"].as_u64(),
                caught_up["moves"].as_array().unwrap().len()
            ),
            (Some(1), 1)
        );
        assert_eq!(caught_up["you"], "B");
        room.join(&tab, Some(BLACK), rules::VERSION, 5);
        let confused: Value = serde_json::from_str(&sent.try_recv().unwrap()).unwrap();
        assert_eq!(
            (
                confused["first"].as_u64(),
                confused["moves"].as_array().unwrap().len()
            ),
            (Some(0), 2)
        );
        room.join(&tab, None, "other rules", 0);
        let stale: Value = serde_json::from_str(&sent.try_recv().unwrap()).unwrap();
        assert_eq!(stale["type"], "reload");
    }
}
