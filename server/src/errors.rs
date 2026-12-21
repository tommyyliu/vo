//! What the API answers when it says no. Each refusal is a kind, sent as `{"error": "<kind>"}` with
//! a status code that says what sort of no it is, and the browser puts each kind into words
//! (client/src/lib/live/api.ts), as it does for the refusals that come over sockets.

use axum::Json;
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use serde::Serialize;
use ts_rs::TS;

/// A request's answer, or the refusal to answer with instead.
pub type ApiResult<T> = Result<T, ApiError>;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub enum ApiError {
    /// An account's name isn't 2 to 20 letters, digits, - or _.
    BadName,
    BadEmail,
    /// A password isn't 8 to 128 characters.
    BadPassword,
    NameTaken,
    EmailTaken,
    /// The email or the password is wrong; which one isn't said.
    WrongLogin,
    /// Nobody is signed in, and what was asked needs a player.
    NotSignedIn,
    /// Not a board size games can have.
    BadSize,
    NoSuchChallenge,
    /// A challenge's maker can't accept it.
    OwnChallenge,
    /// Someone else accepted it first.
    AcceptedByOther,
    Cancelled,
    /// Its maker doesn't have its page open, so it can't be accepted now.
    NotWaiting,
    /// Only a challenge's maker can cancel it, and only while it's open.
    NotCancellable,
    NoSuchGame,
    NoSuchPlayer,
    /// The game is still being played, so it can't be reviewed yet.
    GameNotOver,
    /// A link sent by email, to confirm an address or set a new password, that's been used,
    /// has expired, or never was.
    BadLink,
    /// There's no email address to confirm: it's confirmed already, or it's a guest.
    NothingToConfirm,
    /// Another email was asked for too soon after the last.
    TooSoon,
    /// Asked for more than one address may have for now (`limits`), or more emails than go to one
    /// account in a day.
    TooOften,
    /// Asked from another site's page: see `origin`.
    OtherSite,
    /// A review's title isn't 1 to 80 characters.
    BadTitle,
    /// A tree to keep as a review isn't SGF, or is larger than a review may be.
    BadTree,
    /// Something went wrong on the server. What, is in its log.
    Internal,
}

impl ApiError {
    fn status(self) -> StatusCode {
        match self {
            ApiError::BadName
            | ApiError::BadEmail
            | ApiError::BadPassword
            | ApiError::BadSize
            | ApiError::BadTitle
            | ApiError::BadTree => StatusCode::BAD_REQUEST,
            ApiError::WrongLogin | ApiError::NotSignedIn => StatusCode::UNAUTHORIZED,
            ApiError::NoSuchChallenge
            | ApiError::NoSuchGame
            | ApiError::NoSuchPlayer
            | ApiError::BadLink => StatusCode::NOT_FOUND,
            ApiError::NameTaken
            | ApiError::EmailTaken
            | ApiError::OwnChallenge
            | ApiError::AcceptedByOther
            | ApiError::Cancelled
            | ApiError::NotWaiting
            | ApiError::NotCancellable
            | ApiError::GameNotOver
            | ApiError::NothingToConfirm => StatusCode::CONFLICT,
            ApiError::TooSoon | ApiError::TooOften => StatusCode::TOO_MANY_REQUESTS,
            ApiError::OtherSite => StatusCode::FORBIDDEN,
            ApiError::Internal => StatusCode::INTERNAL_SERVER_ERROR,
        }
    }
}

#[derive(Serialize)]
struct Refused {
    error: ApiError,
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        (self.status(), Json(Refused { error: self })).into_response()
    }
}

/// Logs what went wrong, and answers `Internal`: the browser is told nothing more.
pub fn internal(error: impl std::fmt::Display) -> ApiError {
    tracing::error!(%error, "internal error");
    ApiError::Internal
}
