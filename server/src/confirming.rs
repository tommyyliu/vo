//! Confirming an account's email address: a link sent to it, which shows the address is theirs
//! when it's opened.
//!
//! Signing up sends the first link; an account can ask for another (`POST /api/confirm/again`), a
//! minute after the last. A link works for two days and once. It opens the site's /confirm page,
//! which confirms with `POST /api/confirm`, so a mail app that fetches the link to preview it
//! confirms nothing. Confirming needs no session: the link may be opened in another browser.
//!
//! An unconfirmed account plays like any other; only its own profile asks it to confirm.

use axum::extract::State;
use axum::http::{HeaderMap, StatusCode};
use axum::routing::post;
use axum::{Json, Router};
use serde::Deserialize;
use sqlx::{PgConnection, PgPool};

use crate::auth::{require_player, token_hash};
use crate::errors::{ApiError, ApiResult, internal};
use crate::mail::{Email, Mail, escape};
use crate::wire::PlayerName;
use crate::{App, random};

/// How long a link works.
const LINK_DAYS: i32 = 2;
/// How soon after one link another may be sent.
const AGAIN_AFTER_SECONDS: f64 = 60.0;

pub fn routes() -> Router<App> {
    Router::new()
        .route("/confirm", post(confirm))
        .route("/confirm/again", post(again))
}

/// The site's address, for links in emails: VO_SITE, or playvo.org, or in a debug build the dev
/// server. Never the request's Host, which whoever sends it chooses.
fn site() -> String {
    std::env::var("VO_SITE")
        .ok()
        .filter(|site| !site.is_empty())
        .unwrap_or_else(|| {
            if cfg!(debug_assertions) {
                "http://localhost:3000".into()
            } else {
                "https://playvo.org".into()
            }
        })
}

/// Makes a link for `email`, and gives back its token. Sent by `send`, once what made it is saved.
/// Links that have expired, anyone's, are cleared out as it's made: nothing else would, since
/// only opening one uses it up.
pub async fn new_link(db: &mut PgConnection, email: &str) -> ApiResult<String> {
    sqlx::query("delete from confirmation where created < now() - make_interval(days => $1)")
        .bind(LINK_DAYS)
        .execute(&mut *db)
        .await
        .map_err(internal)?;
    let token = random::hex(32).map_err(internal)?;
    sqlx::query("insert into confirmation (token_hash, subject) values ($1, $2)")
        .bind(token_hash(&token))
        .bind(email)
        .execute(&mut *db)
        .await
        .map_err(internal)?;
    Ok(token)
}

/// Sends the link with `token` to `email`, in the background: whoever asked isn't kept waiting on
/// the mail service, and if it's down they can ask again.
pub fn send(mail: &Mail, email: String, name: String, token: String) {
    let mail = mail.clone();
    tokio::spawn(async move {
        let link = format!("{}/confirm?token={token}", site());
        let text = format!(
            "Hi {name},\n\n\
             Open this link to confirm this is your email address for Vo:\n\n\
             {link}\n\n\
             It works for {LINK_DAYS} days. If you didn't sign up for Vo, ignore this email: \
             nothing happens until the link is opened.\n"
        );
        let (name, link) = (escape(&name), escape(&link));
        let html = format!(
            "<p>Hi {name},</p>\
             <p>Open this link to confirm this is your email address for Vo:</p>\
             <p><a href=\"{link}\">Confirm my email</a></p>\
             <p>It works for {LINK_DAYS} days. If you didn't sign up for Vo, ignore this email: \
             nothing happens until the link is opened.</p>"
        );
        // One key per link: tries at sending this one are one email, and another link another.
        let key = format!("confirm/{}", hex(&token_hash(&token)[..16]));
        let email = Email {
            key: &key,
            to: &email,
            subject: "Confirm your email for Vo",
            text: &text,
            html: &html,
        };
        if let Err(error) = mail.send(&email).await {
            tracing::error!(%error, "couldn't send a confirmation email, even trying again");
        }
    });
}

#[derive(Deserialize)]
struct Confirm {
    token: String,
}

/// Uses up a link, and confirms its address. Answers whose account it is.
async fn confirm(
    State(db): State<PgPool>,
    Json(body): Json<Confirm>,
) -> ApiResult<Json<PlayerName>> {
    let mut tx = db.begin().await.map_err(internal)?;
    let used: Option<(String, bool)> = sqlx::query_as(
        "delete from confirmation where token_hash = $1
         returning subject, created > now() - make_interval(days => $2)",
    )
    .bind(token_hash(&body.token))
    .bind(LINK_DAYS)
    .fetch_optional(&mut *tx)
    .await
    .map_err(internal)?;
    let Some((email, true)) = used else {
        // A link that's expired is used up too: it never works again.
        tx.commit().await.map_err(internal)?;
        return Err(ApiError::BadLink);
    };
    let name: String = sqlx::query_scalar(
        "update identity set confirmed = coalesce(confirmed, now())
         from player
         where identity.provider = 'email' and identity.subject = $1
           and player.id = identity.player
         returning player.name",
    )
    .bind(&email)
    .fetch_one(&mut *tx)
    .await
    .map_err(internal)?;
    tx.commit().await.map_err(internal)?;
    Ok(Json(PlayerName { name, guest: false }))
}

/// Sends the signed-in account another link, unless its address is confirmed already or the last
/// link went less than a minute ago.
async fn again(State(app): State<App>, headers: HeaderMap) -> ApiResult<StatusCode> {
    let player = require_player(&app.db, &headers).await?;
    let mut tx = app.db.begin().await.map_err(internal)?;
    // The address's row stays locked until the link is saved, so two asking at once take turns,
    // and the second sees the first's link: one email, not two.
    let email: Option<String> = sqlx::query_scalar(
        "select subject from identity
         where player = $1 and provider = 'email' and confirmed is null
         for update",
    )
    .bind(player.id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(internal)?;
    let Some(email) = email else {
        return Err(ApiError::NothingToConfirm);
    };
    let recent: bool = sqlx::query_scalar(
        "select exists (select 1 from confirmation
                        where subject = $1 and created > now() - make_interval(secs => $2))",
    )
    .bind(&email)
    .bind(AGAIN_AFTER_SECONDS)
    .fetch_one(&mut *tx)
    .await
    .map_err(internal)?;
    if recent {
        return Err(ApiError::TooSoon);
    }
    let token = new_link(&mut tx, &email).await?;
    tx.commit().await.map_err(internal)?;
    send(&app.mail, email, player.name, token);
    Ok(StatusCode::NO_CONTENT)
}

/// The email address `player` has yet to confirm, if they have one.
pub async fn unconfirmed(db: &PgPool, player: i64) -> sqlx::Result<Option<String>> {
    sqlx::query_scalar(
        "select subject from identity
         where player = $1 and provider = 'email' and confirmed is null",
    )
    .bind(player)
    .fetch_optional(db)
    .await
}

/// Bytes as hex digits.
fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}
