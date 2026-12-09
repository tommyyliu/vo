//! What the room's tests share: two players, a game built in memory with moves already played,
//! a couple of moves, and what a tab has been sent.

use serde_json::Value;
use tokio::sync::mpsc::UnboundedReceiver;

use super::{apply, fingerprint, starting_position};
use crate::auth::Player;
use crate::games::{self, Clock, Game, Move, SavedMove};

pub const BLACK: i64 = 1;
pub const WHITE: i64 = 2;

pub const CENTRE: Move = Move::Place { x: 0.5, y: 0.5 };
pub const CORNER: Move = Move::Place { x: 0.2, y: 0.2 };

fn player(id: i64) -> Player {
    Player {
        id,
        name: format!("Player {id}"),
        guest: true,
    }
}

/// A size 9 game between `BLACK` and `WHITE` with these moves played, each saved with the
/// fingerprint it leads to.
pub fn game(moves: &[Move]) -> Game {
    let mut game = Game {
        id: 7,
        black: player(BLACK),
        white: player(WHITE),
        size: 9,
        komi: games::komi(9),
        clock: Clock::STANDARD,
        moves: Vec::new(),
        started: false,
        result: None,
        dead: Vec::new(),
        stopped: None,
        rated: false,
        ratings: None,
        by_link: false,
    };
    let mut position = starting_position(&game);
    for &chosen in moves {
        position = apply(&position, chosen).expect("a legal move").position;
        let saved = SavedMove {
            chosen,
            fingerprint: fingerprint(&position),
            left: Clock::STANDARD.base,
        };
        game.moves.push(saved);
    }
    game.started = game.moves.len() >= games::STARTING_MOVE;
    game
}

/// Every message a tab has been sent since last asked, each as JSON.
pub fn heard(sent: &mut UnboundedReceiver<String>) -> Vec<Value> {
    std::iter::from_fn(|| sent.try_recv().ok())
        .map(|text| serde_json::from_str(&text).unwrap())
        .collect()
}
