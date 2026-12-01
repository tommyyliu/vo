//! Challenges: an invitation to a game, sent to a friend as a link. A challenge stays open until
//! someone else accepts it, which starts the game, or its maker cancels it. It can be accepted
//! only while its maker has its page open, waiting (see `lobby`). Making or accepting one needs
//! a player: a page makes its browser a guest first when nobody is signed in there (see `auth`).

use axum::extract::{Path, State};
use axum::http::{HeaderMap, StatusCode};
use axum::routing::{get, post};
use axum::{Json, Router};
use serde::{Deserialize, Serialize};
use sqlx::{PgExecutor, PgPool, Postgres, Transaction};

use crate::App;
use crate::auth::{self, Player};
use crate::errors::{ApiError, ApiResult, internal};
use crate::games;
use crate::random;
use crate::rooms;
use crate::wire::PlayerName;

pub fn routes() -> Router<App> {
    Router::new()
        .route("/challenges", post(make))
        .route("/challenges/{id}", get(show))
        .route("/challenges/{id}/accept", post(accept_route))
        .route("/challenges/{id}/cancel", post(cancel))
}

/// The side the challenger takes, written "random", "B" or "W".
#[derive(Clone, Copy, Serialize, Deserialize)]
enum ColorChoice {
    #[serde(rename = "random")]
    Random,
    B,
    W,
}

impl ColorChoice {
    fn as_str(self) -> &'static str {
        match self {
            ColorChoice::Random => "random",
            ColorChoice::B => "B",
            ColorChoice::W => "W",
        }
    }

    fn parse(text: &str) -> Option<Self> {
        match text {
            "random" => Some(ColorChoice::Random),
            "B" => Some(ColorChoice::B),
            "W" => Some(ColorChoice::W),
            _ => None,
        }
    }
}

/// A challenge as the database keeps it.
#[derive(sqlx::FromRow)]
struct Challenge {
    challenger: i64,
    challenger_name: String,
    challenger_guest: bool,
    size: i32,
    color: String,
    cancelled: bool,
    /// The game it became, once accepted.
    game: Option<i64>,
}

impl Challenge {
    /// The challenge with this id, locked until the transaction ends when `lock` is set.
    async fn find(db: impl PgExecutor<'_>, id: &str, lock: bool) -> sqlx::Result<Option<Self>> {
        let select = "select challenge.challenger, player.name as challenger_name,
                             not exists (select 1 from identity
                                         where identity.player = player.id) as challenger_guest,
                             challenge.size, challenge.color,
                             challenge.cancelled is not null as cancelled, challenge.game
                      from challenge join player on player.id = challenge.challenger
                      where challenge.id = $1";
        let query = if lock {
            format!("{select} for update of challenge")
        } else {
            select.to_owned()
        };
        // Built only from the text above, never from input, so there's nothing to inject.
        sqlx::query_as(sqlx::AssertSqlSafe(query))
            .bind(id)
            .fetch_optional(db)
            .await
    }

    fn color(&self) -> ApiResult<ColorChoice> {
        ColorChoice::parse(&self.color).ok_or_else(|| internal("a stored color is unknown"))
    }
}

#[derive(Deserialize)]
struct NewChallenge {
    size: i32,
    color: ColorChoice,
}

#[derive(Serialize)]
struct Made {
    id: String,
}

#[derive(Serialize)]
#[serde(rename_all = "lowercase")]
enum Status {
    Open,
    Accepted,
    Cancelled,
}

/// A challenge, as its page shows it.
#[derive(Serialize)]
struct Shown {
    id: String,
    challenger: PlayerName,
    size: i32,
    color: ColorChoice,
    status: Status,
    /// The game it became, once accepted.
    game: Option<i64>,
    /// Whether the request came from the challenger.
    yours: bool,
}

#[derive(Serialize)]
struct Accepted {
    game: i64,
}

/// Makes a challenge to send as a link, and answers with its id, which goes in the link.
async fn make(
    State(app): State<App>,
    headers: HeaderMap,
    Json(body): Json<NewChallenge>,
) -> ApiResult<(StatusCode, Json<Made>)> {
    check_size(body.size)?;
    let player = auth::require_player(&app.db, &headers).await?;
    let id = insert(&app.db, player.id, body.size, body.color).await?;
    Ok((StatusCode::CREATED, Json(Made { id })))
}

async fn show(
    State(app): State<App>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> ApiResult<Json<Shown>> {
    let challenge = Challenge::find(&app.db, &id, false)
        .await
        .map_err(internal)?
        .ok_or(ApiError::NoSuchChallenge)?;
    let viewer = auth::signed_in(&app.db, &headers).await.map_err(internal)?;
    let status = match (challenge.game, challenge.cancelled) {
        (Some(_), _) => Status::Accepted,
        (None, true) => Status::Cancelled,
        (None, false) => Status::Open,
    };
    Ok(Json(Shown {
        id,
        color: challenge.color()?,
        challenger: PlayerName {
            name: challenge.challenger_name,
            guest: challenge.challenger_guest,
        },
        size: challenge.size,
        status,
        game: challenge.game,
        yours: viewer.is_some_and(|viewer| viewer.id == challenge.challenger),
    }))
}

/// Accepts a challenge, through the lobby, which knows whether its maker is waiting and tells
/// their page when the game begins.
async fn accept_route(
    State(app): State<App>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> ApiResult<Json<Accepted>> {
    let player = auth::require_player(&app.db, &headers).await?;
    let game = app.lobby.accept_link(&app, &player, &id).await?;
    Ok(Json(Accepted { game }))
}

/// What accepting a challenge did.
pub enum Acceptance {
    /// This player had accepted it already: the game it started then.
    Again(i64),
    /// It started this game just now.
    Started(i64),
}

/// Accepts a challenge for `player`, starting its game, if `maker_waiting` says its maker has
/// its page open. Accepting it again finds the game it already started, waiting or not.
pub async fn accept(
    app: &App,
    player: &Player,
    id: &str,
    maker_waiting: bool,
) -> ApiResult<Acceptance> {
    let mut tx = app.db.begin().await.map_err(internal)?;
    // Locked, so two people accepting at once can't both start a game.
    let challenge = Challenge::find(&mut *tx, id, true)
        .await
        .map_err(internal)?
        .ok_or(ApiError::NoSuchChallenge)?;

    if let Some(game) = challenge.game {
        // Pressing Accept twice, or after a reload, finds the game it already started.
        let already_playing: bool =
            sqlx::query_scalar("select $2 in (black, white) from game where id = $1")
                .bind(game)
                .bind(player.id)
                .fetch_one(&mut *tx)
                .await
                .map_err(internal)?;
        return if already_playing {
            Ok(Acceptance::Again(game))
        } else {
            Err(ApiError::AcceptedByOther)
        };
    }
    if challenge.cancelled {
        return Err(ApiError::Cancelled);
    }
    if player.id == challenge.challenger {
        return Err(ApiError::OwnChallenge);
    }
    if !maker_waiting {
        return Err(ApiError::NotWaiting);
    }

    let game = begin_game(app, tx, id, &challenge, player.id).await?;
    Ok(Acceptance::Started(game))
}

/// Cancels an open challenge. Only its maker can.
async fn cancel(
    State(app): State<App>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> ApiResult<StatusCode> {
    let player = auth::require_player(&app.db, &headers).await?;
    let cancelled = sqlx::query(
        "update challenge set cancelled = now()
         where id = $1 and challenger = $2 and game is null and cancelled is null",
    )
    .bind(&id)
    .bind(player.id)
    .execute(&app.db)
    .await
    .map_err(internal)?;
    if cancelled.rows_affected() == 0 {
        return Err(ApiError::NotCancellable);
    }
    Ok(StatusCode::NO_CONTENT)
}

/// What a link is to the player whose page waits on it.
pub enum LinkState {
    /// Theirs, and open: their page offers it.
    Open,
    /// Theirs, and accepted, starting this game.
    Accepted(i64),
    /// Cancelled, missing, or not theirs: nothing for their page to wait on.
    Ended,
}

/// What a link is to `player`, whose page for it has just connected.
pub async fn link_state(db: &PgPool, id: &str, player: i64) -> sqlx::Result<LinkState> {
    let Some(challenge) = Challenge::find(db, id, false).await? else {
        return Ok(LinkState::Ended);
    };
    if challenge.challenger != player {
        return Ok(LinkState::Ended);
    }
    Ok(match (challenge.game, challenge.cancelled) {
        (Some(game), _) => LinkState::Accepted(game),
        (None, false) => LinkState::Open,
        (None, true) => LinkState::Ended,
    })
}

/// Starts the game a challenge was waiting for, `player` taking the side the challenger left.
/// The challenge must be open and locked by `tx`, which this commits.
async fn begin_game(
    app: &App,
    mut tx: Transaction<'_, Postgres>,
    id: &str,
    challenge: &Challenge,
    player: i64,
) -> ApiResult<i64> {
    let challenger_plays_black = match challenge.color()? {
        ColorChoice::B => true,
        ColorChoice::W => false,
        ColorChoice::Random => random::coin().map_err(internal)?,
    };
    let (black, white) = if challenger_plays_black {
        (challenge.challenger, player)
    } else {
        (player, challenge.challenger)
    };
    let game = games::create(&mut *tx, black, white, challenge.size)
        .await
        .map_err(internal)?;
    sqlx::query("update challenge set game = $2 where id = $1")
        .bind(id)
        .bind(game)
        .execute(&mut *tx)
        .await
        .map_err(internal)?;
    tx.commit().await.map_err(internal)?;
    rooms::expect_first_moves(app, game).await;
    Ok(game)
}

/// Saves a new challenge, and answers its id.
async fn insert(db: &PgPool, player: i64, size: i32, color: ColorChoice) -> ApiResult<String> {
    // 48 random bits: nobody finds a challenge they weren't sent.
    let id = random::hex(6).map_err(internal)?;
    sqlx::query("insert into challenge (id, challenger, size, color) values ($1, $2, $3, $4)")
        .bind(&id)
        .bind(player)
        .bind(size)
        .bind(color.as_str())
        .execute(db)
        .await
        .map_err(internal)?;
    Ok(id)
}

/// Refuses a board size games can't have.
fn check_size(size: i32) -> ApiResult<()> {
    if games::SIZES.contains(&size) {
        Ok(())
    } else {
        Err(ApiError::BadSize)
    }
}
