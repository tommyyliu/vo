//! Marking dead stones, once both players have passed. Two passes in a row no longer end a game:
//! they stop play, and both players mark the groups they think are dead. The game ends when both
//! accept the same marks, scored without the stones marked (`rules::Analysis::without`), the land
//! they held going to the stones now nearest, as if captured. A player who disagrees resumes
//! play, which takes back both passes, so the board settles it; and so does marking running out,
//! after `MARKING_TIME`.
//!
//! A board is marked once. If both pass again with nothing played since play resumed, the game
//! ends, scored as the board stands, every stone on it alive: otherwise a player who's losing could
//! pass and resume for ever, as it costs no time. It's how the American Go Association has it too.
//!
//! A mark names a whole group, and either player may mark any group, their own included. Every
//! change to the marks gives them a new version and clears both accepts, so nobody can slip a mark
//! past an accept, and an accept names the version it agrees to, so one that crosses a change
//! agrees to nothing.
//!
//! The clocks stop while marking goes on. Resuming takes back both passes as taking a move back
//! does (`undo`): the clocks go back to where the moves before the passes left them, the
//! increments the passes earned gone, so passing and resuming over and over gains no time. A
//! player who leaves is seen to as in play: once they've been away long enough, the other may
//! claim the win. Nothing of marking is saved until the players agree, as with taking a move
//! back: a restart interrupts the game anyway.

use std::collections::BTreeSet;
use std::time::Duration;

use rules::{Analysis, Position};
use sqlx::PgPool;
use tokio::time::Instant;

use super::{Room, fingerprint, millis, time_left};
use crate::games::{self, BySide, EndedBy, GameResult, Side};
use crate::wire::{self, Refusal, ToBrowser};

/// How long the players have to agree on the marks before play resumes by itself.
pub(super) const MARKING_TIME: Duration = Duration::from_secs(90);

/// `MARKING_TIME`, unless a debug build is told otherwise by `VO_MARKING_SECONDS`, which the
/// end-to-end tests set to see marking run out without waiting for it (client/e2e/marking.mjs).
fn marking_time() -> Duration {
    let asked = std::env::var("VO_MARKING_SECONDS").ok();
    match asked.and_then(|seconds| seconds.parse().ok()) {
        Some(seconds) if cfg!(debug_assertions) => Duration::from_secs(seconds),
        _ => MARKING_TIME,
    }
}

/// The marking of dead stones going on.
pub(super) struct Marking {
    /// The stones marked dead, as indices into the position's stones: whole groups.
    dead: BTreeSet<usize>,
    /// Goes up with every change to `dead`.
    version: u32,
    /// Which sides have accepted `dead` as it stands at `version`.
    accepted: BySide<bool>,
    /// When marking runs out, and play resumes.
    until: Instant,
    /// The position as both passed, analysed: its groups.
    analysis: Analysis,
}

impl Marking {
    fn new(position: &Position, now: Instant) -> Self {
        Self {
            dead: BTreeSet::new(),
            version: 0,
            accepted: BySide {
                black: false,
                white: false,
            },
            until: now + marking_time(),
            analysis: Analysis::new(position),
        }
    }

    fn dead(&self) -> Vec<usize> {
        self.dead.iter().copied().collect()
    }

    /// The marking as it stands at `now`, for a tab.
    fn shown(&self, now: Instant) -> wire::Marking {
        wire::Marking {
            dead: self.dead(),
            version: self.version,
            accepted: [Side::B, Side::W]
                .into_iter()
                .filter(|&side| self.accepted.of(side))
                .collect(),
            left_ms: millis(self.until.saturating_duration_since(now)),
        }
    }
}

impl Room {
    /// Two passes have stopped play: marking starts, or the game ends if this board has been marked
    /// already. If that can't be saved, it's marked again, so the players can still end it.
    pub(super) async fn both_passed(&mut self, db: &PgPool) {
        let ended = self.marked_already() && self.end_without(db, &[]).await.is_ok();
        if !ended {
            self.start_marking(Instant::now());
        }
    }

    /// Whether the board as it stands has been marked without agreement: only passes have been
    /// made since play resumed.
    fn marked_already(&self) -> bool {
        let passes = self.position.consecutive_passes() as usize;
        self.resumed_after == Some(self.game.moves.len() - passes)
    }

    /// Starts marking at `now`, and tells every tab.
    fn start_marking(&mut self, now: Instant) {
        let marking = Marking::new(&self.position, now);
        let shown = marking.shown(now);
        self.marking = Some(marking);
        self.deadline_moved.notify_one();
        self.broadcast(&ToBrowser::Marking { marking: shown });
    }

    /// The marking going on, as it stands at `now`, for a tab. None while play goes on.
    pub(super) fn marking_shown(&self, now: Instant) -> Option<wire::Marking> {
        self.marking.as_ref().map(|marking| marking.shown(now))
    }

    /// How long from `now` until marking runs out. None while play goes on.
    pub(super) fn until_marked(&self, now: Instant) -> Option<Duration> {
        let marking = self.marking.as_ref()?;
        Some(marking.until.saturating_duration_since(now))
    }

    /// Refuses what play does, a move or taking one back, while the board is being marked.
    pub(super) fn unless_marking(&self) -> Result<(), Refusal> {
        match self.marking {
            Some(_) => Err(Refusal::Marking),
            None => Ok(()),
        }
    }

    /// Marks the group of `stone` dead, or alive again, for `player`.
    pub(super) fn mark(
        &mut self,
        player: Option<i64>,
        stone: usize,
        dead: bool,
    ) -> Result<(), Refusal> {
        self.may_act(player)?;
        self.mark_as(stone, dead)
    }

    /// Marks the group of `stone` dead, or alive again. If that changes the marks, they get a new
    /// version and both accepts are cleared, and every tab is told.
    fn mark_as(&mut self, stone: usize, dead: bool) -> Result<(), Refusal> {
        let marking = self.marking.as_mut().ok_or(Refusal::NotMarking)?;
        let group = marking.analysis.group_of(stone);
        if group.is_empty() {
            return Err(Refusal::NoSuchStone);
        }
        let mut changed = false;
        for stone in group {
            changed |= if dead {
                marking.dead.insert(stone)
            } else {
                marking.dead.remove(&stone)
            };
        }
        if changed {
            marking.version += 1;
            marking.accepted = BySide {
                black: false,
                white: false,
            };
            self.tell_marking();
        }
        Ok(())
    }

    /// Accepts the marks as they stood at `version`, for `player`. Once both sides accept the same
    /// marks, the game ends, scored without them.
    pub(super) async fn accept(
        &mut self,
        db: &PgPool,
        player: Option<i64>,
        version: u32,
    ) -> Result<(), Refusal> {
        let side = self.may_act(player)?;
        if self.accept_as(side, version)? {
            self.agree(db).await?;
        }
        Ok(())
    }

    /// Accepts, for `side`, the marks as they stood at `version`, and tells every tab. Marks
    /// changed since aren't accepted: the tab hears of the change, and its player looks again.
    /// True once both sides have accepted the marks as they stand.
    fn accept_as(&mut self, side: Side, version: u32) -> Result<bool, Refusal> {
        let marking = self.marking.as_mut().ok_or(Refusal::NotMarking)?;
        if version != marking.version {
            return Ok(false);
        }
        if !marking.accepted.of(side) {
            marking.accepted.set(side, true);
            self.tell_marking();
        }
        let accepted = &self.marking.as_ref().expect("marking").accepted;
        Ok(accepted.black && accepted.white)
    }

    /// Ends the game as both players agreed: without the stones they marked.
    async fn agree(&mut self, db: &PgPool) -> Result<(), Refusal> {
        let dead = self.marking.as_ref().ok_or(Refusal::NotMarking)?.dead();
        self.end_without(db, &dead).await
    }

    /// Ends the game, both players having passed: scored without the stones `dead`, saved with
    /// them, and told.
    async fn end_without(&mut self, db: &PgPool, dead: &[usize]) -> Result<(), Refusal> {
        let outcome = Analysis::without(&self.position, dead).outcome;
        let result = GameResult {
            ended_by: EndedBy::Passes,
            winner: outcome.winner.map(Side::from),
            margin: Some(outcome.margin),
        };
        self.finish(db, result, Instant::now(), dead).await
    }

    /// Leaves marking for `player`, who doesn't agree, and plays on.
    pub(super) async fn resume(&mut self, db: &PgPool, player: Option<i64>) -> Result<(), Refusal> {
        self.may_act(player)?;
        self.resume_play(db).await
    }

    /// Leaves marking, both passes taken back: deleted from the database, then taken back here,
    /// and every tab told. The turn goes to the player who passed first, with the clocks as the
    /// moves before the passes left them.
    pub(super) async fn resume_play(&mut self, db: &PgPool) -> Result<(), Refusal> {
        if self.marking.is_none() {
            return Err(Refusal::NotMarking);
        }
        let number = self.game.moves.len();
        if let Err(error) = games::take_back(db, &self.game, number - 1).await {
            tracing::error!(game = self.game.id, number, %error, "couldn't take back the passes");
            return Err(Refusal::NotSaved);
        }
        self.take_back_passes();
        self.broadcast(&ToBrowser::Resumed {
            number,
            fingerprint: fingerprint(&self.position),
            clocks: self.clocks(),
        });
        Ok(())
    }

    /// Takes back the two passes that started marking, deleted from the database already, and
    /// leaves marking. The room is then as it would be opened on the moves before the passes.
    fn take_back_passes(&mut self) {
        for _ in 0..2 {
            let number = self.game.moves.len();
            let undo = self.undos.pop().expect("an undo for every move");
            self.position = rules::unplay(&self.position, &undo);
            self.game.moves.pop();
            self.undo_requests.remove(&number);
        }
        self.marking = None;
        self.resumed_after = Some(self.game.moves.len());
        self.left = time_left(&self.game);
        // The turn starts again as tabs are told, as it does after a move.
        self.turn_started = Instant::now();
        self.deadline_moved.notify_one();
    }

    /// Tells every tab the marking as it now stands.
    fn tell_marking(&mut self) {
        if let Some(marking) = self.marking_shown(Instant::now()) {
            self.broadcast(&ToBrowser::Marking { marking });
        }
    }
}

#[cfg(test)]
mod tests {
    use std::time::Duration;

    use serde_json::json;
    use tokio::time::Instant;

    use super::super::testing::{BLACK, CENTRE, CORNER, WHITE, game, heard};
    use super::super::{Room, Wait, fingerprint};
    use super::MARKING_TIME;
    use crate::games::{Move, Side, TimeLeft};
    use crate::sockets::test_connection;
    use crate::wire::Refusal;

    /// How long White thinks before the pass that starts marking, in `marking()`.
    const WHITE_THINKS: Duration = Duration::from_secs(5);

    /// A room whose players have each placed a stone and then both passed, so it's marking.
    /// White's pass is played as `play` plays it, but for saving it, which needs a database.
    async fn marking() -> Room {
        let mut room = Room::new(game(&[CENTRE, CORNER, Move::Pass]), Vec::new());
        tokio::time::advance(WHITE_THINKS).await;
        let played = room.check_move(Some(WHITE), 4, Move::Pass).unwrap();
        let saved = room.saved_move(Move::Pass, &played, Instant::now());
        room.moved(4, played, saved);
        room.start_marking(Instant::now());
        room
    }

    /// Plays `chosen` for the side to move, but for saving it.
    fn play(room: &mut Room, chosen: Move) {
        let number = room.game.moves.len() + 1;
        let player = [BLACK, WHITE][(number - 1) % 2];
        let played = room.check_move(Some(player), number, chosen).unwrap();
        let saved = room.saved_move(chosen, &played, Instant::now());
        room.moved(number, played, saved);
    }

    #[tokio::test(start_paused = true)]
    async fn two_passes_stop_play_and_the_clocks_for_marking() {
        let mut room = marking().await;
        assert!(room.marking.is_some());
        assert_eq!(room.clocks().running, None, "the clocks stop");
        assert_eq!(
            room.check_move(Some(BLACK), 5, CENTRE).err(),
            Some(Refusal::Marking),
            "no move is played while marking"
        );
        assert_eq!(room.ask_undo_as(Side::W, 4), Err(Refusal::Marking));
        assert_eq!(room.deadline_in(Instant::now()), None);
        let Wait::For(wait) = room.next_wait(Instant::now()) else {
            panic!("marking has a deadline of its own");
        };
        assert_eq!(wait, MARKING_TIME);
    }

    #[tokio::test(start_paused = true)]
    async fn a_mark_names_a_whole_group_and_every_tab_hears_it() {
        let mut room = marking().await;
        let (watcher, mut told) = test_connection();
        room.join(&watcher, None, rules::VERSION, 4, None);
        assert_eq!(heard(&mut told)[0]["marking"]["version"], 0);

        room.mark_as(1, true).unwrap();
        let said = heard(&mut told);
        assert_eq!(said.len(), 1);
        assert_eq!(said[0]["type"], "marking");
        assert_eq!(said[0]["marking"]["dead"], json!([1]));
        assert_eq!(said[0]["marking"]["version"], 1);

        room.mark_as(1, true).unwrap();
        assert!(
            heard(&mut told).is_empty(),
            "marking it again changes nothing"
        );
        room.mark_as(1, false).unwrap();
        assert_eq!(heard(&mut told)[0]["marking"]["dead"], json!([]));
        assert_eq!(room.mark_as(2, true), Err(Refusal::NoSuchStone));
    }

    #[tokio::test(start_paused = true)]
    async fn a_change_clears_both_accepts_and_a_stale_accept_does_nothing() {
        let mut room = marking().await;
        room.mark_as(1, true).unwrap();
        assert_eq!(room.accept_as(Side::B, 1), Ok(false));
        room.mark_as(0, true).unwrap();
        let shown = room.marking_shown(Instant::now()).unwrap();
        assert!(
            shown.accepted.is_empty(),
            "the change cleared Black's accept"
        );
        assert_eq!(shown.version, 2);

        assert_eq!(room.accept_as(Side::W, 1), Ok(false), "version 1 is gone");
        assert!(
            room.marking_shown(Instant::now())
                .unwrap()
                .accepted
                .is_empty()
        );

        assert_eq!(room.accept_as(Side::W, 2), Ok(false));
        assert_eq!(room.accept_as(Side::B, 2), Ok(true), "both agree");
    }

    #[tokio::test(start_paused = true)]
    async fn only_the_players_mark_and_only_while_marking() {
        let mut room = marking().await;
        assert_eq!(room.mark(None, 0, true), Err(Refusal::Watching));
        assert_eq!(room.mark(Some(BLACK), 0, true), Ok(()));

        let mut playing = Room::new(game(&[CENTRE, CORNER]), Vec::new());
        assert_eq!(playing.mark(Some(BLACK), 0, true), Err(Refusal::NotMarking));
        assert_eq!(playing.accept_as(Side::B, 0), Err(Refusal::NotMarking));
    }

    #[tokio::test(start_paused = true)]
    async fn resuming_takes_back_both_passes_and_the_time_they_earned() {
        let mut room = marking().await;
        let increment = room.game.clock.increment;
        // As the moves before the passes left the clocks: these are the saved ones.
        let before = TimeLeft {
            black: room.game.moves[0].left,
            white: room.game.moves[1].left,
        };
        assert_eq!(
            room.time_left_at(Instant::now()).white,
            before.white - WHITE_THINKS + increment,
            "White's pass took their thinking and earned an increment"
        );
        tokio::time::advance(Duration::from_secs(40)).await;
        room.take_back_passes();
        assert!(room.marking.is_none());
        assert_eq!(room.game.moves.len(), 2);
        assert_eq!(room.position.consecutive_passes(), 0);
        assert_eq!(room.to_move(), Side::B, "the first to pass moves");
        assert_eq!(room.clocks().running, Some(Side::B));
        assert_eq!(
            room.time_left_at(Instant::now()),
            before,
            "the passes are taken back with their time, and marking took none"
        );
        assert_eq!(fingerprint(&room.position), room.game.moves[1].fingerprint);
    }

    #[tokio::test(start_paused = true)]
    async fn a_board_is_marked_once() {
        let mut room = marking().await;
        assert!(!room.marked_already(), "the first time both pass on it");
        room.take_back_passes();
        assert!(room.marked_already());
        play(&mut room, Move::Pass);
        play(&mut room, Move::Pass);
        assert!(room.marked_already(), "nothing but passes since");
    }

    #[tokio::test(start_paused = true)]
    async fn a_stone_played_since_play_resumed_makes_it_another_board() {
        const FAR: Move = Move::Place { x: 0.8, y: 0.8 };
        let mut room = marking().await;
        room.take_back_passes();
        play(&mut room, FAR);
        assert!(!room.marked_already());
        play(&mut room, Move::Pass);
        play(&mut room, Move::Pass);
        assert!(!room.marked_already());
    }

    #[tokio::test(start_paused = true)]
    async fn marking_running_out_falls_due() {
        let mut room = marking().await;
        tokio::time::advance(MARKING_TIME).await;
        assert!(matches!(room.next_wait(Instant::now()), Wait::MarkingOver));
    }

    #[tokio::test(start_paused = true)]
    async fn a_player_who_leaves_while_marking_can_have_the_win_claimed() {
        let mut room = marking().await;
        let (black, _b) = test_connection();
        let (white, _w) = test_connection();
        room.join(&black, Some(BLACK), rules::VERSION, 4, None);
        room.join(&white, Some(WHITE), rules::VERSION, 4, None);
        room.leave(white.id, Some(WHITE), Instant::now());
        tokio::time::advance(super::super::CLAIM_AFTER).await;
        assert_eq!(room.claimable(Instant::now()), Some(Side::B));
    }
}
