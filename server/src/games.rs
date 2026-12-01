//! Games as the database keeps them: two players, a board size, komi and clock, the moves in
//! order, and a result once the game ends; and a finished game's record, for reviewing it.
//! Nothing here referees; `rooms` does, with the rules.

use std::time::Duration;

use axum::extract::{Path, State};
use axum::routing::get;
use axum::{Json, Router};
use rules::Color;
use serde::{Deserialize, Serialize};
use sqlx::{PgExecutor, PgPool};
use ts_rs::TS;

use crate::App;
use crate::auth::Player;
use crate::errors::{ApiError, ApiResult, internal};
use crate::random;
use crate::wire::PlayerName;

pub fn routes() -> Router<App> {
    Router::new().route("/games/{id}", get(record))
}

/// A finished game as a review opens it: who played, on what board, every move, and how it ended.
#[derive(Serialize, TS)]
#[ts(export)]
pub struct GameRecord {
    pub black: PlayerName,
    pub white: PlayerName,
    pub size: i32,
    pub radius: f64,
    pub komi: f64,
    pub moves: Vec<Move>,
    pub result: GameResult,
}

/// A finished game's record, for the analysis board. A game still being played has none yet, so
/// nobody can go over it there while it's on.
async fn record(State(db): State<PgPool>, Path(id): Path<i64>) -> ApiResult<Json<GameRecord>> {
    let game = load(&db, id)
        .await
        .map_err(internal)?
        .ok_or(ApiError::NoSuchGame)?;
    let result = game.result.ok_or(ApiError::GameNotOver)?;
    Ok(Json(GameRecord {
        black: game.black.shown(),
        white: game.white.shown(),
        size: game.size,
        radius: radius(game.size),
        komi: game.komi,
        moves: game.moves.iter().map(|saved| saved.chosen).collect(),
        result,
    }))
}

/// The board sizes a game can have: stones across the board.
pub const SIZES: [i32; 3] = [9, 13, 19];

/// The stone radius on a board `size` stones across. The rules measure in a unit square.
pub fn radius(size: i32) -> f64 {
    1.0 / (2.0 * f64::from(size))
}

/// White's compensation, as a share of the board: 28 r², rounded to a whole percent (9% on
/// size 9, 4% on 13, 2% on 19). `komiForSize` in client/src/lib/board/load.ts is the same rule,
/// for games played in the browser.
pub fn komi(size: i32) -> f64 {
    let r = radius(size);
    (2800.0 * r * r).round() / 100.0
}

/// A Fischer clock: each side starts with `base`, and gains `increment` with every move it makes.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Clock {
    pub base: Duration,
    pub increment: Duration,
}

impl Clock {
    /// Every game's clock, for as long as there's no choosing one: ten minutes, and ten seconds
    /// a move.
    pub const STANDARD: Clock = Clock {
        base: Duration::from_secs(10 * 60),
        increment: Duration::from_secs(10),
    };
}

/// Something each side has one of.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct BySide<T> {
    pub black: T,
    pub white: T,
}

impl<T: Copy> BySide<T> {
    pub fn of(&self, side: Side) -> T {
        match side {
            Side::B => self.black,
            Side::W => self.white,
        }
    }

    pub fn set(&mut self, side: Side, value: T) {
        match side {
            Side::B => self.black = value,
            Side::W => self.white = value,
        }
    }
}

/// Each side's time left.
pub type TimeLeft = BySide<Duration>;

/// A side of the board, written "B" or "W" in the database and on the wire.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub enum Side {
    B,
    W,
}

impl Side {
    pub fn other(self) -> Self {
        match self {
            Side::B => Side::W,
            Side::W => Side::B,
        }
    }

    fn as_str(self) -> &'static str {
        match self {
            Side::B => "B",
            Side::W => "W",
        }
    }

    pub fn parse(text: &str) -> Option<Self> {
        match text {
            "B" => Some(Side::B),
            "W" => Some(Side::W),
            _ => None,
        }
    }
}

/// The side a player asks for, written "B", "W", or "random" for either, in the database and on
/// the wire.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub enum ColorChoice {
    B,
    W,
    #[serde(rename = "random")]
    Random,
}

impl ColorChoice {
    /// Whether two players' choices can meet in one game: unless both asked for the same side.
    pub fn fits(self, other: Self) -> bool {
        !matches!(
            (self, other),
            (ColorChoice::B, ColorChoice::B) | (ColorChoice::W, ColorChoice::W)
        )
    }

    /// The side this choice comes to: the one chosen, or for either, one drawn at random.
    pub fn side(self) -> Result<Side, getrandom::Error> {
        Ok(match self {
            ColorChoice::B => Side::B,
            ColorChoice::W => Side::W,
            ColorChoice::Random if random::coin()? => Side::B,
            ColorChoice::Random => Side::W,
        })
    }

    pub fn as_str(self) -> &'static str {
        match self {
            ColorChoice::B => "B",
            ColorChoice::W => "W",
            ColorChoice::Random => "random",
        }
    }

    pub fn parse(text: &str) -> Option<Self> {
        match text {
            "B" => Some(ColorChoice::B),
            "W" => Some(ColorChoice::W),
            "random" => Some(ColorChoice::Random),
            _ => None,
        }
    }
}

impl From<Color> for Side {
    fn from(color: Color) -> Self {
        match color {
            Color::Black => Side::B,
            Color::White => Side::W,
        }
    }
}

/// A move as the browser sends it and the database keeps it. Coordinates are where the stone's
/// center goes, already snapped to a legal point by the browser; the rules check, not move, it.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Move {
    Place { x: f64, y: f64 },
    Pass,
}

/// How a game ended.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "lowercase")]
pub enum EndedBy {
    /// Two passes in a row, so the board was scored.
    Passes,
    Resignation,
    /// The server restarted while it was being played.
    Interrupted,
    /// Called off: a side didn't make its first move in time.
    Aborted,
    /// A side's clock ran out.
    Time,
    /// A side left the game, and the other claimed the win.
    Abandonment,
}

impl EndedBy {
    fn as_str(self) -> &'static str {
        match self {
            EndedBy::Passes => "passes",
            EndedBy::Resignation => "resignation",
            EndedBy::Interrupted => "interrupted",
            EndedBy::Aborted => "aborted",
            EndedBy::Time => "time",
            EndedBy::Abandonment => "abandonment",
        }
    }

    pub fn parse(text: &str) -> Option<Self> {
        match text {
            "passes" => Some(EndedBy::Passes),
            "resignation" => Some(EndedBy::Resignation),
            "interrupted" => Some(EndedBy::Interrupted),
            "aborted" => Some(EndedBy::Aborted),
            "time" => Some(EndedBy::Time),
            "abandonment" => Some(EndedBy::Abandonment),
            _ => None,
        }
    }
}

#[derive(Clone, Debug, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct GameResult {
    pub ended_by: EndedBy,
    /// None for a tie, or a game interrupted or aborted.
    pub winner: Option<Side>,
    /// How far ahead the winner was, komi included, when the board was scored.
    pub margin: Option<f64>,
}

impl GameResult {
    /// A result as a game's row keeps it, in `ended_by`, `winner` and `margin`: None while the game
    /// goes on.
    pub fn from_columns(
        ended_by: Option<&str>,
        winner: Option<&str>,
        margin: Option<f64>,
    ) -> Option<Self> {
        Some(GameResult {
            ended_by: EndedBy::parse(ended_by?)?,
            winner: winner.and_then(Side::parse),
            margin,
        })
    }
}

#[derive(Clone)]
pub struct Game {
    pub id: i64,
    pub black: Player,
    pub white: Player,
    pub size: i32,
    pub komi: f64,
    pub clock: Clock,
    pub moves: Vec<SavedMove>,
    pub result: Option<GameResult>,
    /// Each side's time left when the game ended. None while it goes on, and for a game a
    /// restart interrupted.
    pub stopped: Option<TimeLeft>,
}

/// A move as it's kept: the move, the fingerprint of the position it led to, which replaying the
/// game later is checked against, and how long its player had left once it was played.
#[derive(Clone, Debug, PartialEq)]
pub struct SavedMove {
    pub chosen: Move,
    pub fingerprint: String,
    /// Increment included.
    pub left: Duration,
}

impl Game {
    /// Which side `player` plays here, if they play at all.
    pub fn side_of(&self, player: Option<i64>) -> Option<Side> {
        match player {
            Some(id) if id == self.black.id => Some(Side::B),
            Some(id) if id == self.white.id => Some(Side::W),
            _ => None,
        }
    }
}

/// Makes a new game, with this size's komi.
pub async fn create(
    db: impl PgExecutor<'_>,
    black: i64,
    white: i64,
    size: i32,
    clock: Clock,
) -> sqlx::Result<i64> {
    sqlx::query_scalar(
        "insert into game (black, white, size, komi, base_ms, increment_ms)
         values ($1, $2, $3, $4, $5, $6) returning id",
    )
    .bind(black)
    .bind(white)
    .bind(size)
    .bind(komi(size))
    .bind(millis(clock.base))
    .bind(millis(clock.increment))
    .fetch_one(db)
    .await
}

/// How each of these games stands: None while it's being played, or how it ended.
pub async fn endings(db: &PgPool, games: &[i64]) -> sqlx::Result<Vec<(i64, Option<EndedBy>)>> {
    if games.is_empty() {
        return Ok(Vec::new());
    }
    let rows: Vec<(i64, Option<String>)> =
        sqlx::query_as("select id, ended_by from game where id = any($1)")
            .bind(games)
            .fetch_all(db)
            .await?;
    Ok(rows
        .into_iter()
        .map(|(game, ended_by)| (game, ended_by.as_deref().and_then(EndedBy::parse)))
        .collect())
}

/// The game with this id and every move played in it, or None when there's no such game.
pub async fn load(db: &PgPool, id: i64) -> sqlx::Result<Option<Game>> {
    #[derive(sqlx::FromRow)]
    struct Row {
        size: i32,
        komi: f64,
        base_ms: i32,
        increment_ms: i32,
        ended_by: Option<String>,
        winner: Option<String>,
        margin: Option<f64>,
        black_left_ms: Option<i32>,
        white_left_ms: Option<i32>,
        black_id: i64,
        black_name: String,
        black_guest: bool,
        white_id: i64,
        white_name: String,
        white_guest: bool,
    }
    let row: Option<Row> = sqlx::query_as(
        "select game.size, game.komi, game.base_ms, game.increment_ms,
                game.ended_by, game.winner, game.margin, game.black_left_ms, game.white_left_ms,
                black.id as black_id, black.name as black_name, black.guest as black_guest,
                white.id as white_id, white.name as white_name, white.guest as white_guest
         from game
         join player_shown black on black.id = game.black
         join player_shown white on white.id = game.white
         where game.id = $1",
    )
    .bind(id)
    .fetch_optional(db)
    .await?;
    let Some(row) = row else {
        return Ok(None);
    };

    let saved: Vec<(Option<f64>, Option<f64>, String, i32)> = sqlx::query_as(
        "select x, y, fingerprint, left_ms from move where game = $1 order by number",
    )
    .bind(id)
    .fetch_all(db)
    .await?;
    let moves = saved
        .into_iter()
        .map(|(x, y, fingerprint, left_ms)| SavedMove {
            chosen: match (x, y) {
                (Some(x), Some(y)) => Move::Place { x, y },
                _ => Move::Pass,
            },
            fingerprint,
            left: duration(left_ms),
        })
        .collect();

    let result =
        GameResult::from_columns(row.ended_by.as_deref(), row.winner.as_deref(), row.margin);

    Ok(Some(Game {
        id,
        black: Player {
            id: row.black_id,
            name: row.black_name,
            guest: row.black_guest,
        },
        white: Player {
            id: row.white_id,
            name: row.white_name,
            guest: row.white_guest,
        },
        size: row.size,
        komi: row.komi,
        clock: Clock {
            base: duration(row.base_ms),
            increment: duration(row.increment_ms),
        },
        moves,
        result,
        stopped: row
            .black_left_ms
            .zip(row.white_left_ms)
            .map(|(black, white)| TimeLeft {
                black: duration(black),
                white: duration(white),
            }),
    }))
}

/// Saves move `number` of a game, and when the move ended it, the game's result and its clocks
/// as they stopped, together.
pub async fn record_move(
    db: &PgPool,
    game: i64,
    number: usize,
    saved: &SavedMove,
    ended: Option<(&GameResult, TimeLeft)>,
) -> sqlx::Result<()> {
    let (x, y) = match saved.chosen {
        Move::Place { x, y } => (Some(x), Some(y)),
        Move::Pass => (None, None),
    };
    let mut tx = db.begin().await?;
    sqlx::query(
        "insert into move (game, number, x, y, fingerprint, left_ms)
         values ($1, $2, $3, $4, $5, $6)",
    )
    .bind(game)
    .bind(i32::try_from(number).expect("a game has far fewer moves than i32::MAX"))
    .bind(x)
    .bind(y)
    .bind(&saved.fingerprint)
    .bind(millis(saved.left))
    .execute(&mut *tx)
    .await?;
    if let Some((result, stopped)) = ended {
        record_result(&mut *tx, game, result, stopped).await?;
    }
    tx.commit().await
}

/// Ends a game with this result, its clocks stopped with this much left.
pub async fn record_result(
    db: impl PgExecutor<'_>,
    game: i64,
    result: &GameResult,
    stopped: TimeLeft,
) -> sqlx::Result<()> {
    sqlx::query(
        "update game set ended = now(), ended_by = $2, winner = $3, margin = $4,
                         black_left_ms = $5, white_left_ms = $6
         where id = $1 and ended is null",
    )
    .bind(game)
    .bind(result.ended_by.as_str())
    .bind(result.winner.map(Side::as_str))
    .bind(result.margin)
    .bind(millis(stopped.black))
    .bind(millis(stopped.white))
    .execute(db)
    .await?;
    Ok(())
}

/// A duration as the database keeps it: whole milliseconds. A clock holds far fewer than
/// `i32::MAX`, which is over three weeks.
fn millis(duration: Duration) -> i32 {
    i32::try_from(duration.as_millis()).expect("a clock holds less than three weeks")
}

/// A duration the database kept, in milliseconds. Never negative: the table checks.
fn duration(millis: i32) -> Duration {
    Duration::from_millis(u64::try_from(millis).unwrap_or(0))
}

/// Ends every game still being played as interrupted. Run at startup: whoever was playing lost
/// their connection when the server stopped, and games don't carry over a restart.
pub async fn interrupt_unfinished(db: &PgPool) -> sqlx::Result<u64> {
    let done =
        sqlx::query("update game set ended = now(), ended_by = 'interrupted' where ended is null")
            .execute(db)
            .await?;
    Ok(done.rows_affected())
}

#[cfg(test)]
mod tests {
    use super::{SIZES, komi};

    #[test]
    fn komi_is_a_whole_percent_of_the_board() {
        let komis: Vec<f64> = SIZES.iter().map(|&size| komi(size)).collect();
        assert_eq!(komis, [0.09, 0.04, 0.02]);
    }
}
