//! Setting a forgotten password again: a link sent to the account's address, which lets whoever
//! opens it choose a new one.
//!
//! Asking for a link (`POST /api/reset/ask`) answers the same whatever the address, so nobody can
//! find out from it who has an account: a link goes only to an address that has one, only if the
//! last went more than a minute ago, and no more than `PER_DAY` a day, so nobody can bury an
//! address in them, or spend the site's sending quota on it. A link works for an hour, and once. It opens the site's
//! /reset page, which asks for the new password and sends it with the token (`POST /api/reset`),
//! so a mail app that fetches the link to preview it uses up nothing.
//!
//! Setting the password logs the account out everywhere, and in here: whoever forgot it may not be
//! the only one who knew it. Every other link sent for it stops working. And since the link reached
//! the address, the address is confirmed, if it wasn't yet.

use axum::extract::State;
use axum::http::{StatusCode, header};
use axum::response::IntoResponse;
use axum::routing::post;
use axum::{Json, Router};
use serde::Deserialize;

use crate::App;
use crate::auth::{hash_password, start_session, token_hash, valid_password};
use crate::errors::{ApiError, ApiResult, internal};
use crate::limits::Address;
use crate::mail::{Email, Mail, escape, hex, site};
use crate::random;
use crate::wire::PlayerName;

/// How long a link works.
const LINK_MINUTES: i32 = 60;
/// How soon after one link another may be sent to the same address.
const AGAIN_AFTER_SECONDS: f64 = 60.0;
/// The most links sent to one address in a day.
const PER_DAY: i64 = 5;

pub fn routes() -> Router<App> {
    Router::new()
        .route("/reset/ask", post(ask))
        .route("/reset", post(reset))
}

#[derive(Deserialize)]
struct Ask {
    email: String,
}

/// Sends a link to `email` if it has an account, wasn't sent one a moment ago, and hasn't had its
/// day's links. Answers the same either way.
async fn ask(
    State(app): State<App>,
    address: Address,
    Json(body): Json<Ask>,
) -> ApiResult<StatusCode> {
    app.limits.emails.take(address)?;
    let email = body.email.trim().to_lowercase();
    let mut tx = app.db.begin().await.map_err(internal)?;
    // Links from over a day ago, anyone's, are cleared out as one is asked for: nothing else would,
    // since only using one uses it up. Those expired within the day are kept, to count against it.
    sqlx::query("delete from password_reset where created < now() - interval '1 day'")
        .execute(&mut *tx)
        .await
        .map_err(internal)?;
    // The address's row stays locked until the link is saved, so two asking at once take turns,
    // and the second sees the first's link: one email, not two.
    let name: Option<String> = sqlx::query_scalar(
        "select player.name from identity join player on player.id = identity.player
         where identity.provider = 'email' and identity.subject = $1
         for update of identity",
    )
    .bind(&email)
    .fetch_optional(&mut *tx)
    .await
    .map_err(internal)?;
    let Some(name) = name else {
        tx.commit().await.map_err(internal)?;
        return Ok(StatusCode::NO_CONTENT);
    };
    let (recent, today): (bool, i64) = sqlx::query_as(
        "select coalesce(bool_or(created > now() - make_interval(secs => $2)), false), count(*)
         from password_reset
         where subject = $1 and created > now() - interval '1 day'",
    )
    .bind(&email)
    .bind(AGAIN_AFTER_SECONDS)
    .fetch_one(&mut *tx)
    .await
    .map_err(internal)?;
    if recent || today >= PER_DAY {
        tx.commit().await.map_err(internal)?;
        return Ok(StatusCode::NO_CONTENT);
    }
    let token = random::hex(32).map_err(internal)?;
    sqlx::query("insert into password_reset (token_hash, subject) values ($1, $2)")
        .bind(token_hash(&token))
        .bind(&email)
        .execute(&mut *tx)
        .await
        .map_err(internal)?;
    tx.commit().await.map_err(internal)?;
    send(&app.mail, email, name, token);
    Ok(StatusCode::NO_CONTENT)
}

/// Sends the link with `token` to `email`, in the background: whoever asked isn't kept waiting on
/// the mail service, and if it's down they can ask again.
fn send(mail: &Mail, email: String, name: String, token: String) {
    let mail = mail.clone();
    tokio::spawn(async move {
        let link = format!("{}/reset?token={token}", site());
        let text = format!(
            "Hi {name},\n\n\
             Open this link to choose a new password for Vo:\n\n\
             {link}\n\n\
             It works for an hour, and once. If you didn't ask for it, ignore this email: your \
             password stays as it is.\n"
        );
        let (name, link) = (escape(&name), escape(&link));
        let html = format!(
            "<p>Hi {name},</p>\
             <p>Open this link to choose a new password for Vo:</p>\
             <p><a href=\"{link}\">Choose a new password</a></p>\
             <p>It works for an hour, and once. If you didn't ask for it, ignore this email: your \
             password stays as it is.</p>"
        );
        // One key per link: tries at sending this one are one email, and another link another.
        let key = format!("reset/{}", hex(&token_hash(&token)[..16]));
        let email = Email {
            key: &key,
            to: &email,
            subject: "A new password for Vo",
            text: &text,
            html: &html,
        };
        if let Err(error) = mail.send(&email).await {
            tracing::error!(%error, "couldn't send a password reset email, even trying again");
        }
    });
}

#[derive(Deserialize)]
struct Reset {
    token: String,
    password: String,
}

/// Uses up a link and sets its account's password, logging it out everywhere and in here.
/// Answers whose account it is.
async fn reset(
    State(app): State<App>,
    address: Address,
    Json(body): Json<Reset>,
) -> ApiResult<impl IntoResponse> {
    // Checked before the link is used, so a password that won't do leaves it working.
    if !valid_password(&body.password) {
        return Err(ApiError::BadPassword);
    }
    app.limits.passwords.take(address)?;
    let hash = hash_password(body.password).await?;

    let mut tx = app.db.begin().await.map_err(internal)?;
    let used: Option<(String, bool)> = sqlx::query_as(
        "delete from password_reset where token_hash = $1
         returning subject, created > now() - make_interval(mins => $2)",
    )
    .bind(token_hash(&body.token))
    .bind(LINK_MINUTES)
    .fetch_optional(&mut *tx)
    .await
    .map_err(internal)?;
    let Some((email, true)) = used else {
        // A link that's expired is used up too: it never works again.
        tx.commit().await.map_err(internal)?;
        return Err(ApiError::BadLink);
    };
    let (player, name): (i64, String) = sqlx::query_as(
        "update identity set password = $2, confirmed = coalesce(confirmed, now())
         from player
         where identity.provider = 'email' and identity.subject = $1
           and player.id = identity.player
         returning player.id, player.name",
    )
    .bind(&email)
    .bind(&hash)
    .fetch_one(&mut *tx)
    .await
    .map_err(internal)?;
    sqlx::query("delete from password_reset where subject = $1")
        .bind(&email)
        .execute(&mut *tx)
        .await
        .map_err(internal)?;
    sqlx::query("delete from session where player = $1")
        .bind(player)
        .execute(&mut *tx)
        .await
        .map_err(internal)?;
    let cookie = start_session(&mut *tx, player).await?;
    tx.commit().await.map_err(internal)?;
    Ok((
        [(header::SET_COOKIE, cookie)],
        Json(PlayerName { name, guest: false }),
    ))
}
