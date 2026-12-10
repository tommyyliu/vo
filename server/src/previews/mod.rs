//! Link previews: what a chat app or social site shows for a link to Vo. Their crawlers read a
//! page's Open Graph tags, and run none of its scripts, so the server writes the tags into the
//! page itself.
//!
//! Every prerendered page has the site's own tags, from client/src/app.html, between the markers
//! `PREVIEW_START` and `PREVIEW_END`. A page whose address names something, a game, a review, a
//! player or a challenge, has them swapped for tags about it as it's served: who played, how it
//! ended, and a picture of its board (`/preview/game/{id}`). The site's own picture is the board of
//! a game: `VO_SHOWCASE_GAME`, or else the latest long game played to an end.
//!
//! Drawing a board is slow, as servers go, so a few are drawn at once at most, and each picture is
//! kept for as long as its game stays as it is.

mod paint;
mod settled;

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use axum::Router;
use axum::extract::{Path, State};
use axum::http::{HeaderValue, StatusCode, header};
use axum::response::{Html, IntoResponse, Response};
use axum::routing::get;
use rules::{Color, Position, Stone};
use sqlx::PgPool;
use tokio::sync::Semaphore;

use crate::App;
use crate::errors::internal;
use crate::games::{self, EndedBy, Game, GameResult, Move, Side};
use crate::mail::{escape, site};
use crate::watch::ShownPosition;
use crate::{challenges, reviews};

/// What marks the site's own preview tags in every page, for a page about something to replace.
const PREVIEW_START: &str = "<!-- preview -->";
const PREVIEW_END: &str = "<!-- /preview -->";
/// What the site is, after a page's own words.
const TAGLINE: &str =
    "Vo is Go without the grid: stones go anywhere, and every point belongs to the nearest stone.";
/// The fewest moves a game needs to be the site's picture, when none is chosen.
const SHOWCASE_MOVES: i64 = 40;
/// The most pictures kept: more, and all are let go.
const KEPT: usize = 256;

pub fn routes() -> Router<App> {
    Router::new()
        .route("/preview/game/{id}", get(game_picture))
        .route("/preview/site", get(site_picture))
}

/// Pictures drawn, by game and how many moves it had then.
type Drawn = HashMap<(i64, usize), Arc<Vec<u8>>>;

/// The pictures drawn, by game and how many moves it had, and the turns at drawing one.
#[derive(Clone)]
pub struct Previews {
    drawn: Arc<Mutex<Drawn>>,
    drawing: Arc<Semaphore>,
}

impl Default for Previews {
    fn default() -> Self {
        Previews {
            drawn: Arc::default(),
            drawing: Arc::new(Semaphore::new(2)),
        }
    }
}

/// A game, and its board as it stands.
struct Shown {
    game: Game,
    position: ShownPosition,
    last: Option<Move>,
}

async fn shown(app: &App, id: i64) -> sqlx::Result<Option<Shown>> {
    let Some(game) = games::load(&app.db, id).await? else {
        return Ok(None);
    };
    let Some(ended) = app.rooms.ended(&app.db, id).await? else {
        return Ok(None);
    };
    Ok(Some(Shown {
        game,
        position: ended.position,
        last: ended.last,
    }))
}

/// A game's board as a PNG: as it ended, or as it stands while it's played.
async fn game_picture(State(app): State<App>, Path(id): Path<i64>) -> Response {
    match shown(&app, id).await {
        Ok(Some(shown)) => picture(&app, shown).await,
        Ok(None) => StatusCode::NOT_FOUND.into_response(),
        Err(error) => internal(error).into_response(),
    }
}

/// The site's own picture: the showcase game's board.
async fn site_picture(State(app): State<App>) -> Response {
    let id = match showcase(&app.db).await {
        Ok(Some(id)) => id,
        Ok(None) => return StatusCode::NOT_FOUND.into_response(),
        Err(error) => return internal(error).into_response(),
    };
    match shown(&app, id).await {
        Ok(Some(shown)) => picture(&app, shown).await,
        Ok(None) => StatusCode::NOT_FOUND.into_response(),
        Err(error) => internal(error).into_response(),
    }
}

/// The game whose board is the site's picture: `VO_SHOWCASE_GAME`, or the latest game played to an
/// end with at least `SHOWCASE_MOVES` moves, or failing that with any.
async fn showcase(db: &PgPool) -> sqlx::Result<Option<i64>> {
    if let Some(id) = std::env::var("VO_SHOWCASE_GAME")
        .ok()
        .and_then(|id| id.parse().ok())
    {
        return Ok(Some(id));
    }
    sqlx::query_scalar(
        "select game.id from game
         where game.ended_by in ('passes', 'resignation', 'time')
           and (select count(*) from move where move.game = game.id) >= $1
         order by (select count(*) from move where move.game = game.id) >= $2 desc, game.ended desc
         limit 1",
    )
    .bind(1_i64)
    .bind(SHOWCASE_MOVES)
    .fetch_optional(db)
    .await
}

/// A game's board as a PNG, drawn or as kept. A finished game's may be kept by whoever asked for
/// a day; one being played, a minute.
async fn picture(app: &App, shown: Shown) -> Response {
    let key = (shown.game.id, shown.game.moves.len());
    let kept = app
        .previews
        .drawn
        .lock()
        .expect("no panic while holding it")
        .get(&key)
        .cloned();
    let png = match kept {
        Some(png) => png,
        None => {
            let Ok(_turn) = app.previews.drawing.acquire().await else {
                return StatusCode::SERVICE_UNAVAILABLE.into_response();
            };
            let position = position_of(&shown.position);
            let last = match shown.last {
                Some(Move::Place { x, y }) => Some((x, y)),
                _ => None,
            };
            let drawn = tokio::task::spawn_blocking(move || paint::png(&position, last)).await;
            let Ok(png) = drawn else {
                return internal("drawing a preview panicked").into_response();
            };
            let png = Arc::new(png);
            let mut drawn = app
                .previews
                .drawn
                .lock()
                .expect("no panic while holding it");
            if drawn.len() >= KEPT {
                drawn.clear();
            }
            drawn.insert(key, png.clone());
            png
        }
    };
    let kept_for = if shown.game.result.is_some() {
        "public, max-age=86400"
    } else {
        "public, max-age=60"
    };
    (
        [
            (header::CONTENT_TYPE, HeaderValue::from_static("image/png")),
            (header::CACHE_CONTROL, HeaderValue::from_static(kept_for)),
        ],
        png.as_ref().clone(),
    )
        .into_response()
}

/// The rules' position from what Watch keeps of a board.
fn position_of(shown: &ShownPosition) -> Position {
    let color = |side: Side| match side {
        Side::B => Color::Black,
        Side::W => Color::White,
    };
    let stones = shown
        .stones
        .iter()
        .map(|s| Stone {
            x: s.x,
            y: s.y,
            color: color(s.c),
        })
        .collect();
    Position::new(shown.radius, stones, color(shown.to_move))
        .with_komi(shown.komi)
        .with_passes(shown.passes)
}

// ---- Pages ----

/// Tags for a page about something: its title, a line about it, and its picture, if it has one.
struct Tags {
    title: String,
    description: String,
    /// The picture's path on this site.
    image: String,
}

impl Tags {
    fn html(&self, path: &str) -> String {
        let site = site();
        let (title, description) = (escape(&self.title), escape(&self.description));
        let (url, image) = (
            escape(&format!("{site}{path}")),
            escape(&format!("{site}{}", self.image)),
        );
        format!(
            "{PREVIEW_START}\n\
             \t\t<meta property=\"og:site_name\" content=\"Vo\" />\n\
             \t\t<meta property=\"og:type\" content=\"website\" />\n\
             \t\t<meta property=\"og:title\" content=\"{title}\" />\n\
             \t\t<meta property=\"og:description\" content=\"{description}\" />\n\
             \t\t<meta name=\"description\" content=\"{description}\" />\n\
             \t\t<meta property=\"og:url\" content=\"{url}\" />\n\
             \t\t<meta property=\"og:image\" content=\"{image}\" />\n\
             \t\t<meta property=\"og:image:width\" content=\"{px}\" />\n\
             \t\t<meta property=\"og:image:height\" content=\"{px}\" />\n\
             \t\t<meta name=\"twitter:card\" content=\"summary\" />\n\
             \t\t{PREVIEW_END}",
            px = paint::IMAGE_PX,
        )
    }
}

/// The page that boots the client, with `tags` in place of the site's own when there are any.
async fn boot_page(path: &str, tags: Option<Tags>) -> Response {
    let page = match tokio::fs::read_to_string(crate::CLIENT_FALLBACK).await {
        Ok(page) => page,
        Err(error) => return internal(error).into_response(),
    };
    let Some(tags) = tags else {
        return Html(page).into_response();
    };
    let replaced = page.split_once(PREVIEW_START).and_then(|(before, rest)| {
        let (_, after) = rest.split_once(PREVIEW_END)?;
        Some(format!("{before}{}{after}", tags.html(path)))
    });
    Html(replaced.unwrap_or(page)).into_response()
}

/// A game's page.
pub async fn game_page(State(app): State<App>, Path(id): Path<String>) -> Response {
    let path = format!("/game/{id}");
    let tags = match id.parse() {
        Ok(id) => match games::load(&app.db, id).await {
            Ok(game) => game.map(|game| game_tags(&game, None)),
            Err(error) => {
                tracing::warn!(%error, "couldn't load a game for its preview");
                None
            }
        },
        Err(_) => None,
    };
    boot_page(&path, tags).await
}

/// A review's page: its title, and its game's board.
pub async fn review_page(State(app): State<App>, Path(key): Path<String>) -> Response {
    let path = format!("/review/{key}");
    let tags = async {
        let review = reviews::load(&app.db, &key).await.ok().flatten()?;
        let game = games::load(&app.db, review.game).await.ok().flatten()?;
        Some(game_tags(&game, Some(&review.title)))
    }
    .await;
    boot_page(&path, tags).await
}

/// A player's page.
pub async fn player_page(Path(name): Path<String>) -> Response {
    let tags = Tags {
        title: format!("{name} · Vo"),
        description: format!("{name}'s games and ratings. {TAGLINE}"),
        image: "/preview/site".into(),
    };
    let path = format!("/player/{}", percent_encoded(&name));
    boot_page(&path, Some(tags)).await
}

/// A challenge's link, as sent to a friend.
pub async fn challenge_page(State(app): State<App>, Path(id): Path<String>) -> Response {
    let path = format!("/c/{id}");
    let tags = challenges::maker(&app.db, &id)
        .await
        .ok()
        .flatten()
        .map(|(name, size)| Tags {
            title: format!("{name} invites you to a game of Vo"),
            description: format!("A game on a board {size} stones across. {TAGLINE}"),
            image: "/preview/site".into(),
        });
    boot_page(&path, tags).await
}

/// A game's tags, titled `title` if it has one of its own.
fn game_tags(game: &Game, title: Option<&str>) -> Tags {
    let (black, white) = (&game.black.name, &game.white.name);
    let title = title.map_or_else(
        || format!("{black} vs {white} · Vo"),
        |t| format!("{t} · Vo"),
    );
    let moves = game.moves.len();
    let state = match &game.result {
        Some(result) => format!("{} after {moves} moves.", ending(result, black, white)),
        None => {
            let to_play = if moves.is_multiple_of(2) {
                black
            } else {
                white
            };
            format!("Being played now: move {}, {to_play} to play.", moves + 1)
        }
    };
    Tags {
        title,
        description: format!(
            "{black} (Black) vs {white} (White), on a board {} stones across. {state} {TAGLINE}",
            game.size
        ),
        image: format!("/preview/game/{}", game.id),
    }
}

/// How a game ended, as client/src/lib/words.ts's `ending` says it: "Odd Otter won by 6.7%".
fn ending(result: &GameResult, black: &str, white: &str) -> String {
    let Some(winner) = result.winner else {
        return match result.ended_by {
            EndedBy::Interrupted => "Interrupted by a restart".into(),
            EndedBy::Aborted => "Called off".into(),
            _ => "A tie".into(),
        };
    };
    let name = if winner == Side::B { black } else { white };
    let how = match (result.ended_by, result.margin) {
        (EndedBy::Passes, Some(margin)) => format!(" by {}", percent(margin)),
        (EndedBy::Resignation, _) => " by resignation".into(),
        (EndedBy::Time, _) => " on time".into(),
        (EndedBy::Abandonment, _) => " by abandonment".into(),
        _ => String::new(),
    };
    format!("{name} won{how}")
}

/// A share of the board as a percentage, to at most one decimal place: "6.7%", "12%".
fn percent(share: f64) -> String {
    let tenths = (share * 1000.0).round() / 10.0;
    format!("{tenths}%")
}

/// A name as it goes in an address.
fn percent_encoded(text: &str) -> String {
    text.bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                char::from(b).to_string()
            }
            _ => format!("%{b:02X}"),
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shares_are_said_as_words_ts_says_them() {
        assert_eq!(percent(0.067), "6.7%");
        assert_eq!(percent(0.12), "12%");
        assert_eq!(percent(0.0004), "0%");
    }

    #[test]
    fn a_board_is_drawn() {
        let stones = vec![
            Stone {
                x: 0.3,
                y: 0.3,
                color: Color::Black,
            },
            Stone {
                x: 0.7,
                y: 0.7,
                color: Color::White,
            },
            Stone {
                x: 0.3,
                y: 0.7,
                color: Color::White,
            },
        ];
        let position = Position::new(games::radius(9), stones, Color::Black);
        let png = paint::png(&position, Some((0.3, 0.7)));
        assert_eq!(&png[1..4], b"PNG");
    }
}
