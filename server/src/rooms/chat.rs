//! What's said in a game. Anyone with a name may talk in it: its players, and anyone watching, a
//! guest included. While the game goes on, the players see only what the players said, and the
//! watchers only what the watchers said, so each can talk without the other reading along; once
//! it's over, everyone sees everything. A message is saved before anyone hears of it, as a move is.

use sqlx::PgPool;

use crate::games::{Game, Side};
use crate::wire::{PlayerName, Refusal, Said};

/// The most a message may say, in characters. client/src/lib/live/GameChat.svelte holds to it too.
pub const LONGEST: usize = 500;

/// Whether a tab sees a message: one playing `viewer`, or watching when that's None, while the
/// game goes on, or once it's `over`.
pub fn sees(viewer: Option<Side>, said: &Said, over: bool) -> bool {
    over || viewer.is_some() == said.side.is_some()
}

/// A message's text as it's said, without the space around it, if it may be: it says something,
/// and not more than `LONGEST` characters.
pub fn checked(text: &str) -> Result<&str, Refusal> {
    let text = text.trim();
    if text.is_empty() {
        Err(Refusal::EmptyMessage)
    } else if text.chars().count() > LONGEST {
        Err(Refusal::LongMessage)
    } else {
        Ok(text)
    }
}

#[derive(sqlx::FromRow)]
struct Row {
    player: i64,
    name: String,
    guest: bool,
    after_moves: i32,
    text: String,
}

impl Row {
    fn said_in(self, game: &Game) -> Said {
        Said {
            by: PlayerName {
                name: self.name,
                guest: self.guest,
            },
            side: game.side_of(Some(self.player)),
            after_moves: usize::try_from(self.after_moves).expect("saved as a count of moves"),
            text: self.text,
        }
    }
}

/// Everything said in a game, in the order it was said.
pub async fn load(db: &PgPool, game: &Game) -> sqlx::Result<Vec<Said>> {
    let rows: Vec<Row> = sqlx::query_as(
        "select message.player, player.name, player.guest, message.after_moves, message.text
         from message join player_shown player on player.id = message.player
         where message.game = $1
         order by message.id",
    )
    .bind(game.id)
    .fetch_all(db)
    .await?;
    Ok(rows.into_iter().map(|row| row.said_in(game)).collect())
}

/// Saves what `player` said in a game after `after_moves` moves, and answers it as tabs are sent it.
pub async fn save(
    db: &PgPool,
    game: &Game,
    player: i64,
    after_moves: usize,
    text: &str,
) -> sqlx::Result<Said> {
    let row: Row = sqlx::query_as(
        "with said as (
             insert into message (game, player, after_moves, text) values ($1, $2, $3, $4)
             returning player, after_moves, text
         )
         select said.player, player.name, player.guest, said.after_moves, said.text
         from said join player_shown player on player.id = said.player",
    )
    .bind(game.id)
    .bind(player)
    .bind(i32::try_from(after_moves).expect("a game has far fewer moves than i32::MAX"))
    .bind(text)
    .fetch_one(db)
    .await?;
    Ok(row.said_in(game))
}

#[cfg(test)]
mod tests {
    use super::{LONGEST, checked, sees};
    use crate::games::Side;
    use crate::wire::{PlayerName, Refusal, Said};

    fn said_by(side: Option<Side>) -> Said {
        Said {
            by: PlayerName {
                name: "ann".into(),
                guest: false,
            },
            side,
            after_moves: 3,
            text: "hi".into(),
        }
    }

    #[test]
    fn while_the_game_goes_on_players_and_watchers_each_see_their_own() {
        let (players, watchers) = (said_by(Some(Side::B)), said_by(None));
        assert!(sees(Some(Side::W), &players, false), "the other player");
        assert!(!sees(None, &players, false), "not a watcher");
        assert!(sees(None, &watchers, false), "another watcher");
        assert!(!sees(Some(Side::B), &watchers, false), "not a player");
    }

    #[test]
    fn once_it_is_over_everyone_sees_everything() {
        for viewer in [Some(Side::B), Some(Side::W), None] {
            assert!(sees(viewer, &said_by(Some(Side::B)), true));
            assert!(sees(viewer, &said_by(None), true));
        }
    }

    #[test]
    fn a_message_says_something_and_not_too_much() {
        assert_eq!(checked("  good game \n"), Ok("good game"));
        assert_eq!(checked(" \n "), Err(Refusal::EmptyMessage));
        let longest = "é".repeat(LONGEST);
        assert_eq!(
            checked(&longest),
            Ok(longest.as_str()),
            "counted in characters"
        );
        assert_eq!(checked(&format!("{longest}!")), Err(Refusal::LongMessage));
    }
}
