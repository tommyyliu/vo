//! Games as the database keeps them: two players, a board size, komi and clock, the moves in
//! order, and a result once the game ends; and a finished game's record, for reviewing it.
//! Nothing here referees; `rooms` does, with the rules.

use std::ops::RangeInclusive;
use std::time::Duration;

use axum::extract::{Path, State};
use axum::routing::get;
use axum::{Json, Router};
use rules::Color;
use serde::{Deserialize, Serialize};
use sqlx::{Acquire, PgConnection, PgPool, Postgres};
use ts_rs::TS;

use crate::App;
use crate::auth::Player;
use crate::errors::{ApiError, ApiResult, internal};
use crate::random;
use crate::ratings::{self, GameRatings};
use crate::wire::PlayerName;

pub fn routes() -> Router<App> {
    Router::new().route("/games/{id}", get(record))
}

/// A finished game as a review opens it: who played, on what board, every move, and how it ended.
#[derive(Clone, Serialize, TS)]
#[ts(export)]
pub struct GameRecord {
    pub black: PlayerName,
    pub white: PlayerName,
    pub size: i32,
    pub radius: f64,
    pub komi: f64,
    pub moves: Vec<Move>,
    pub result: GameResult,
    /// The stones its players agreed were dead, as indices into the stones of the position its
    /// moves leave: empty unless two passes ended it and they marked some.
    pub dead: Vec<usize>,
    /// A rated game's ratings, before it and after.
    pub ratings: Option<GameRatings>,
}

/// A finished game's record, for the analysis board. A game still being played has none yet, so
/// nobody can go over it there while it's on.
async fn record(State(db): State<PgPool>, Path(id): Path<i64>) -> ApiResult<Json<GameRecord>> {
    let game = load(&db, id)
        .await
        .map_err(internal)?
        .ok_or(ApiError::NoSuchGame)?;
    Ok(Json(GameRecord::of(&game).ok_or(ApiError::GameNotOver)?))
}

impl GameRecord {
    /// A game's record, once it's over.
    pub fn of(game: &Game) -> Option<Self> {
        Some(GameRecord {
            black: game.black.shown(),
            white: game.white.shown(),
            size: game.size,
            radius: radius(game.size),
            komi: game.komi,
            moves: game.moves.iter().map(|saved| saved.chosen).collect(),
            result: game.result.clone()?,
            dead: game.dead.clone(),
            ratings: game.ratings,
        })
    }
}

/// The board sizes a game can have: stones across the board. Any whole size from 9 to 19, the
/// sizes the rating model was made for (ratings/MODEL.md).
pub const SIZES: RangeInclusive<i32> = 9..=19;

/// The size every way of playing starts at, and the one most games are played at, so that
/// whoever's around finds a game like theirs. Any other is a custom size.
pub const STANDARD_SIZE: i32 = 12;

/// The sizes ratings are kept at and ranked at, on the ladder and on profiles: one for now, the
/// standard size, while there are few enough players for one ladder. A game at any size moves a
/// player's ratings at all of them (ratings/MODEL.md), so more can be added at any time: the
/// server rates every game again when it starts with a list other than the one kept
/// (store::outdated). Only these sizes are rated (lobby.rs).
pub const LADDER_SIZES: [i32; 1] = [STANDARD_SIZE];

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

/// Black and White, drawn at random between two players: komi makes either side as good.
pub fn draw_sides(one: i64, other: i64) -> Result<(i64, i64), getrandom::Error> {
    Ok(if random::coin()? {
        (one, other)
    } else {
        (other, one)
    })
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

    /// Whether a game that ended this way was played to an end: one that was won, lost or tied
    /// over the board. Only these are rated.
    pub fn played_out(self) -> bool {
        !matches!(self, EndedBy::Interrupted | EndedBy::Aborted)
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
    /// Whether each side has made a first move (`STARTING_MOVE`). Until then the clocks don't run,
    /// and a side slow to make its first move calls the game off. Once started, a game stays
    /// started, even if a move is taken back.
    pub started: bool,
    pub result: Option<GameResult>,
    /// The stones its players agreed were dead, once two passes and their agreement ended it:
    /// indices into the stones of the position its moves leave. Empty otherwise.
    pub dead: Vec<usize>,
    /// Each side's time left when the game ended. None while it goes on, and for a game a
    /// restart interrupted.
    pub stopped: Option<TimeLeft>,
    /// Whether it's rated: both players have accounts, and chose a rated game.
    pub rated: bool,
    /// A rated game's ratings: before it, kept as it was made, and after too once it's rated.
    /// One aborted or interrupted keeps only its before.
    pub ratings: Option<GameRatings>,
    /// Whether it began from a link rather than a search, or is a rematch of one that did.
    pub by_link: bool,
}

/// The move that starts a game: the second, once each side has made a first move.
pub const STARTING_MOVE: usize = 2;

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

/// Makes a new game, with this size's komi. A rated one, which must be between two accounts, is
/// made with both players' ratings before it. `by_link` is whether it begins from a link rather
/// than a search.
pub async fn create(
    db: impl Acquire<'_, Database = Postgres>,
    black: i64,
    white: i64,
    size: i32,
    clock: Clock,
    rated: bool,
    by_link: bool,
) -> sqlx::Result<i64> {
    let mut tx = db.begin().await?;
    let game: i64 = sqlx::query_scalar(
        "insert into game (black, white, size, komi, base_ms, increment_ms, rated, by_link)
         values ($1, $2, $3, $4, $5, $6, $7, $8)
         returning id",
    )
    .bind(black)
    .bind(white)
    .bind(size)
    .bind(komi(size))
    .bind(millis(clock.base))
    .bind(millis(clock.increment))
    .bind(rated)
    .bind(by_link)
    .fetch_one(&mut *tx)
    .await?;
    if rated {
        let point = ratings::GamePoint::of(size, clock);
        let before = ratings::store::before(&mut tx, black, white, point).await?;
        sqlx::query("update game set ratings = $2 where id = $1")
            .bind(game)
            .bind(sqlx::types::Json(before))
            .execute(&mut *tx)
            .await?;
    }
    tx.commit().await?;
    Ok(game)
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
        dead: Option<Vec<i32>>,
        black_left_ms: Option<i32>,
        white_left_ms: Option<i32>,
        started: bool,
        rated: bool,
        ratings: Option<sqlx::types::Json<GameRatings>>,
        by_link: bool,
        black_id: i64,
        black_name: String,
        black_guest: bool,
        white_id: i64,
        white_name: String,
        white_guest: bool,
    }
    let row: Option<Row> = sqlx::query_as(
        "select game.size, game.komi, game.base_ms, game.increment_ms,
                game.ended_by, game.winner, game.margin, game.dead, game.black_left_ms, game.white_left_ms,
                game.started is not null as started, game.rated, game.ratings, game.by_link,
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
        started: row.started,
        result,
        dead: row
            .dead
            .unwrap_or_default()
            .into_iter()
            .filter_map(|stone| usize::try_from(stone).ok())
            .collect(),
        stopped: row
            .black_left_ms
            .zip(row.white_left_ms)
            .map(|(black, white)| TimeLeft {
                black: duration(black),
                white: duration(white),
            }),
        rated: row.rated,
        ratings: row.ratings.map(|kept| kept.0),
        by_link: row.by_link,
    }))
}

/// Saves move `number` of a game, with when the game started if this move started it. No move
/// ends a game by itself: two passes start the marking of dead stones (`rooms::marking`).
pub async fn record_move(
    db: &PgPool,
    game: &Game,
    number: usize,
    saved: &SavedMove,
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
    .bind(game.id)
    .bind(number_column(number))
    .bind(x)
    .bind(y)
    .bind(&saved.fingerprint)
    .bind(millis(saved.left))
    .execute(&mut *tx)
    .await?;
    if number == STARTING_MOVE {
        // Played again after it was taken back, it leaves the game started when it first was.
        sqlx::query("update game set started = now() where id = $1 and started is null")
            .bind(game.id)
            .execute(&mut *tx)
            .await?;
    }
    tx.commit().await?;
    Ok(())
}

/// A move's number as the database keeps it.
fn number_column(number: usize) -> i32 {
    i32::try_from(number).expect("a game has far fewer moves than i32::MAX")
}

/// Deletes a game's moves from `number` on, the last ones, taken back. A game they started stays
/// started.
pub async fn take_back(db: &PgPool, game: &Game, number: usize) -> sqlx::Result<()> {
    sqlx::query("delete from move where game = $1 and number >= $2")
        .bind(game.id)
        .bind(number_column(number))
        .execute(db)
        .await?;
    Ok(())
}

/// Ends a game with this result, its clocks stopped with this much left, and the stones its
/// players agreed were dead, rating it if it's rated. Answers a rated game's ratings.
pub async fn record_result(
    db: &PgPool,
    game: &Game,
    result: &GameResult,
    stopped: TimeLeft,
    dead: &[usize],
) -> sqlx::Result<Option<GameRatings>> {
    let mut tx = db.begin().await?;
    let ratings = end(&mut tx, game, result, stopped, dead).await?;
    tx.commit().await?;
    Ok(ratings)
}

/// Ends a game within a transaction, and rates it if it's rated and was played to an end. A game
/// already ended is left as it was, and isn't rated again.
async fn end(
    tx: &mut PgConnection,
    game: &Game,
    result: &GameResult,
    stopped: TimeLeft,
    dead: &[usize],
) -> sqlx::Result<Option<GameRatings>> {
    // Null when none were, as for a game that ended another way.
    let dead: Option<Vec<i32>> =
        (!dead.is_empty()).then(|| dead.iter().map(|&stone| number_column(stone)).collect());
    let ended = sqlx::query(
        "update game set ended = now(), ended_by = $2, winner = $3, margin = $4,
                         black_left_ms = $5, white_left_ms = $6,
                         dead = $7
         where id = $1 and ended is null",
    )
    .bind(game.id)
    .bind(result.ended_by.as_str())
    .bind(result.winner.map(Side::as_str))
    .bind(result.margin)
    .bind(millis(stopped.black))
    .bind(millis(stopped.white))
    .bind(dead)
    .execute(&mut *tx)
    .await?;
    if ended.rows_affected() == 0 || !game.rated || !result.ended_by.played_out() {
        return Ok(None);
    }
    ratings::store::rate_game(tx, game, result).await.map(Some)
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
    use super::{LADDER_SIZES, SIZES, STANDARD_SIZE, draw_sides, komi};

    /// Writes the sizes for the client, beside the wire types ts-rs writes (.cargo/config.toml), so
    /// the client's sizes are these and nothing keeps two copies in step.
    #[test]
    fn writes_the_sizes_for_the_client() {
        let list = |sizes: &[i32]| {
            sizes
                .iter()
                .map(i32::to_string)
                .collect::<Vec<_>>()
                .join(", ")
        };
        let text = format!(
            "// The server's board sizes, written by `cargo test` from server/src/games.rs: edit them there.\n\n\
             /** The smallest board a game can have. Any whole size from it to the largest will do. */\n\
             export const SMALLEST = {};\n\
             /** The largest board a game can have. */\n\
             export const LARGEST = {};\n\
             /** The size every way of playing starts at, and most games are played at: any other is custom. */\n\
             export const STANDARD_SIZE = {};\n\
             /** The sizes ratings are kept and ranked at: only games at these are rated. */\n\
             export const LADDER_SIZES: readonly number[] = [{}];\n",
            SIZES.start(),
            SIZES.end(),
            STANDARD_SIZE,
            list(&LADDER_SIZES),
        );
        let dir = std::env::var("TS_RS_EXPORT_DIR")
            .expect("TS_RS_EXPORT_DIR is set in .cargo/config.toml");
        std::fs::write(std::path::Path::new(&dir).join("sizes.ts"), text).unwrap();
    }

    #[test]
    fn komi_is_a_whole_percent_of_the_board() {
        let komis: Vec<f64> = [9, 11, 12, 13, 19].into_iter().map(komi).collect();
        assert_eq!(komis, [0.09, 0.06, 0.05, 0.04, 0.02]);
    }

    #[test]
    fn sides_are_drawn_either_way() {
        let draws: Vec<(i64, i64)> = (0..64).map(|_| draw_sides(1, 2).unwrap()).collect();
        assert!(draws.iter().all(|&draw| draw == (1, 2) || draw == (2, 1)));
        // Each way is drawn about half the time: never in 64 draws is a chance of 1 in 2⁶³.
        assert!(draws.contains(&(1, 2)) && draws.contains(&(2, 1)));
    }
}
