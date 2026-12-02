//! Who has a game open: every tab joined to its room, playing or watching, and when each of the
//! game's players last had one there. A player whose last tab leaves is away until one of theirs
//! joins again. Nothing here knows the game; the room decides what being away means for it.

use std::time::Duration;

use tokio::time::Instant;

use crate::games::{BySide, Side};
use crate::sockets::Connection;

/// A tab in a room, and the side it plays: None for a watcher's.
struct Joined {
    connection: Connection,
    side: Option<Side>,
}

pub struct Attendance {
    tabs: Vec<Joined>,
    /// When each player's last tab left the game, or None while they have one on it.
    away_since: BySide<Option<Instant>>,
}

impl Attendance {
    /// Nobody here yet: both players away since `now`.
    pub fn new(now: Instant) -> Self {
        Self {
            tabs: Vec::new(),
            away_since: BySide {
                black: Some(now),
                white: Some(now),
            },
        }
    }

    /// Adds a tab, playing `side` or watching, unless it's here already. True if it brings its
    /// player back.
    pub fn join(&mut self, connection: &Connection, side: Option<Side>) -> bool {
        if !self
            .tabs
            .iter()
            .any(|tab| tab.connection.id == connection.id)
        {
            self.tabs.push(Joined {
                connection: connection.clone(),
                side,
            });
        }
        let Some(side) = side else {
            return false;
        };
        let back = self.away_since.of(side).is_some();
        self.away_since.set(side, None);
        back
    }

    /// The tab `id`, playing `side` or watching, has gone at `now`. True if it was its player's
    /// last, so they're away from now.
    pub fn leave(&mut self, id: u64, side: Option<Side>, now: Instant) -> bool {
        self.tabs.retain(|tab| tab.connection.id != id);
        let Some(side) = side else {
            return false;
        };
        // Checked, not assumed: a tab that stopped answering may have been let go already.
        let still_here = self.tabs.iter().any(|tab| tab.side == Some(side));
        if still_here || self.away_since.of(side).is_some() {
            return false;
        }
        self.away_since.set(side, Some(now));
        true
    }

    /// How long `side`'s player has been away at `now`, or None while they have a tab here.
    pub fn away_for(&self, side: Side, now: Instant) -> Option<Duration> {
        self.away_since
            .of(side)
            .map(|since| now.saturating_duration_since(since))
    }

    /// The one player here while the other is away, and how long the other has been away at `now`.
    pub fn alone(&self, now: Instant) -> Option<(Side, Duration)> {
        match (self.away_for(Side::B, now), self.away_for(Side::W, now)) {
            (None, Some(away)) => Some((Side::B, away)),
            (Some(away), None) => Some((Side::W, away)),
            _ => None,
        }
    }

    /// Sends a message, written as JSON, to every tab but `except`, if one is named, and forgets
    /// the tabs that have gone. A player whose last tab goes this way is marked away when the
    /// tab's socket closes, by `leave`.
    pub fn send_all(&mut self, json: &str, except: Option<u64>) {
        self.tabs.retain(|tab| {
            Some(tab.connection.id) == except || tab.connection.send_json(json.to_owned())
        });
    }

    /// Sends a message, written as JSON, to every tab whose side, None for a watcher's, `to`
    /// answers true for, and forgets the tabs that have gone, as `send_all` does.
    pub fn send_where(&mut self, json: &str, to: impl Fn(Option<Side>) -> bool) {
        self.tabs
            .retain(|tab| !to(tab.side) || tab.connection.send_json(json.to_owned()));
    }

    #[cfg(test)]
    pub fn tabs(&self) -> usize {
        self.tabs.len()
    }
}

#[cfg(test)]
mod tests {
    use std::time::Duration;

    use tokio::time::Instant;

    use super::Attendance;
    use crate::games::Side;
    use crate::sockets::test_connection;

    const SECOND: Duration = Duration::from_secs(1);

    #[tokio::test(start_paused = true)]
    async fn a_player_is_away_from_when_their_last_tab_leaves_until_one_joins() {
        let mut here = Attendance::new(Instant::now());
        let (black, _) = test_connection();
        let (white, _) = test_connection();
        assert_eq!(here.alone(Instant::now()), None, "nobody here yet");
        assert!(here.join(&black, Some(Side::B)), "Black arrives");
        assert!(here.join(&white, Some(Side::W)), "White arrives");
        assert!(
            !here.join(&white, Some(Side::W)),
            "joining again is no arrival"
        );

        assert!(here.leave(white.id, Some(Side::W), Instant::now()));
        tokio::time::advance(5 * SECOND).await;
        assert_eq!(here.away_for(Side::W, Instant::now()), Some(5 * SECOND));
        assert_eq!(here.alone(Instant::now()), Some((Side::B, 5 * SECOND)));
        assert!(here.join(&white, Some(Side::W)), "White is back");
        assert_eq!(here.alone(Instant::now()), None);
    }

    #[tokio::test(start_paused = true)]
    async fn a_player_with_another_tab_here_is_still_here() {
        let mut here = Attendance::new(Instant::now());
        let (white, _) = test_connection();
        let (white_again, _) = test_connection();
        here.join(&white, Some(Side::W));
        here.join(&white_again, Some(Side::W));
        assert!(!here.leave(white.id, Some(Side::W), Instant::now()));
        assert_eq!(here.away_for(Side::W, Instant::now()), None);
    }

    #[test]
    fn watchers_come_and_go_without_anyone_being_away() {
        let mut here = Attendance::new(Instant::now());
        let (watcher, _) = test_connection();
        assert!(!here.join(&watcher, None));
        assert!(!here.leave(watcher.id, None, Instant::now()));
        assert_eq!(here.tabs(), 0);
    }

    #[test]
    fn a_message_goes_to_every_tab_but_the_one_left_out() {
        let mut here = Attendance::new(Instant::now());
        let (one, mut told_one) = test_connection();
        let (other, mut told_other) = test_connection();
        here.join(&one, None);
        here.join(&other, None);
        here.send_all("{}", Some(one.id));
        assert!(told_one.try_recv().is_err());
        assert_eq!(told_other.try_recv().unwrap(), "{}");
    }

    #[test]
    fn a_message_can_go_to_the_players_tabs_alone() {
        let mut here = Attendance::new(Instant::now());
        let (black, mut told_black) = test_connection();
        let (watcher, mut told_watcher) = test_connection();
        here.join(&black, Some(Side::B));
        here.join(&watcher, None);
        here.send_where("{}", |side| side.is_some());
        assert_eq!(told_black.try_recv().unwrap(), "{}");
        assert!(told_watcher.try_recv().is_err());
    }
}
