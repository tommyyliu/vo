//! Taking a move back. A player may ask to undo their own last move while it's their opponent's
//! turn, and the opponent may allow it or decline. One request for each move: once the opponent
//! declines, or plays on instead of answering, that move can't be asked about again. Any move may
//! be taken back, a first move included, but not while the board is being marked after two passes
//! (`marking`): resuming play comes first.
//!
//! A move taken back is deleted from the database, and the turn goes back to its player, with
//! their clock as it was before they made it, the increment it earned gone. The opponent keeps
//! the time they spent deciding, as if they'd moved. A game stays started (`Game::started`),
//! so taking back a second move doesn't bring back the first-move deadline.
//!
//! What's been asked lives in the room alone, as a rematch's asking does: a restart interrupts
//! the game anyway.

use sqlx::PgPool;
use tokio::time::Instant;

use super::{Room, fingerprint, time_left};
use crate::games::{self, Side};
use crate::wire::{Refusal, ToBrowser, UndoRequest};

impl Room {
    /// Asks, for `player`, to take back their move `number`, the last one.
    pub(super) async fn ask_undo(
        &mut self,
        db: &PgPool,
        player: Option<i64>,
        number: usize,
    ) -> Result<(), Refusal> {
        self.unless_out_of_time(db, Instant::now()).await?;
        let side = self.may_act(player)?;
        self.ask_undo_as(side, number)
    }

    /// Asks, for `side`, to take back their move `number`, and tells every tab. Asking again
    /// while it's asked does nothing.
    pub(super) fn ask_undo_as(&mut self, side: Side, number: usize) -> Result<(), Refusal> {
        self.unless_marking()?;
        if number != self.game.moves.len() {
            return Err(Refusal::OutOfDate);
        }
        // The last move is `side`'s when it's the other side's move.
        if number == 0 || side == self.to_move() {
            return Err(Refusal::NothingToUndo);
        }
        match self.undo_requests.get(&number) {
            Some(UndoRequest::Declined) => Err(Refusal::UndoDeclined),
            Some(UndoRequest::Asked) => Ok(()),
            None => {
                self.undo_requests.insert(number, UndoRequest::Asked);
                self.broadcast(&ToBrowser::Undo {
                    request: UndoRequest::Asked,
                });
                Ok(())
            }
        }
    }

    /// Lets `player`'s opponent take back their move `number`, as they asked: deleted from the
    /// database, then taken back here and told to every tab.
    pub(super) async fn allow_undo(
        &mut self,
        db: &PgPool,
        player: Option<i64>,
        number: usize,
    ) -> Result<(), Refusal> {
        let decided = Instant::now();
        self.unless_out_of_time(db, decided).await?;
        let side = self.may_act(player)?;
        self.may_answer_undo(side, number)?;
        if let Err(error) = games::take_back(db, &self.game, number).await {
            tracing::error!(game = self.game.id, number, %error, "couldn't take back a move");
            return Err(Refusal::NotSaved);
        }
        self.take_back(decided);
        self.broadcast(&ToBrowser::Undone {
            number,
            fingerprint: fingerprint(&self.position),
            clocks: self.clocks(),
            undo: self.undo_request(),
        });
        Ok(())
    }

    /// Doesn't let `player`'s opponent take back their move `number`, and tells every tab.
    pub(super) fn decline_undo(
        &mut self,
        player: Option<i64>,
        number: usize,
    ) -> Result<(), Refusal> {
        let side = self.may_act(player)?;
        self.may_answer_undo(side, number)?;
        self.undo_requests.insert(number, UndoRequest::Declined);
        self.broadcast(&ToBrowser::Undo {
            request: UndoRequest::Declined,
        });
        Ok(())
    }

    /// Whether `side` may answer a request to take back move `number`: it's the last, its
    /// player asked, and `side` is the one they asked, whose move it is.
    fn may_answer_undo(&self, side: Side, number: usize) -> Result<(), Refusal> {
        self.unless_marking()?;
        if number != self.game.moves.len() {
            return Err(Refusal::OutOfDate);
        }
        if side != self.to_move() || self.undo_requests.get(&number) != Some(&UndoRequest::Asked) {
            return Err(Refusal::NoUndoAsked);
        }
        Ok(())
    }

    /// Takes back the last move, deleted from the database already, the opponent having decided
    /// to allow it at `decided`. The time they took to decide is theirs, as if they'd moved.
    fn take_back(&mut self, decided: Instant) {
        let answering = self.to_move();
        let answering_left = self.time_left_at(decided).of(answering);
        let number = self.game.moves.len();
        let undo = self.undos.pop().expect("an undo for every move");
        self.position = rules::unplay(&self.position, &undo);
        self.game.moves.pop();
        self.undo_requests.remove(&number);
        self.resumed_after = self.resumed_after.filter(|&after| after < number);
        // The mover's clock as their move before this one left it.
        let mut left = time_left(&self.game);
        left.set(answering, answering_left);
        self.left = left;
        // The turn starts again as tabs are told, as it does after a move.
        self.turn_started = Instant::now();
        self.deadline_moved.notify_one();
    }

    /// A move is being played instead of an answer to the request to take back the move before
    /// it: playing on declines it.
    pub(super) fn decline_unanswered_undo(&mut self) {
        let last = self.game.moves.len();
        if self.undo_requests.get(&last) == Some(&UndoRequest::Asked) {
            self.undo_requests.insert(last, UndoRequest::Declined);
        }
    }

    /// What's become of a request to take back the last move, if one was made.
    pub(super) fn undo_request(&self) -> Option<UndoRequest> {
        self.undo_requests.get(&self.game.moves.len()).copied()
    }
}

#[cfg(test)]
mod tests {
    use std::time::Duration;

    use serde_json::json;

    use super::super::testing::{BLACK, CENTRE, CORNER, WHITE, game, heard};
    use super::super::{Room, fingerprint};
    use crate::games::{Clock, Move, Side, TimeLeft};
    use crate::sockets::test_connection;
    use crate::wire::{Refusal, UndoRequest};

    const FAR: Move = Move::Place { x: 0.8, y: 0.8 };

    #[test]
    fn a_player_may_ask_to_take_back_only_their_own_last_move() {
        let mut room = Room::new(game(&[CENTRE]), Vec::new());
        assert_eq!(
            room.ask_undo_as(Side::W, 1),
            Err(Refusal::NothingToUndo),
            "it's White's move"
        );
        assert_eq!(
            room.ask_undo_as(Side::B, 2),
            Err(Refusal::OutOfDate),
            "there's no move 2"
        );
        assert_eq!(room.ask_undo_as(Side::B, 1), Ok(()));
        assert_eq!(
            room.ask_undo_as(Side::B, 1),
            Ok(()),
            "asking again does nothing"
        );

        let mut nothing_played = Room::new(game(&[]), Vec::new());
        assert_eq!(
            nothing_played.ask_undo_as(Side::W, 0),
            Err(Refusal::NothingToUndo)
        );
    }

    #[test]
    fn every_tab_is_told_of_the_asking_and_the_answer_and_a_tab_joining_is_too() {
        let mut room = Room::new(game(&[CENTRE]), Vec::new());
        let (watcher, mut told) = test_connection();
        room.join(&watcher, None, rules::VERSION, 1, None);
        heard(&mut told);

        room.ask_undo_as(Side::B, 1).unwrap();
        assert_eq!(
            heard(&mut told),
            [json!({"type": "undo", "request": "asked"})]
        );
        let (late, mut sent) = test_connection();
        room.join(&late, None, rules::VERSION, 1, None);
        assert_eq!(heard(&mut sent)[0]["undo"], "asked");

        room.decline_undo(Some(WHITE), 1).unwrap();
        assert_eq!(
            heard(&mut told),
            [json!({"type": "undo", "request": "declined"})]
        );
    }

    #[test]
    fn only_the_one_asked_answers_and_a_move_declined_is_not_asked_about_again() {
        let mut room = Room::new(game(&[CENTRE]), Vec::new());
        assert_eq!(
            room.decline_undo(Some(WHITE), 1),
            Err(Refusal::NoUndoAsked),
            "nothing asked"
        );
        room.ask_undo_as(Side::B, 1).unwrap();
        assert_eq!(
            room.decline_undo(Some(BLACK), 1),
            Err(Refusal::NoUndoAsked),
            "not their own"
        );
        assert_eq!(room.decline_undo(None, 1), Err(Refusal::Watching));
        assert_eq!(room.decline_undo(Some(WHITE), 0), Err(Refusal::OutOfDate));
        room.decline_undo(Some(WHITE), 1).unwrap();
        assert_eq!(room.ask_undo_as(Side::B, 1), Err(Refusal::UndoDeclined));
    }

    #[test]
    fn playing_on_instead_of_answering_declines() {
        let mut room = Room::new(game(&[CENTRE]), Vec::new());
        room.decline_unanswered_undo();
        assert_eq!(room.undo_request(), None, "nothing asked, nothing declined");
        room.ask_undo_as(Side::B, 1).unwrap();
        room.decline_unanswered_undo();
        assert_eq!(room.undo_request(), Some(UndoRequest::Declined));
    }

    #[tokio::test(start_paused = true)]
    async fn a_move_taken_back_gives_back_its_players_time_but_not_the_time_spent_deciding() {
        const BASE: Duration = Clock::STANDARD.base;
        let mut played = game(&[CENTRE, CORNER, FAR]);
        // Black took 5 seconds over move 3, and earned the increment.
        let black_after = BASE - Duration::from_secs(5) + Clock::STANDARD.increment;
        played.moves[2].left = black_after;
        let mut room = Room::new(played, Vec::new());
        assert_eq!(room.left.of(Side::B), black_after);
        room.ask_undo_as(Side::B, 3).unwrap();

        tokio::time::advance(Duration::from_secs(7)).await;
        room.take_back(tokio::time::Instant::now());
        assert_eq!(room.game.moves.len(), 2);
        assert_eq!(fingerprint(&room.position), room.game.moves[1].fingerprint);
        assert_eq!(room.to_move(), Side::B);
        assert_eq!(
            room.left,
            TimeLeft {
                black: BASE,
                white: BASE - Duration::from_secs(7)
            },
            "Black's clock as before move 3; White's less the time White spent deciding"
        );
        assert_eq!(room.running(), Some(Side::B));
        assert_eq!(
            room.undo_request(),
            None,
            "move 2 is White's, and nobody asked about it"
        );
    }

    #[tokio::test(start_paused = true)]
    async fn a_game_stays_started_when_its_second_move_is_taken_back() {
        let mut room = Room::new(game(&[CENTRE, CORNER]), Vec::new());
        room.ask_undo_as(Side::W, 2).unwrap();
        room.take_back(tokio::time::Instant::now());
        assert!(room.game.started);
        assert_eq!(
            room.running(),
            Some(Side::W),
            "White's clock runs, not a first-move deadline"
        );
    }

    #[test]
    fn a_move_declined_before_is_still_declined_when_it_is_last_again() {
        let mut room = Room::new(game(&[CENTRE, CORNER, FAR]), Vec::new());
        // White asked to take back move 2, and Black played move 3 instead.
        room.undo_requests.insert(2, UndoRequest::Declined);
        room.ask_undo_as(Side::B, 3).unwrap();
        room.take_back(tokio::time::Instant::now());
        assert_eq!(room.undo_request(), Some(UndoRequest::Declined));
        assert_eq!(room.ask_undo_as(Side::W, 2), Err(Refusal::UndoDeclined));
    }
}
