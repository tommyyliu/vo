//! Reviews: a finished game gone over, together or alone, and kept. A review has a host, who
//! started it and keeps order, a title, and a tree of moves, lines and notes, which is SGF: browsers
//! write it and read it, with the rules, and the server only keeps it. Until anything is done to
//! it, the tree is the game's own moves, as played, and none is kept.
//!
//! Anyone with a name can start one, a guest too. It starts on a finished game's page: Review there
//! goes to the review of the game going on, if there is one, or else to the player's own, taking
//! everyone at the game along (`rooms`). A review can also be started from another one's board
//! (`room`), and a private one from a game's page: only its host can open it, and it can be made
//! public or unlisted. Both open by link, and neither goes private.
//!
//! Everyone with a shared review open is in its room (`room`). One of them leads: their moves and
//! notes are the review's, and viewers can follow or explore (`company`). What's said
//! there carries on from the game's chat (`remarks`).
//!
//! This file is the reviews as the database keeps them.

mod company;
pub mod remarks;
pub mod room;

use std::collections::HashSet;

use axum::extract::State;
use axum::http::{HeaderMap, StatusCode};
use axum::routing::post;
use axum::{Json, Router};
use serde::{Deserialize, Serialize};
use sqlx::PgPool;
use ts_rs::TS;

use crate::App;
use crate::auth::{self, Player};
use crate::errors::{ApiError, ApiResult, internal};
use crate::games::Game;
use crate::random;
use crate::wire::{NodePath, ReviewRefusal};

pub fn routes() -> Router<App> {
    Router::new().route("/reviews", post(save_as_review))
}

/// A tree to keep as a review of its own, with no game: an SGF file's, moves tried on an empty
/// board, or a game played on one device or against the bot, as the browser writes it.
#[derive(Deserialize, TS)]
#[ts(export)]
pub struct TreeToReview {
    pub title: String,
    /// The tree, as SGF.
    pub tree: String,
    /// Where it opens.
    pub at: NodePath,
}

#[derive(Serialize, TS)]
#[ts(export)]
pub struct SavedReview {
    /// Its key: it's at /review/<key>.
    pub review: String,
}

/// Keeps a tree as a review of the player's own, private, so only they can open it until they
/// share it, and answers its key. The server doesn't read the tree, as for any review: the
/// browser that opens it does, with the rules.
async fn save_as_review(
    State(app): State<App>,
    headers: HeaderMap,
    Json(body): Json<TreeToReview>,
) -> ApiResult<(StatusCode, Json<SavedReview>)> {
    let player = auth::require_player(&app.db, &headers).await?;
    let title = checked_title(&body.title).map_err(|_| ApiError::BadTitle)?;
    let tree = body.tree.trim();
    if !tree.starts_with('(') || tree.len() > LARGEST_TREE {
        return Err(ApiError::BadTree);
    }
    let new = NewReview {
        game: None,
        host: player.id,
        title,
        public: false,
        unlisted: false,
        tree: Some(tree),
        at: &body.at,
    };
    let review = create(&app.db, new).await.map_err(internal)?;
    Ok((StatusCode::CREATED, Json(SavedReview { review })))
}

/// The most a tree may hold, in bytes: 256 KiB, some 6,000 moves, ten times what even a long game
/// gone over closely comes to. Whoever leads sends all of it to everyone after each change.
pub const LARGEST_TREE: usize = 1 << 18;
/// The longest a title may be, in characters.
const LONGEST_TITLE: usize = 80;

/// A review as the database keeps it.
#[derive(Clone)]
pub struct Review {
    pub id: i64,
    /// Its address: /review/<key>.
    pub key: String,
    /// The game it goes over: None for a review of a tree alone, such as an SGF file's.
    pub game: Option<i64>,
    pub host: Player,
    pub title: String,
    pub public: bool,
    pub unlisted: bool,
    /// The tree as SGF, or None while it's the game's own moves as played.
    pub tree: Option<String>,
    /// Where its leader last was.
    pub at: NodePath,
}

/// A review as a profile lists it.
#[derive(Serialize, TS, sqlx::FromRow)]
#[ts(export)]
pub struct ReviewSummary {
    pub review: String,
    pub title: String,
    /// Its game, and the game's size: None for a review of a tree alone.
    #[ts(type = "number | null")]
    pub game: Option<i64>,
    pub size: Option<i32>,
    pub public: bool,
    /// When it last changed: milliseconds since 1970.
    #[ts(type = "number")]
    pub changed: i64,
    pub unlisted: bool,
}

/// A review's first title: who played its game.
pub fn first_title(game: &Game) -> String {
    format!("{} vs {}", game.black.name, game.white.name)
}

/// A title as it's kept, without the space around it, if it may be one: 1 to `LONGEST_TITLE`
/// characters.
pub fn checked_title(title: &str) -> Result<&str, ReviewRefusal> {
    let title = title.trim();
    if title.is_empty() || title.chars().count() > LONGEST_TITLE {
        return Err(ReviewRefusal::BadTitle);
    }
    Ok(title)
}

/// A path as the database keeps it.
fn column(path: &NodePath) -> Vec<i32> {
    path.0
        .iter()
        .map(|&step| i32::try_from(step).expect("a node has far fewer children than i32::MAX"))
        .collect()
}

/// A path from the database.
fn from_column(steps: Vec<i32>) -> NodePath {
    NodePath(
        steps
            .into_iter()
            .map(|step| u32::try_from(step).unwrap_or_default())
            .collect(),
    )
}

#[derive(sqlx::FromRow)]
struct Row {
    id: i64,
    key: String,
    game: Option<i64>,
    host_id: i64,
    host_name: String,
    host_guest: bool,
    title: String,
    public: bool,
    unlisted: bool,
    tree: Option<String>,
    at: Vec<i32>,
}

impl From<Row> for Review {
    fn from(row: Row) -> Self {
        Review {
            id: row.id,
            key: row.key,
            game: row.game,
            host: Player {
                id: row.host_id,
                name: row.host_name,
                guest: row.host_guest,
            },
            title: row.title,
            public: row.public,
            unlisted: row.unlisted,
            tree: row.tree,
            at: from_column(row.at),
        }
    }
}

/// The review with this key.
pub async fn load(db: &PgPool, key: &str) -> sqlx::Result<Option<Review>> {
    let row: Option<Row> = sqlx::query_as(
        "select review.id, review.key, review.game, host.id as host_id, host.name as host_name,
                host.guest as host_guest, review.title, review.public, review.unlisted, review.tree, review.at
         from review join player_shown host on host.id = review.host
         where review.key = $1",
    )
    .bind(key)
    .fetch_optional(db)
    .await?;
    Ok(row.map(Review::from))
}

/// The key of `host`'s latest changed review of `game` that's public or private (never unlisted), if they have one.
pub async fn latest_of(
    db: &PgPool,
    game: i64,
    host: i64,
    public: bool,
) -> sqlx::Result<Option<String>> {
    sqlx::query_scalar(
        "select key from review where game = $1 and host = $2 and public = $3 and not unlisted
         order by changed desc limit 1",
    )
    .bind(game)
    .bind(host)
    .bind(public)
    .fetch_optional(db)
    .await
}

/// What a new review starts as.
pub struct NewReview<'a> {
    /// None for a review of a tree alone, which then must have one.
    pub game: Option<i64>,
    pub host: i64,
    pub title: &'a str,
    pub public: bool,
    pub unlisted: bool,
    /// None for the game's own moves.
    pub tree: Option<&'a str>,
    pub at: &'a NodePath,
}

/// Why a review couldn't be made: the database, or no randomness for its key.
pub type NotMade = Box<dyn std::error::Error + Send + Sync>;

/// Makes a new review, and answers its key.
pub async fn create(db: &PgPool, new: NewReview<'_>) -> Result<String, NotMade> {
    // An unlisted review can be opened by anyone who knows the key.
    let key = random::hex(16)?;
    sqlx::query(
        "insert into review (key, game, host, title, public, tree, at, unlisted)
         values ($1, $2, $3, $4, $5, $6, $7, $8)",
    )
    .bind(&key)
    .bind(new.game)
    .bind(new.host)
    .bind(new.title)
    .bind(new.public)
    .bind(new.tree)
    .bind(column(new.at))
    .bind(new.unlisted)
    .execute(db)
    .await?;
    Ok(key)
}

/// Keeps a review's tree, and where its leader is in it.
pub async fn save_tree(db: &PgPool, review: i64, tree: &str, at: &NodePath) -> sqlx::Result<()> {
    sqlx::query("update review set tree = $2, at = $3, changed = now() where id = $1")
        .bind(review)
        .bind(tree)
        .bind(column(at))
        .execute(db)
        .await?;
    Ok(())
}

/// Keeps where a review's leader last was, as its room empties.
pub async fn save_at(db: &PgPool, review: i64, at: &NodePath) -> sqlx::Result<()> {
    sqlx::query("update review set at = $2 where id = $1")
        .bind(review)
        .bind(column(at))
        .execute(db)
        .await?;
    Ok(())
}

pub async fn rename(db: &PgPool, review: i64, title: &str) -> sqlx::Result<()> {
    sqlx::query("update review set title = $2, changed = now() where id = $1")
        .bind(review)
        .bind(title)
        .execute(db)
        .await?;
    Ok(())
}

pub async fn share(db: &PgPool, review: i64, listed: bool) -> sqlx::Result<()> {
    sqlx::query("update review set public = $2, unlisted = not $2, changed = now() where id = $1")
        .bind(review)
        .bind(listed)
        .execute(db)
        .await?;
    Ok(())
}

/// Deletes a review, and its chat with it.
pub async fn delete(db: &PgPool, review: i64) -> sqlx::Result<()> {
    sqlx::query("delete from review where id = $1")
        .bind(review)
        .execute(db)
        .await?;
    Ok(())
}

/// Who's been removed from a review.
pub async fn removed(db: &PgPool, review: i64) -> sqlx::Result<HashSet<i64>> {
    let players: Vec<i64> =
        sqlx::query_scalar("select player from review_removed where review = $1")
            .bind(review)
            .fetch_all(db)
            .await?;
    Ok(players.into_iter().collect())
}

/// Removes `player` from a review, for good.
pub async fn remove(db: &PgPool, review: i64, player: i64) -> sqlx::Result<()> {
    sqlx::query(
        "insert into review_removed (review, player) values ($1, $2) on conflict do nothing",
    )
    .bind(review)
    .bind(player)
    .execute(db)
    .await?;
    Ok(())
}

/// The reviews `host` started, the latest changed first: their private ones too when `private`.
pub async fn hosted_by(db: &PgPool, host: i64, private: bool) -> sqlx::Result<Vec<ReviewSummary>> {
    sqlx::query_as(
        "select review.key as review, review.title, review.game, game.size, review.public, review.unlisted,
                (extract(epoch from review.changed) * 1000)::bigint as changed
         from review left join game on game.id = review.game
         where review.host = $1 and (review.public or $2)
         order by review.changed desc
         limit 100",
    )
    .bind(host)
    .bind(private)
    .fetch_all(db)
    .await
}

#[cfg(test)]
mod tests {
    use super::{LONGEST_TITLE, checked_title};
    use crate::wire::ReviewRefusal;

    #[test]
    fn a_title_says_something_and_not_too_much() {
        assert_eq!(
            checked_title("  Corner fight at 19 "),
            Ok("Corner fight at 19")
        );
        assert_eq!(checked_title("  "), Err(ReviewRefusal::BadTitle));
        let longest = "é".repeat(LONGEST_TITLE);
        assert_eq!(checked_title(&longest), Ok(longest.as_str()));
        assert_eq!(
            checked_title(&format!("{longest}!")),
            Err(ReviewRefusal::BadTitle)
        );
    }
}
