//! Sign up, log in, log out, and who's signed in, guests included.
//!
//! Passwords are kept as argon2id hashes. A session is a random token in an HttpOnly cookie;
//! the database keeps only the token's SHA-256, so a leaked copy of it holds no live sessions.
//!
//! A guest is a player with a name drawn for them (see `names`) and no way to sign in, held only
//! by a session: lose the cookie, and the guest is gone. So nobody has to sign up to play, a page
//! makes its browser a guest (`POST /api/guest`) the first time someone there does something that
//! needs a player, such as making or accepting a challenge. Everything that needs one just
//! refuses when nobody is signed in (`require_player`).
//!
//! A forgotten password is set again by a link sent to the account's address: see `resetting`. How
//! often one address may do any of this is in `limits`.

use std::sync::LazyLock;

use argon2::Argon2;
use argon2::password_hash::{PasswordHasher, PasswordVerifier, phc::PasswordHash};
use axum::extract::State;
use axum::http::{HeaderMap, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use sqlx::{PgExecutor, PgPool};
use tokio::sync::Semaphore;

use crate::errors::{ApiError, ApiResult, internal};
use crate::limits::Address;
use crate::wire::{Me, PlayerName};
use crate::{App, confirming, names, random};

const COOKIE: &str = "vo_session";
/// The session cookie's attributes. `Secure` keeps the cookie to HTTPS, which the site always is
/// in production. A debug build leaves it off, so that a phone can play from the dev server over
/// plain HTTP on the local network: browsers treat only localhost as secure without HTTPS.
const COOKIE_ATTRIBUTES: &str = if cfg!(debug_assertions) {
    "Path=/; HttpOnly; SameSite=Lax"
} else {
    "Path=/; HttpOnly; Secure; SameSite=Lax"
};
const SESSION_DAYS: i32 = 30;

pub fn routes() -> Router<App> {
    Router::new()
        .route("/signup", post(signup))
        .route("/login", post(login))
        .route("/logout", post(logout))
        .route("/me", get(me))
        .route("/guest", post(guest))
}

#[derive(Deserialize)]
struct SignUp {
    name: String,
    email: String,
    password: String,
}

#[derive(Deserialize)]
struct LogIn {
    email: String,
    password: String,
}

/// A player, as the rest of the server knows them.
#[derive(Clone, Debug)]
pub struct Player {
    pub id: i64,
    pub name: String,
    /// Has no way to sign in: see the top of this file.
    pub guest: bool,
}

impl Player {
    /// Whether they may ask for a rated game: only an account may. A rated game is only ever
    /// between two accounts that both chose one, so a guest's games are all casual.
    pub fn may_play_rated(&self) -> bool {
        !self.guest
    }

    /// The player as others see them.
    pub fn shown(&self) -> PlayerName {
        PlayerName {
            name: self.name.clone(),
            guest: self.guest,
        }
    }
}

async fn signup(
    State(app): State<App>,
    address: Address,
    Json(body): Json<SignUp>,
) -> ApiResult<impl IntoResponse> {
    let name = body.name.trim();
    let email = body.email.trim().to_lowercase();
    if !valid_name(name) {
        return Err(ApiError::BadName);
    }
    if !valid_email(&email) {
        return Err(ApiError::BadEmail);
    }
    if !valid_password(&body.password) {
        return Err(ApiError::BadPassword);
    }

    app.limits.passwords.take(address)?;
    let hash = hash_password(body.password).await?;

    let mut tx = app.db.begin().await.map_err(internal)?;
    let player: i64 = sqlx::query_scalar("insert into player (name) values ($1) returning id")
        .bind(name)
        .fetch_one(&mut *tx)
        .await
        .map_err(|e| taken(e, ApiError::NameTaken))?;
    sqlx::query(
        "insert into identity (provider, subject, player, password) values ('email', $1, $2, $3)",
    )
    .bind(&email)
    .bind(player)
    .bind(&hash)
    .execute(&mut *tx)
    .await
    .map_err(|e| taken(e, ApiError::EmailTaken))?;
    let cookie = start_session(&mut *tx, player).await?;
    // Refused only now, as only now is there an email to send: nothing's saved if it is.
    app.limits.emails.take(address)?;
    let link = confirming::new_link(&mut tx, &email).await?;
    tx.commit().await.map_err(internal)?;
    confirming::send(&app.mail, email, name.to_owned(), link);

    let me = PlayerName {
        name: name.to_owned(),
        guest: false,
    };
    Ok((
        StatusCode::CREATED,
        [(header::SET_COOKIE, cookie)],
        Json(me),
    ))
}

async fn login(
    State(app): State<App>,
    address: Address,
    Json(body): Json<LogIn>,
) -> ApiResult<impl IntoResponse> {
    app.limits.passwords.take(address)?;
    let email = body.email.trim().to_lowercase();
    let found: Option<(i64, String, Option<String>)> = sqlx::query_as(
        "select player.id, player.name, identity.password
         from identity join player on player.id = identity.player
         where identity.provider = 'email' and identity.subject = $1",
    )
    .bind(&email)
    .fetch_optional(&app.db)
    .await
    .map_err(internal)?;

    let hash = found.as_ref().and_then(|(_, _, hash)| hash.clone());
    if !verify_password(body.password, hash).await? {
        return Err(ApiError::WrongLogin);
    }
    let Some((player, name, _)) = found else {
        return Err(ApiError::WrongLogin);
    };

    let cookie = start_session(&app.db, player).await?;
    Ok((
        [(header::SET_COOKIE, cookie)],
        Json(PlayerName { name, guest: false }),
    ))
}

async fn logout(State(db): State<PgPool>, headers: HeaderMap) -> ApiResult<impl IntoResponse> {
    if let Some(token) = session_token(&headers) {
        sqlx::query("delete from session where token_hash = $1")
            .bind(token_hash(token))
            .execute(&db)
            .await
            .map_err(internal)?;
    }
    let cleared = format!("{COOKIE}=; Max-Age=0; {COOKIE_ATTRIBUTES}");
    Ok((StatusCode::NO_CONTENT, [(header::SET_COOKIE, cleared)]))
}

/// Who's signed in, as only they are told it: with the email address they've yet to confirm.
async fn me(State(db): State<PgPool>, headers: HeaderMap) -> ApiResult<Json<Me>> {
    let player = require_player(&db, &headers).await?;
    let unconfirmed = confirming::unconfirmed(&db, player.id)
        .await
        .map_err(internal)?;
    Ok(Json(Me {
        player: player.shown(),
        unconfirmed,
    }))
}

/// Makes this browser a guest, unless it already plays as someone, and answers who it plays as.
async fn guest(
    State(app): State<App>,
    address: Address,
    headers: HeaderMap,
) -> ApiResult<Response> {
    if let Some(player) = signed_in(&app.db, &headers).await.map_err(internal)? {
        return Ok(Json(player.shown()).into_response());
    }
    app.limits.guests.take(address)?;
    let (guest, cookie) = new_guest(&app.db).await?;
    let made = (
        StatusCode::CREATED,
        [(header::SET_COOKIE, cookie)],
        Json(guest.shown()),
    );
    Ok(made.into_response())
}

/// The player whose live session this request's cookie holds, if it holds one.
pub async fn signed_in(db: &PgPool, headers: &HeaderMap) -> sqlx::Result<Option<Player>> {
    let Some(token) = session_token(headers) else {
        return Ok(None);
    };
    let found: Option<(i64, String, bool)> = sqlx::query_as(
        "select player.id, player.name, player.guest
         from session join player_shown player on player.id = session.player
         where session.token_hash = $1 and session.created > now() - make_interval(days => $2)",
    )
    .bind(token_hash(token))
    .bind(SESSION_DAYS)
    .fetch_optional(db)
    .await?;
    Ok(found.map(|(id, name, guest)| Player { id, name, guest }))
}

/// The player behind this request, refused when nobody is signed in.
pub async fn require_player(db: &PgPool, headers: &HeaderMap) -> ApiResult<Player> {
    signed_in(db, headers)
        .await
        .map_err(internal)?
        .ok_or(ApiError::NotSignedIn)
}

/// A new guest with a name drawn for them, and the Set-Cookie value that holds their session.
async fn new_guest(db: &PgPool) -> ApiResult<(Player, String)> {
    // A name someone already has is drawn again, and after a few tries a number is added to it,
    // in case the names without numbers are running short.
    for attempt in 0..10 {
        let name = names::draw(attempt >= 3).map_err(internal)?;
        let mut tx = db.begin().await.map_err(internal)?;
        let id: Option<i64> = sqlx::query_scalar(
            "insert into player (name) values ($1) on conflict do nothing returning id",
        )
        .bind(&name)
        .fetch_optional(&mut *tx)
        .await
        .map_err(internal)?;
        if let Some(id) = id {
            let cookie = start_session(&mut *tx, id).await?;
            tx.commit().await.map_err(internal)?;
            let guest = Player {
                id,
                name,
                guest: true,
            };
            return Ok((guest, cookie));
        }
    }
    Err(internal("no free guest name in ten draws"))
}

/// Starts a session for a player: stores the hash of a new random token, and returns the
/// Set-Cookie value that hands the token itself to the browser.
pub async fn start_session(db: impl PgExecutor<'_>, player: i64) -> ApiResult<String> {
    let token = random::hex(32).map_err(internal)?;

    sqlx::query("insert into session (token_hash, player) values ($1, $2)")
        .bind(token_hash(&token))
        .bind(player)
        .execute(db)
        .await
        .map_err(internal)?;

    let max_age = SESSION_DAYS * 24 * 60 * 60;
    Ok(format!(
        "{COOKIE}={token}; Max-Age={max_age}; {COOKIE_ATTRIBUTES}"
    ))
}

/// The token in the request's session cookie, if it has one.
fn session_token(headers: &HeaderMap) -> Option<&str> {
    headers
        .get_all(header::COOKIE)
        .iter()
        .filter_map(|value| value.to_str().ok())
        .flat_map(|value| value.split(';'))
        .find_map(|pair| pair.trim().strip_prefix(COOKIE)?.strip_prefix('='))
}

/// What's kept of a token given out, a session's or a link's: its SHA-256.
pub fn token_hash(token: &str) -> Vec<u8> {
    Sha256::digest(token.as_bytes()).to_vec()
}

/// Each hash holds 19 MiB while it runs: uncapped, a burst of 100 log-ins peaked near
/// 1.9 GB. So hashes take turns, as many at once as there are cores. Each turn is held
/// inside the blocking task, so a client that hangs up can't end it early.
static HASHING: LazyLock<Semaphore> = LazyLock::new(|| {
    let cores = std::thread::available_parallelism().map_or(1, |n| n.get());
    Semaphore::new(cores)
});

/// Hashing is slow on purpose, so it runs off the async threads.
pub async fn hash_password(password: String) -> ApiResult<String> {
    let turn = HASHING.acquire().await.map_err(internal)?;
    tokio::task::spawn_blocking(move || {
        let _turn = turn;
        let hash = Argon2::default()
            .hash_password(password.as_bytes())
            .map_err(internal)?;
        Ok(hash.to_string())
    })
    .await
    .map_err(internal)?
}

/// A hash to check against when the email is unknown, so a wrong email takes as long to
/// answer as a wrong password, and the timing doesn't reveal who has an account.
static STAND_IN: LazyLock<String> = LazyLock::new(|| {
    Argon2::default()
        .hash_password(b"stand-in")
        .unwrap()
        .to_string()
});

async fn verify_password(password: String, hash: Option<String>) -> ApiResult<bool> {
    let turn = HASHING.acquire().await.map_err(internal)?;
    tokio::task::spawn_blocking(move || {
        let _turn = turn;
        let known = hash.is_some();
        let hash = hash.unwrap_or_else(|| STAND_IN.clone());
        let parsed = PasswordHash::new(&hash).map_err(internal)?;
        let matches = Argon2::default()
            .verify_password(password.as_bytes(), &parsed)
            .is_ok();
        Ok(known && matches)
    })
    .await
    .map_err(internal)?
}

/// An account's name: no spaces, so it can never be a guest's (see `names`).
fn valid_name(name: &str) -> bool {
    (2..=20).contains(&name.chars().count())
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

/// A password: 8 to 128 characters.
pub fn valid_password(password: &str) -> bool {
    (8..=128).contains(&password.chars().count())
}

fn valid_email(email: &str) -> bool {
    email.len() <= 254
        && email
            .split_once('@')
            .is_some_and(|(user, domain)| !user.is_empty() && domain.contains('.'))
}

/// A unique-constraint failure becomes `refusal`; anything else is internal.
fn taken(error: sqlx::Error, refusal: ApiError) -> ApiError {
    match &error {
        sqlx::Error::Database(e) if e.is_unique_violation() => refusal,
        _ => internal(error),
    }
}
