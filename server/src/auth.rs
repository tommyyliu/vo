//! Sign up, log in, log out, and who's signed in.
//!
//! Passwords are kept as argon2id hashes. A session is a random token in an HttpOnly cookie;
//! the database keeps only the token's SHA-256, so a leaked copy of it holds no live sessions.

use std::sync::LazyLock;

use argon2::Argon2;
use argon2::password_hash::{PasswordHasher, PasswordVerifier, phc::PasswordHash};
use axum::extract::State;
use axum::http::{HeaderMap, StatusCode, header};
use axum::response::IntoResponse;
use axum::routing::{get, post};
use axum::{Json, Router};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use sqlx::{PgExecutor, PgPool};
use tokio::sync::Semaphore;

const COOKIE: &str = "vo_session";
const SESSION_DAYS: i32 = 30;

type ApiResult<T> = Result<T, (StatusCode, &'static str)>;

const WRONG_LOGIN: (StatusCode, &str) = (StatusCode::UNAUTHORIZED, "Email or password is wrong");
const NOT_LOGGED_IN: (StatusCode, &str) = (StatusCode::UNAUTHORIZED, "Not logged in");

pub fn routes() -> Router<PgPool> {
    Router::new()
        .route("/signup", post(signup))
        .route("/login", post(login))
        .route("/logout", post(logout))
        .route("/me", get(me))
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

#[derive(Serialize)]
struct Me {
    name: String,
}

async fn signup(
    State(db): State<PgPool>,
    Json(body): Json<SignUp>,
) -> ApiResult<impl IntoResponse> {
    let name = body.name.trim();
    let email = body.email.trim().to_lowercase();
    if !valid_name(name) {
        return Err((
            StatusCode::BAD_REQUEST,
            "A name is 2 to 20 letters, digits, - or _",
        ));
    }
    if !valid_email(&email) {
        return Err((
            StatusCode::BAD_REQUEST,
            "That doesn't look like an email address",
        ));
    }
    if !(8..=128).contains(&body.password.chars().count()) {
        return Err((StatusCode::BAD_REQUEST, "A password is 8 to 128 characters"));
    }

    let hash = hash_password(body.password).await?;

    let mut tx = db.begin().await.map_err(internal)?;
    let player: i64 = sqlx::query_scalar("insert into player (name) values ($1) returning id")
        .bind(name)
        .fetch_one(&mut *tx)
        .await
        .map_err(|e| taken(e, "That name is taken"))?;
    sqlx::query(
        "insert into identity (provider, subject, player, password) values ('email', $1, $2, $3)",
    )
    .bind(&email)
    .bind(player)
    .bind(&hash)
    .execute(&mut *tx)
    .await
    .map_err(|e| taken(e, "That email already has an account"))?;
    let cookie = start_session(&mut *tx, player).await?;
    tx.commit().await.map_err(internal)?;

    let me = Me {
        name: name.to_owned(),
    };
    Ok((
        StatusCode::CREATED,
        [(header::SET_COOKIE, cookie)],
        Json(me),
    ))
}

async fn login(State(db): State<PgPool>, Json(body): Json<LogIn>) -> ApiResult<impl IntoResponse> {
    let email = body.email.trim().to_lowercase();
    let found: Option<(i64, String, Option<String>)> = sqlx::query_as(
        "select player.id, player.name, identity.password
         from identity join player on player.id = identity.player
         where identity.provider = 'email' and identity.subject = $1",
    )
    .bind(&email)
    .fetch_optional(&db)
    .await
    .map_err(internal)?;

    let hash = found.as_ref().and_then(|(_, _, hash)| hash.clone());
    if !verify_password(body.password, hash).await? {
        return Err(WRONG_LOGIN);
    }
    let Some((player, name, _)) = found else {
        return Err(WRONG_LOGIN);
    };

    let cookie = start_session(&db, player).await?;
    Ok(([(header::SET_COOKIE, cookie)], Json(Me { name })))
}

async fn logout(State(db): State<PgPool>, headers: HeaderMap) -> ApiResult<impl IntoResponse> {
    if let Some(token) = session_token(&headers) {
        sqlx::query("delete from session where token_hash = $1")
            .bind(token_hash(token))
            .execute(&db)
            .await
            .map_err(internal)?;
    }
    let cleared = format!("{COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax");
    Ok((StatusCode::NO_CONTENT, [(header::SET_COOKIE, cleared)]))
}

async fn me(State(db): State<PgPool>, headers: HeaderMap) -> ApiResult<Json<Me>> {
    let token = session_token(&headers).ok_or(NOT_LOGGED_IN)?;
    let name: Option<String> = sqlx::query_scalar(
        "select player.name
         from session join player on player.id = session.player
         where session.token_hash = $1 and session.created > now() - make_interval(days => $2)",
    )
    .bind(token_hash(token))
    .bind(SESSION_DAYS)
    .fetch_optional(&db)
    .await
    .map_err(internal)?;

    name.map(|name| Json(Me { name })).ok_or(NOT_LOGGED_IN)
}

/// Starts a session for a player: stores the hash of a new random token, and returns the
/// Set-Cookie value that hands the token itself to the browser.
async fn start_session(db: impl PgExecutor<'_>, player: i64) -> ApiResult<String> {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).map_err(internal)?;
    let token: String = bytes.iter().map(|b| format!("{b:02x}")).collect();

    sqlx::query("insert into session (token_hash, player) values ($1, $2)")
        .bind(token_hash(&token))
        .bind(player)
        .execute(db)
        .await
        .map_err(internal)?;

    let max_age = SESSION_DAYS * 24 * 60 * 60;
    Ok(format!(
        "{COOKIE}={token}; Path=/; Max-Age={max_age}; HttpOnly; Secure; SameSite=Lax"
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

fn token_hash(token: &str) -> Vec<u8> {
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
async fn hash_password(password: String) -> ApiResult<String> {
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

fn valid_name(name: &str) -> bool {
    (2..=20).contains(&name.chars().count())
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

fn valid_email(email: &str) -> bool {
    email.len() <= 254
        && email
            .split_once('@')
            .is_some_and(|(user, domain)| !user.is_empty() && domain.contains('.'))
}

/// A unique-constraint failure becomes the given 409; anything else is a 500.
fn taken(error: sqlx::Error, message: &'static str) -> (StatusCode, &'static str) {
    match &error {
        sqlx::Error::Database(e) if e.is_unique_violation() => (StatusCode::CONFLICT, message),
        _ => internal(error),
    }
}

fn internal(error: impl std::fmt::Display) -> (StatusCode, &'static str) {
    eprintln!("internal error: {error}");
    (StatusCode::INTERNAL_SERVER_ERROR, "Something went wrong")
}
