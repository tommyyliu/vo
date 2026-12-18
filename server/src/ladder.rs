//! The ladder: everyone whose rating at a size is settled, strongest first. A rating still
//! provisional, or unsettled again by time away, isn't on it. See ratings/MODEL.md.

use axum::extract::{Query, State};
use axum::routing::get;
use axum::{Json, Router};
use serde::{Deserialize, Serialize};
use sqlx::PgPool;
use ts_rs::TS;

use crate::App;
use crate::errors::{ApiError, ApiResult, internal};
use crate::games::LADDER_SIZES;
use crate::ratings::{Estimate, store};
use crate::wire::PlayerName;

pub fn routes() -> Router<App> {
    Router::new().route("/ladder", get(ladder))
}

/// The size a ladder ranks at when none is asked for.
const FIRST_SIZE: i32 = LADDER_SIZES[0];
/// How many are shown.
const SHOWN: i64 = 100;

#[derive(Serialize, TS)]
#[ts(export)]
pub struct Ladder {
    pub size: i32,
    /// Strongest first, up to the first hundred.
    pub players: Vec<Rung>,
    /// How many are on the ladder: more than `players` holds, past the first hundred.
    #[ts(type = "number")]
    pub count: i64,
}

#[derive(Serialize, TS)]
#[ts(export)]
pub struct Rung {
    pub player: PlayerName,
    pub rating: Estimate,
}

#[derive(Deserialize)]
struct Asked {
    size: Option<i32>,
}

async fn ladder(State(db): State<PgPool>, Query(asked): Query<Asked>) -> ApiResult<Json<Ladder>> {
    let size = asked.size.unwrap_or(FIRST_SIZE);
    if !LADDER_SIZES.contains(&size) {
        return Err(ApiError::BadSize);
    }
    let (players, count) = store::ladder(&db, size, SHOWN).await.map_err(internal)?;
    let players = players
        .into_iter()
        .map(|(player, rating)| Rung { player, rating })
        .collect();
    Ok(Json(Ladder {
        size,
        players,
        count,
    }))
}
