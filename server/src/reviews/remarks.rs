//! What's said in a review. Its chat carries on from its game's: everything said in the game
//! comes first, each message at the move it was said after, along the game's own line. Then what's
//! said in the review, each remark at the node its sender was on. Anyone here with a name may talk,
//! a guest included, as in a game. A remark is saved before anyone hears of it.
//!
//! Besides what's said, a remark can be a link: someone started a review of their own from here
//! (`Remarked::Opened`).

use sqlx::PgPool;

use super::{column, from_column};
use crate::games::Game;
use crate::rooms::chat;
use crate::wire::{NodePath, PlayerName, Remark, Remarked};

#[derive(sqlx::FromRow)]
struct Row {
    name: String,
    guest: bool,
    at: Vec<i32>,
    moves: i32,
    text: Option<String>,
    opened: Option<String>,
}

impl From<Row> for Remark {
    fn from(row: Row) -> Self {
        let what = match (row.text, row.opened) {
            (Some(text), _) => Remarked::Said { text },
            (None, review) => Remarked::Opened {
                // The database holds exactly one of the two.
                review: review.unwrap_or_default(),
            },
        };
        Remark {
            by: PlayerName {
                name: row.name,
                guest: row.guest,
            },
            at: from_column(row.at),
            moves: usize::try_from(row.moves).expect("saved as a count of moves"),
            what,
        }
    }
}

/// Everything said in a review of `game`: the game's chat, then the review's own remarks. A review
/// without a game has only its own.
pub async fn load(db: &PgPool, review: i64, game: Option<&Game>) -> sqlx::Result<Vec<Remark>> {
    let said = match game {
        Some(game) => chat::load(db, game).await?,
        None => Vec::new(),
    };
    let mut remarks: Vec<Remark> = said
        .into_iter()
        .map(|said| Remark {
            by: said.by,
            at: NodePath::along_main_line(said.after_moves),
            moves: said.after_moves,
            what: Remarked::Said { text: said.text },
        })
        .collect();
    let rows: Vec<Row> = sqlx::query_as(
        "select player.name, player.guest, remark.at, remark.moves, remark.text, remark.opened
         from review_remark remark join player_shown player on player.id = remark.player
         where remark.review = $1
         order by remark.id",
    )
    .bind(review)
    .fetch_all(db)
    .await?;
    remarks.extend(rows.into_iter().map(Remark::from));
    Ok(remarks)
}

/// Saves a remark `player` made in a review, at `at`, `moves` moves in, and answers it as tabs are
/// sent it.
pub async fn save(
    db: &PgPool,
    review: i64,
    player: i64,
    at: &NodePath,
    moves: usize,
    what: &Remarked,
) -> sqlx::Result<Remark> {
    let (text, opened) = match what {
        Remarked::Said { text } => (Some(text.as_str()), None),
        Remarked::Opened { review } => (None, Some(review.as_str())),
    };
    let row: Row = sqlx::query_as(
        "with said as (
             insert into review_remark (review, player, at, moves, text, opened)
             values ($1, $2, $3, $4, $5, $6)
             returning player, at, moves, text, opened
         )
         select player.name, player.guest, said.at, said.moves, said.text, said.opened
         from said join player_shown player on player.id = said.player",
    )
    .bind(review)
    .bind(player)
    .bind(column(at))
    .bind(i32::try_from(moves).expect("far fewer moves than i32::MAX"))
    .bind(text)
    .bind(opened)
    .fetch_one(db)
    .await?;
    Ok(Remark::from(row))
}
