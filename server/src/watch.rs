//! Watch: the games being played now, each with its board as it stands, the reviews going on, each
//! with the tree its leader has, and the games finished lately, each with its board as it ended. Every game being played has a room from the moment it
//! starts (`rooms::keep_time`), so the rooms are the list of live games, and each already holds
//! its position: the boards come from memory. The finished games are listed from the database,
//! and their boards come from their rooms while they have one. A game that finished before the
//! server started has none, and is replayed without one: its board is kept while it's listed, so
//! it's replayed once.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use axum::extract::State;
use axum::routing::get;
use axum::{Json, Router};
use serde::Serialize;
use ts_rs::TS;

use crate::App;
use crate::errors::{ApiResult, internal};
use crate::games::{GameRecord, GameResult, Move, Side};
use crate::ratings::GameRatings;
use crate::wire::{Here, NodePath, PlayerName};

pub fn routes() -> Router<App> {
    Router::new().route("/watch", get(watch))
}

/// Finished games, and live ones, sent at most.
const SHOWN: usize = 50;
/// How far back "finished lately" reaches, in hours.
const LATELY_HOURS: i32 = 24;

#[derive(Serialize, TS)]
#[ts(export)]
pub struct Watching {
    /// The games being played: the strongest first, by their players' ratings, then the
    /// newest unrated ones.
    pub live: Vec<WatchedGame>,
    /// The public reviews with people in them: the most people first.
    pub reviewing: Vec<WatchedReview>,
    /// The games finished lately, the latest first: those played to an end. Games called off, or
    /// interrupted by a restart, aren't among them; a deploy would otherwise fill the list.
    pub finished: Vec<FinishedGame>,
}

/// A game being played, as Watch shows it: its board as it stands.
#[derive(Serialize, TS)]
#[ts(export)]
pub struct WatchedGame {
    #[ts(type = "number")]
    pub id: i64,
    pub black: PlayerName,
    pub white: PlayerName,
    pub size: i32,
    /// How many moves have been played.
    pub played: usize,
    pub position: ShownPosition,
    /// The last move, if there's been one, for the page to mark.
    pub last: Option<Move>,
    /// While two passes have stopped play to mark dead stones, the stones marked so far, as
    /// indices into `position`'s stones: see `rooms::marking`. Empty otherwise.
    pub dead: Vec<usize>,
    /// A rated game's ratings, as they stood when it began.
    pub ratings: Option<GameRatings>,
}

/// A review going on, as Watch shows it: the board where its leader is. The page works that out
/// from the tree, which only browsers read.
#[derive(Serialize, TS)]
#[ts(export)]
pub struct WatchedReview {
    pub review: String,
    pub title: String,
    /// The game it goes over, and its record: None for a review of a tree alone.
    #[ts(type = "number | null")]
    pub game: Option<i64>,
    pub record: Option<GameRecord>,
    /// The tree, as SGF: None while it's the game's own moves.
    pub tree: Option<String>,
    /// Where the leader is, or last was.
    pub at: NodePath,
    pub here: Here,
}

/// A board as it stands, in the shape the rules door in the browser takes it
/// (client/src/lib/board/rules.ts), for the page to work out its land from.
#[derive(Clone, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct ShownPosition {
    pub radius: f64,
    pub komi: f64,
    pub stones: Vec<ShownStone>,
    pub to_move: Side,
    pub passes: u32,
}

#[derive(Clone, Serialize, TS)]
#[ts(export)]
pub struct ShownStone {
    pub x: f64,
    pub y: f64,
    pub c: Side,
}

impl ShownPosition {
    /// A copy of what the rules' position holds that a page needs to draw it.
    pub fn of(position: &rules::Position) -> Self {
        Self {
            radius: position.radius(),
            komi: position.komi(),
            stones: position
                .stones()
                .iter()
                .map(|stone| ShownStone {
                    x: stone.x,
                    y: stone.y,
                    c: Side::from(stone.color),
                })
                .collect(),
            to_move: Side::from(position.to_move()),
            passes: position.consecutive_passes(),
        }
    }
}

/// A game finished lately, with its board as it ended.
#[derive(Serialize, TS)]
#[ts(export)]
pub struct FinishedGame {
    #[ts(type = "number")]
    pub id: i64,
    pub black: PlayerName,
    pub white: PlayerName,
    pub size: i32,
    pub result: GameResult,
    pub position: ShownPosition,
    /// The last move, for the page to mark.
    pub last: Option<Move>,
    /// The stones its players agreed were dead, as indices into `position`'s stones: see
    /// `GameRecord::dead`.
    pub dead: Vec<usize>,
    /// A rated game's ratings, as they stood when it began.
    pub ratings: Option<GameRatings>,
}

/// What Watch shows of a finished game: its board as it ended, its last move, the stones its
/// players agreed were dead, and its ratings.
#[derive(Clone)]
pub struct Ended {
    pub position: ShownPosition,
    pub last: Option<Move>,
    pub dead: Vec<usize>,
    pub ratings: Option<GameRatings>,
}

/// The finished games' boards Watch has worked out, by game, kept to those it last listed.
#[derive(Clone, Default)]
pub struct FinishedBoards(Arc<Mutex<HashMap<i64, Ended>>>);

impl FinishedBoards {
    /// A game's board, if it's kept.
    fn get(&self, id: i64) -> Option<Ended> {
        let boards = self.0.lock().expect("no panic while holding it");
        boards.get(&id).cloned()
    }

    /// Keeps these boards, and no others.
    fn keep_only(&self, boards: HashMap<i64, Ended>) {
        *self.0.lock().expect("no panic while holding it") = boards;
    }
}

async fn watch(State(app): State<App>) -> ApiResult<Json<Watching>> {
    let mut live = app.rooms.live().await;
    live.sort_by(|a, b| strength(b).total_cmp(&strength(a)).then(b.id.cmp(&a.id)));
    live.truncate(SHOWN);
    let mut reviewing = app.reviews.watched().await;
    reviewing.sort_by_key(|review| std::cmp::Reverse(review.here.people.len()));
    reviewing.truncate(SHOWN);
    let finished = finished_lately(&app).await.map_err(internal)?;
    Ok(Json(Watching {
        live,
        reviewing,
        finished,
    }))
}

/// How strong a game is, to put the strongest first: its players' average rating, or nothing
/// for an unrated one.
fn strength(game: &WatchedGame) -> f64 {
    game.ratings.map_or(f64::NEG_INFINITY, |ratings| {
        (ratings.black.before.rating + ratings.white.before.rating) / 2.0
    })
}

/// The games played to an end in the last `LATELY_HOURS`, the latest first: those with a move, as
/// a game that ended before one has no board to show.
async fn finished_lately(app: &App) -> sqlx::Result<Vec<FinishedGame>> {
    #[derive(sqlx::FromRow)]
    struct Row {
        id: i64,
        size: i32,
        black: String,
        black_guest: bool,
        white: String,
        white_guest: bool,
        ended_by: String,
        winner: Option<String>,
        margin: Option<f64>,
    }
    let rows: Vec<Row> = sqlx::query_as(
        "select game.id, game.size,
                black.name as black, black.guest as black_guest,
                white.name as white, white.guest as white_guest,
                game.ended_by, game.winner, game.margin
         from game
         join player_shown black on black.id = game.black
         join player_shown white on white.id = game.white
         where game.ended > now() - make_interval(hours => $1)
           and game.ended_by not in ('aborted', 'interrupted')
           and exists (select from move where move.game = game.id)
         order by game.ended desc
         limit $2",
    )
    .bind(LATELY_HOURS)
    .bind(i64::try_from(SHOWN).expect("a page is small"))
    .fetch_all(&app.db)
    .await?;
    let mut finished = Vec::with_capacity(rows.len());
    let mut boards = HashMap::with_capacity(rows.len());
    for row in rows {
        let ended = match app.finished_boards.get(row.id) {
            Some(ended) => ended,
            None => match app.rooms.ended(&app.db, row.id).await? {
                Some(ended) => ended,
                None => continue,
            },
        };
        boards.insert(row.id, ended.clone());
        let result =
            GameResult::from_columns(Some(&row.ended_by), row.winner.as_deref(), row.margin);
        if let Some(result) = result {
            finished.push(FinishedGame {
                id: row.id,
                size: row.size,
                black: PlayerName {
                    name: row.black,
                    guest: row.black_guest,
                },
                white: PlayerName {
                    name: row.white,
                    guest: row.white_guest,
                },
                result,
                position: ended.position,
                last: ended.last,
                dead: ended.dead,
                ratings: ended.ratings,
            });
        }
    }
    app.finished_boards.keep_only(boards);
    Ok(finished)
}
