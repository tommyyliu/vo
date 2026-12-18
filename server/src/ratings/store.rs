//! Ratings kept in the database: each player's belief about their strength (`player.strength`),
//! their rating at each of the ladder's sizes, read off it (`rating`), and each rated game's ratings
//! before and after (`game.ratings`). See MODEL.md, "What's stored".

use std::collections::HashMap;
use std::fmt;

use sqlx::types::Json;
use sqlx::{PgConnection, PgExecutor, PgPool};

use super::{
    Belief, Estimate, GamePoint, GameRatings, MODEL, Moment, SideRating, days_settled, rate,
};
use crate::games::{Clock, Game, GameResult, LADDER_SIZES, Side};
use crate::wire::PlayerName;

/// Now, by the database's clock, which keeps every other time in it. Within a transaction it's
/// when the transaction began, so a game is rated at the very moment its `ended` says, which is
/// when rating every game again (`rerate`) rates it.
async fn now(db: impl PgExecutor<'_>) -> sqlx::Result<Moment> {
    sqlx::query_scalar("select extract(epoch from now())::float8")
        .fetch_one(db)
        .await
        .map(Moment)
}

/// A player's belief kept in another model than this server's, which it can't read. The server
/// rates every game again as it starts, so only a server running beside one with another model,
/// as while one replaces the other, comes across it.
#[derive(Debug)]
struct OtherModel {
    player: i64,
    model: u32,
}

impl fmt::Display for OtherModel {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let Self { player, model } = self;
        write!(
            f,
            "player {player}'s rating is in model {model}, not {MODEL}"
        )
    }
}

impl std::error::Error for OtherModel {}

fn point_of(game: &Game) -> GamePoint {
    GamePoint::of(game.size, game.clock)
}

/// How a game came out for Black: 1 a win, ½ a tie, 0 a loss.
fn black_score(result: &GameResult) -> f64 {
    match result.winner {
        Some(Side::B) => 1.0,
        Some(Side::W) => 0.0,
        None => 0.5,
    }
}

/// A player's belief, as kept, or a new player's as of `now`; locked until the transaction ends
/// when `lock` is set.
async fn belief(
    conn: &mut PgConnection,
    player: i64,
    lock: bool,
    now: Moment,
) -> sqlx::Result<Belief> {
    let sql = if lock {
        "select strength from player where id = $1 for update"
    } else {
        "select strength from player where id = $1"
    };
    let kept: Option<Json<Belief>> = sqlx::query_scalar(sql).bind(player).fetch_one(conn).await?;
    match kept {
        None => Ok(Belief::new(now)),
        Some(Json(belief)) if belief.model == MODEL => Ok(belief),
        Some(Json(belief)) => Err(sqlx::Error::Decode(Box::new(OtherModel {
            player,
            model: belief.model,
        }))),
    }
}

/// Both sides' ratings at a game's point, as they stand now: kept on a rated game as it's made,
/// for its page to show while it's played.
pub async fn before(
    conn: &mut PgConnection,
    black: i64,
    white: i64,
    point: GamePoint,
) -> sqlx::Result<GameRatings> {
    let now = now(&mut *conn).await?;
    let side = |belief: Belief| SideRating {
        before: belief.estimate(point, now),
        after: None,
    };
    Ok(GameRatings {
        black: side(belief(conn, black, false, now).await?),
        white: side(belief(conn, white, false, now).await?),
    })
}

/// Rates a game played to an end, within the transaction that saves its result: both players'
/// beliefs taught by it, their ratings read off again, and the game's before and after kept.
/// Before is as the players stand as it ends: what it was rated from. It's the before kept as the
/// game was made unless a player finished another rated game meanwhile.
pub async fn rate_game(
    conn: &mut PgConnection,
    game: &Game,
    result: &GameResult,
) -> sqlx::Result<GameRatings> {
    let (now, point) = (now(&mut *conn).await?, point_of(game));
    // Both are locked lowest id first, so two games ending at once can't each wait on the other.
    let (black, white) = if game.black.id < game.white.id {
        let black = belief(conn, game.black.id, true, now).await?;
        (black, belief(conn, game.white.id, true, now).await?)
    } else {
        let white = belief(conn, game.white.id, true, now).await?;
        (belief(conn, game.black.id, true, now).await?, white)
    };
    let (black_after, white_after) = rate(&black, &white, point, black_score(result), now);
    let ratings = GameRatings {
        black: SideRating {
            before: black.estimate(point, now),
            after: Some(black_after.estimate(point, now)),
        },
        white: SideRating {
            before: white.estimate(point, now),
            after: Some(white_after.estimate(point, now)),
        },
    };
    keep(conn, game.black.id, &black_after).await?;
    keep(conn, game.white.id, &white_after).await?;
    sqlx::query("update game set ratings = $2 where id = $1")
        .bind(game.id)
        .bind(Json(ratings))
        .execute(conn)
        .await?;
    Ok(ratings)
}

/// Keeps a player's belief, and their rating at each of the ladder's sizes, read off it.
async fn keep(conn: &mut PgConnection, player: i64, belief: &Belief) -> sqlx::Result<()> {
    sqlx::query("update player set strength = $2 where id = $1")
        .bind(player)
        .bind(Json(belief))
        .execute(&mut *conn)
        .await?;
    for size in LADDER_SIZES {
        let (rating, variance) = belief.read(GamePoint::of(size, Clock::STANDARD));
        let settled_until =
            days_settled(variance, belief.level_variance()).map(|days| belief.at.plus_days(days));
        sqlx::query(
            "insert into rating (player, size, rating, variance, level_variance, at, settled_until)
             values ($1, $2, $3, $4, $5, to_timestamp($6), to_timestamp($7))
             on conflict (player, size) do update
             set rating = excluded.rating, variance = excluded.variance,
                 level_variance = excluded.level_variance, at = excluded.at,
                 settled_until = excluded.settled_until",
        )
        .bind(player)
        .bind(size)
        .bind(rating)
        .bind(variance)
        .bind(belief.level_variance())
        .bind(belief.at.0)
        .bind(settled_until.map(|until| until.0))
        .execute(&mut *conn)
        .await?;
    }
    Ok(())
}

/// A rating as kept in `rating`, as of now.
#[derive(sqlx::FromRow)]
struct Kept {
    rating: f64,
    variance: f64,
    level_variance: f64,
    /// Days since it was kept.
    days: f64,
}

impl Kept {
    fn now(&self) -> Estimate {
        Estimate::as_of(self.rating, self.variance, self.level_variance, self.days)
    }
}

/// A player's rating at each of the ladder's sizes, as of now. Where they've never been
/// rated, they're where everyone starts.
pub async fn at_each_size(db: &PgPool, player: i64) -> sqlx::Result<Vec<(i32, Estimate)>> {
    let kept: Vec<(i32, f64, f64, f64, f64)> = sqlx::query_as(
        "select size, rating, variance, level_variance,
                extract(epoch from now() - at)::float8 / 86400
         from rating where player = $1",
    )
    .bind(player)
    .fetch_all(db)
    .await?;
    let new = Belief::new(now(db).await?);
    Ok(LADDER_SIZES
        .iter()
        .map(|&size| {
            let estimate = kept
                .iter()
                .find(|row| row.0 == size)
                .map(|&(_, rating, variance, level_variance, days)| {
                    Kept {
                        rating,
                        variance,
                        level_variance,
                        days,
                    }
                    .now()
                })
                .unwrap_or_else(|| new.estimate(GamePoint::of(size, Clock::STANDARD), new.at));
            (size, estimate)
        })
        .collect())
}

/// Where a player stands on the ladder at each size they're on it, 1 for the strongest, ranked
/// as `ladder` ranks.
pub async fn places(db: &PgPool, player: i64) -> sqlx::Result<Vec<(i32, i64)>> {
    sqlx::query_as(
        "select mine.size,
                1 + (select count(*)
                     from rating other join player_shown on player_shown.id = other.player
                     where other.size = mine.size and other.settled_until >= now()
                       and other.rating > mine.rating)
         from rating mine
         where mine.player = $1 and mine.settled_until >= now()",
    )
    .bind(player)
    .fetch_all(db)
    .await
}

/// The players whose rating at a size is settled, strongest first, at most `limit` of them, and
/// how many there are in all.
pub async fn ladder(
    db: &PgPool,
    size: i32,
    limit: i64,
) -> sqlx::Result<(Vec<(PlayerName, Estimate)>, i64)> {
    #[derive(sqlx::FromRow)]
    struct Row {
        name: String,
        guest: bool,
        #[sqlx(flatten)]
        kept: Kept,
        /// How many are on the ladder, the same on every row: counted before the limit.
        count: i64,
    }
    let rows: Vec<Row> = sqlx::query_as(
        "select player.name, player.guest, rating.rating, rating.variance, rating.level_variance,
                extract(epoch from now() - rating.at)::float8 / 86400 as days,
                count(*) over () as count
         from rating join player_shown player on player.id = rating.player
         where rating.size = $1 and rating.settled_until >= now()
         order by rating.rating desc
         limit $2",
    )
    .bind(size)
    .bind(limit)
    .fetch_all(db)
    .await?;
    let count = rows.first().map_or(0, |row| row.count);
    let players = rows
        .into_iter()
        .map(|row| {
            (
                PlayerName {
                    name: row.name,
                    guest: row.guest,
                },
                row.kept.now(),
            )
        })
        .collect();
    Ok((players, count))
}

/// One rated game that has ended, as rating it again needs it.
#[derive(Clone, Copy, Debug)]
pub struct Ended {
    pub game: i64,
    pub black: i64,
    pub white: i64,
    pub point: GamePoint,
    /// How it came out for Black, for a game played to an end. None for one aborted or
    /// interrupted: it isn't rated, and keeps only its ratings before.
    pub black_score: Option<f64>,
    /// When it ended.
    pub at: Moment,
}

/// Rates games again from scratch, in the order given: everyone new until their first, each
/// game's ratings as it ended. Answers each game's ratings, and everyone's beliefs after the last.
pub fn replay(games: &[Ended]) -> (Vec<(i64, GameRatings)>, HashMap<i64, Belief>) {
    let mut beliefs: HashMap<i64, Belief> = HashMap::new();
    let mut ratings = Vec::with_capacity(games.len());
    for game in games {
        let standing = |player| {
            beliefs
                .get(&player)
                .cloned()
                .unwrap_or_else(|| Belief::new(game.at))
        };
        let (black, white) = (standing(game.black), standing(game.white));
        let Some(black_score) = game.black_score else {
            let side = |before: &Belief| SideRating {
                before: before.estimate(game.point, game.at),
                after: None,
            };
            let unrated = GameRatings {
                black: side(&black),
                white: side(&white),
            };
            ratings.push((game.game, unrated));
            continue;
        };
        let (black_after, white_after) = rate(&black, &white, game.point, black_score, game.at);
        let side = |before: &Belief, after: &Belief| SideRating {
            before: before.estimate(game.point, game.at),
            after: Some(after.estimate(game.point, game.at)),
        };
        ratings.push((
            game.game,
            GameRatings {
                black: side(&black, &black_after),
                white: side(&white, &white_after),
            },
        ));
        beliefs.insert(game.black, black_after);
        beliefs.insert(game.white, white_after);
    }
    (ratings, beliefs)
}

/// Whether every game must be rated again before a rated game can be made or end: after a change
/// to the model, or to LADDER_SIZES.
pub async fn outdated(db: &PgPool) -> sqlx::Result<bool> {
    Ok(model_changed(db).await? || ladder_changed(db).await?)
}

/// Whether anyone's belief is kept in a model other than this one.
async fn model_changed(db: &PgPool) -> sqlx::Result<bool> {
    sqlx::query_scalar("select exists (select 1 from player where (strength->>'model')::int <> $1)")
        .bind(i64::from(MODEL))
        .fetch_one(db)
        .await
}

/// Whether the ratings kept aren't the ladder's: some at a size off it, or someone rated who has
/// none kept at a size on it. Each rated player has one at each of the ladder's sizes (`keep`), so
/// they're the ladder's exactly when there are that many and every one is at one of its sizes.
async fn ladder_changed(db: &PgPool) -> sqlx::Result<bool> {
    let off_ladder: bool =
        sqlx::query_scalar("select exists (select 1 from rating where size <> all($1))")
            .bind(&LADDER_SIZES[..])
            .fetch_one(db)
            .await?;
    let (kept, rated): (i64, i64) = sqlx::query_as(
        "select (select count(*) from rating), (select count(*) from player where strength is not null)",
    )
    .fetch_one(db)
    .await?;
    Ok(off_ladder || kept != rated * LADDER_SIZES.len() as i64)
}

/// Rates every rated game again, in the order they ended, from everyone new: after a change to
/// the model or its constants. Answers how many rated games there are. Only once every game has
/// ended, and before any can start: one made or ended meanwhile would be rated in the old model.
pub async fn rerate(db: &PgPool) -> sqlx::Result<usize> {
    #[derive(sqlx::FromRow)]
    struct Row {
        id: i64,
        black: i64,
        white: i64,
        size: i32,
        base_ms: i32,
        increment_ms: i32,
        ended_by: String,
        winner: Option<String>,
        margin: Option<f64>,
        at: f64,
    }
    let mut tx = db.begin().await?;
    let rows: Vec<Row> = sqlx::query_as(
        "select id, black, white, size, base_ms, increment_ms, ended_by, winner, margin,
                extract(epoch from ended)::float8 as at
         from game where rated and ended is not null
         order by ended, id",
    )
    .fetch_all(&mut *tx)
    .await?;
    let games: Vec<Ended> = rows
        .into_iter()
        .filter_map(|row| {
            let result =
                GameResult::from_columns(Some(&row.ended_by), row.winner.as_deref(), row.margin)?;
            let clock = Clock {
                base: std::time::Duration::from_millis(u64::try_from(row.base_ms).ok()?),
                increment: std::time::Duration::from_millis(u64::try_from(row.increment_ms).ok()?),
            };
            Some(Ended {
                game: row.id,
                black: row.black,
                white: row.white,
                point: GamePoint::of(row.size, clock),
                black_score: result.ended_by.played_out().then(|| black_score(&result)),
                at: Moment(row.at),
            })
        })
        .collect();
    let (ratings, beliefs) = replay(&games);

    sqlx::query("update player set strength = null")
        .execute(&mut *tx)
        .await?;
    sqlx::query("delete from rating").execute(&mut *tx).await?;
    sqlx::query("update game set ratings = null")
        .execute(&mut *tx)
        .await?;
    for (game, ratings) in &ratings {
        sqlx::query("update game set ratings = $2 where id = $1")
            .bind(game)
            .bind(Json(ratings))
            .execute(&mut *tx)
            .await?;
    }
    for (player, belief) in &beliefs {
        keep(&mut tx, *player, belief).await?;
    }
    tx.commit().await?;
    Ok(ratings.len())
}

#[cfg(test)]
mod tests {
    use super::{Ended, replay};
    use crate::ratings::{GamePoint, Moment, START};

    const AT_13: GamePoint = GamePoint { x: 0.0, y: -0.09 };

    /// Game `game`, `game` minutes on, with Black scoring this, or None when it was aborted.
    fn ended(game: i64, black: i64, white: i64, black_score: Option<f64>) -> Ended {
        Ended {
            game,
            black,
            white,
            point: AT_13,
            black_score,
            at: Moment(1_800_000_000.0 + game as f64 * 60.0),
        }
    }

    fn played(game: i64, black: i64, white: i64, black_score: f64) -> Ended {
        ended(game, black, white, Some(black_score))
    }

    #[test]
    fn an_aborted_game_keeps_its_ratings_before_and_moves_nobody() {
        let (ratings, _) = replay(&[
            played(1, 10, 20, 1.0),
            ended(2, 10, 20, None),
            played(3, 10, 20, 1.0),
        ]);
        let (first, aborted, third) = (ratings[0].1, ratings[1].1, ratings[2].1);
        assert_eq!(
            aborted.black.before.rating,
            first.black.after.unwrap().rating
        );
        assert!(aborted.black.after.is_none() && aborted.white.after.is_none());
        assert_eq!(third.black.before.rating, first.black.after.unwrap().rating);
    }

    #[test]
    fn replaying_rates_each_game_from_where_its_players_stood() {
        let (ratings, beliefs) = replay(&[played(1, 10, 20, 1.0), played(2, 20, 30, 0.0)]);
        let first = ratings[0].1;
        assert_eq!(first.black.before.rating, START, "everyone starts new");
        assert!(first.black.after.unwrap().rating > START);
        // Player 20 carries on from the first game: a minute later, a hair less sure.
        let (carried, then) = (ratings[1].1.black.before, first.white.after.unwrap());
        assert_eq!(carried.rating, then.rating);
        assert!(carried.deviation > then.deviation && carried.deviation - then.deviation < 0.01);
        assert_eq!(beliefs.len(), 3);
    }
}
