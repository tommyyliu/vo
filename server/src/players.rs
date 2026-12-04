//! A player in public: their profile, guest or account. It shows who they are, their record at
//! each size, the games they're playing now, the reviews they started, and their finished games,
//! newest first, a page at a time. Their private reviews are listed to them alone.

use std::collections::BTreeMap;

use axum::extract::{Path, Query, State};
use axum::http::HeaderMap;
use axum::routing::get;
use axum::{Json, Router};
use serde::{Deserialize, Serialize};
use sqlx::PgPool;
use ts_rs::TS;

use crate::reviews::{self, ReviewSummary};
use crate::{App, auth};
use crate::errors::{ApiError, ApiResult, internal};
use crate::games::{EndedBy, GameResult, Side};
use crate::ratings::{Estimate, GameRatings, store};
use crate::wire::PlayerName;

pub fn routes() -> Router<App> {
    Router::new().route("/players/{name}", get(profile))
}

/// Finished games sent at a time.
const PAGE: usize = 30;

#[derive(Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct Profile {
    pub player: PlayerName,
    /// When they first played, or signed up: milliseconds since 1970.
    #[ts(type = "number")]
    pub joined: i64,
    /// An account's rating at each of the ladder's sizes, smallest first. A guest has none.
    pub ratings: Vec<SizeRating>,
    /// Their wins, losses and ties at each size they've finished a game at, smallest first.
    pub record: Vec<SizeRecord>,
    /// The games they're playing now.
    pub playing: Vec<GameSummary>,
    /// The reviews they started, the latest changed first: the private ones only to themselves.
    pub reviews: Vec<ReviewSummary>,
    /// Finished games, newest first: the first page, or the one before the game asked for.
    pub games: Vec<GameSummary>,
    /// How many finished games they have in all.
    #[ts(type = "number")]
    pub finished: i64,
    /// Whether they have finished games older than these.
    pub more: bool,
}

/// A player's rating at one size, at the clock every game has now.
#[derive(Serialize, TS)]
#[ts(export)]
pub struct SizeRating {
    pub size: i32,
    pub rating: Estimate,
    /// Where they stand on the ladder at this size: None when they aren't on it.
    #[ts(type = "number | null")]
    pub place: Option<i64>,
}

/// A player's results at one size. Only games played to an end count: an interrupted or
/// called-off game was never won or lost.
#[derive(Debug, PartialEq, Serialize, TS)]
#[ts(export)]
pub struct SizeRecord {
    pub size: i32,
    pub won: u32,
    pub lost: u32,
    pub tied: u32,
}

/// One of a player's games, as their profile lists it.
#[derive(Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct GameSummary {
    #[ts(type = "number")]
    pub id: i64,
    pub size: i32,
    /// The side the player played.
    pub side: Side,
    pub opponent: PlayerName,
    /// The opponent's rating as the game began, if it was rated.
    pub opponent_rating: Option<Estimate>,
    /// Milliseconds since 1970.
    #[ts(type = "number")]
    pub started: i64,
    /// None while it's being played.
    pub result: Option<GameResult>,
}

#[derive(Deserialize)]
struct Page {
    /// Send the finished games older than this one.
    before: Option<i64>,
}

/// The profile of the player with this name, whatever its case.
async fn profile(
    State(db): State<PgPool>,
    Path(name): Path<String>,
    Query(page): Query<Page>,
    headers: HeaderMap,
) -> ApiResult<Json<Profile>> {
    let found: Option<(i64, String, bool, i64)> = sqlx::query_as(
        "select id, name, guest, (extract(epoch from created) * 1000)::bigint
         from player_shown where lower(name) = lower($1)",
    )
    .bind(&name)
    .fetch_optional(&db)
    .await
    .map_err(internal)?;
    let (id, name, guest, joined) = found.ok_or(ApiError::NoSuchPlayer)?;

    let playing = games_of(&db, id, Listed::Playing, None, PAGE)
        .await
        .map_err(internal)?;
    let viewer = auth::signed_in(&db, &headers).await.map_err(internal)?;
    let theirs = viewer.is_some_and(|viewer| viewer.id == id);
    let reviews = reviews::hosted_by(&db, id, theirs)
        .await
        .map_err(internal)?;
    // One more than a page, to know whether there's another.
    let mut games = games_of(&db, id, Listed::Finished, page.before, PAGE + 1)
        .await
        .map_err(internal)?;
    let more = games.len() > PAGE;
    games.truncate(PAGE);

    let ratings = if guest {
        Vec::new()
    } else {
        let places = store::places(&db, id).await.map_err(internal)?;
        store::at_each_size(&db, id)
            .await
            .map_err(internal)?
            .into_iter()
            .map(|(size, rating)| SizeRating {
                size,
                rating,
                place: places
                    .iter()
                    .find(|(at, _)| *at == size)
                    .map(|&(_, place)| place),
            })
            .collect()
    };
    // Counted as `games_of` lists them: called-off games were never played.
    let finished: i64 = sqlx::query_scalar(
        "select count(*) from game
         where $1 in (black, white) and ended is not null and ended_by is distinct from 'aborted'",
    )
    .bind(id)
    .fetch_one(&db)
    .await
    .map_err(internal)?;
    Ok(Json(Profile {
        player: PlayerName { name, guest },
        joined,
        ratings,
        record: record_of(&db, id).await.map_err(internal)?,
        playing,
        reviews,
        games,
        finished,
        more,
    }))
}

/// Which of a player's games to list.
#[derive(Clone, Copy)]
enum Listed {
    Playing,
    /// Called-off games aren't listed: they were never played.
    Finished,
}

/// Up to `limit` of a player's games, newest first, each older than `before` if it's given.
async fn games_of(
    db: &PgPool,
    player: i64,
    listed: Listed,
    before: Option<i64>,
    limit: usize,
) -> sqlx::Result<Vec<GameSummary>> {
    #[derive(sqlx::FromRow)]
    struct Row {
        id: i64,
        size: i32,
        black: bool,
        started: i64,
        opponent: String,
        opponent_guest: bool,
        ended_by: Option<String>,
        winner: Option<String>,
        margin: Option<f64>,
        ratings: Option<sqlx::types::Json<GameRatings>>,
    }
    let rows: Vec<Row> = sqlx::query_as(
        "select game.id, game.size, game.black = $1 as black,
                (extract(epoch from game.created) * 1000)::bigint as started,
                opponent.name as opponent, opponent.guest as opponent_guest,
                game.ended_by, game.winner, game.margin, game.ratings
         from game
         join player_shown opponent
           on opponent.id = case when game.black = $1 then game.white else game.black end
         where $1 in (game.black, game.white)
           and (game.ended is not null) = $2
           and game.ended_by is distinct from 'aborted'
           and ($3::bigint is null or game.id < $3)
         order by game.id desc
         limit $4",
    )
    .bind(player)
    .bind(matches!(listed, Listed::Finished))
    .bind(before)
    .bind(i64::try_from(limit).expect("a page is small"))
    .fetch_all(db)
    .await?;
    Ok(rows
        .into_iter()
        .map(|row| GameSummary {
            id: row.id,
            size: row.size,
            side: if row.black { Side::B } else { Side::W },
            opponent: PlayerName {
                name: row.opponent,
                guest: row.opponent_guest,
            },
            opponent_rating: row.ratings.map(|ratings| {
                let opponent = if row.black {
                    ratings.white
                } else {
                    ratings.black
                };
                opponent.before
            }),
            started: row.started,
            result: GameResult::from_columns(
                row.ended_by.as_deref(),
                row.winner.as_deref(),
                row.margin,
            ),
        })
        .collect())
}

/// A player's record at each size, from how many of their finished games ended each way.
async fn record_of(db: &PgPool, player: i64) -> sqlx::Result<Vec<SizeRecord>> {
    let counts: Vec<(i32, bool, String, Option<String>, i64)> = sqlx::query_as(
        "select size, black = $1, ended_by, winner, count(*)
         from game
         where $1 in (black, white) and ended is not null
         group by 1, 2, 3, 4",
    )
    .bind(player)
    .fetch_all(db)
    .await?;
    Ok(tally(counts.into_iter().filter_map(
        |(size, black, ended_by, winner, count)| {
            let ended_by = EndedBy::parse(&ended_by)?;
            let side = if black { Side::B } else { Side::W };
            let winner = winner.as_deref().and_then(Side::parse);
            Some((size, side, ended_by, winner, u32::try_from(count).ok()?))
        },
    )))
}

/// The record that games ending each way make: `(size, side played, how it ended, winner, how
/// many games)`, smallest size first. A size with no game won, lost or tied isn't in it.
fn tally(counts: impl Iterator<Item = (i32, Side, EndedBy, Option<Side>, u32)>) -> Vec<SizeRecord> {
    let mut record: BTreeMap<i32, SizeRecord> = BTreeMap::new();
    for (size, side, ended_by, winner, count) in counts {
        let at = record.entry(size).or_insert(SizeRecord {
            size,
            won: 0,
            lost: 0,
            tied: 0,
        });
        match (ended_by, winner) {
            (EndedBy::Interrupted | EndedBy::Aborted, _) => {}
            (_, Some(winner)) if winner == side => at.won += count,
            (_, Some(_)) => at.lost += count,
            (_, None) => at.tied += count,
        }
    }
    record
        .into_values()
        .filter(|r| r.won + r.lost + r.tied > 0)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::{SizeRecord, tally};
    use crate::games::EndedBy::{Aborted, Interrupted, Passes, Resignation, Time};
    use crate::games::Side::{B, W};

    #[test]
    fn a_record_counts_wins_losses_and_ties_at_each_size() {
        let record = tally(
            [
                (9, B, Passes, Some(B), 3),
                (9, W, Resignation, Some(B), 2),
                (9, W, Time, Some(W), 1),
                (19, W, Passes, Some(B), 4),
                (9, B, Passes, None, 1),
                (11, B, Time, Some(B), 2),
            ]
            .into_iter(),
        );
        assert_eq!(
            record,
            [
                SizeRecord {
                    size: 9,
                    won: 4,
                    lost: 2,
                    tied: 1
                },
                SizeRecord {
                    size: 11,
                    won: 2,
                    lost: 0,
                    tied: 0
                },
                SizeRecord {
                    size: 19,
                    won: 0,
                    lost: 4,
                    tied: 0
                },
            ]
        );
    }

    #[test]
    fn games_never_played_out_count_for_nothing() {
        let record = tally([(13, B, Interrupted, None, 5), (13, W, Aborted, None, 2)].into_iter());
        assert_eq!(record, []);
    }
}
