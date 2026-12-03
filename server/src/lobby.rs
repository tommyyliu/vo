//! The lobby: everyone with the Play page open, the games they're searching for, and the links
//! whose makers are waiting on them. The design is the doc "Finding a game: the clean flow".
//!
//! Play online is automatch. A search pairs with the oldest search that fits it, on the same size
//! of board, not asking for the same side, and asking for the same kind of game, rated or casual
//! (only an account may ask for rated); or it waits until one does. Nobody else sees it: a page
//! is told only about its own search.
//!
//! You wait on the page that shows you're waiting. A search lives in memory, tied to the
//! connection of the Play page that made it, and goes the moment that page does: leaving it,
//! reloading or losing the connection ends the search. Each tab searches on its own. A link is a
//! row in the database, because it has an address, but it can be accepted only while its maker's
//! page for it is connected. That page offers it again every time it connects.
//!
//! A Play page names itself with a tab id each time it connects, the same one for as long as the
//! page lasts. If the news that its game began is lost with its connection, the page hears of the
//! game when it connects again: the lobby remembers, for a minute, which tab it paired into which
//! game. And once a page is paired, it's done here: whatever else it asks is answered with its
//! game, so a slow notice can't let one tab start two games.
//!
//! Everything happens under one lock, the database insert that starts a game included, so two
//! people pressing at once meet, and nothing is taken twice. The lock is the lobby's own: every
//! method of `Lobby` takes it, does its work and lets go, so nothing outside this file decides
//! anything while holding it. Inside, `Waiting` handles the in-memory state and notifications,
//! and `Lobby` starts games in the database. The tests at the bottom exercise `Waiting`.

use std::sync::Arc;
use std::time::Duration;

use axum::extract::{Path, Query, State, WebSocketUpgrade};
use axum::http::HeaderMap;
use axum::response::{IntoResponse, Response};
use serde::Deserialize;
use tokio::sync::Mutex;
use tokio::time::Instant;

use crate::App;
use crate::auth::{self, Player};
use crate::challenges::{self, Acceptance, LinkState};
use crate::errors::{ApiResult, internal};
use crate::games::{self, Clock, ColorChoice, EndedBy, Side};
use crate::rooms;
use crate::sockets::{self, Connection};
use crate::wire::{FromPlay, LobbyRefusal, Notice, Searching, ToPlay};

/// How long the lobby remembers which tab it paired into which game.
const REMEMBERED: Duration = Duration::from_secs(60);

/// The lobby, shared by every request.
#[derive(Clone, Default)]
pub struct Lobby(Arc<Mutex<Waiting>>);

/// Who's waiting, and for what.
#[derive(Default)]
struct Waiting {
    /// Every Play page that's connected, in the order they arrived.
    play: Vec<PlayPage>,
    /// Every page a link's maker has open, waiting for their friend.
    links: Vec<LinkPage>,
    /// The games started here lately, for tabs whose news of them was lost.
    paired: Vec<Paired>,
}

struct PlayPage {
    connection: Connection,
    /// The page's own id, kept across its connections. None from a page that sent none.
    tab: Option<String>,
    /// Who the page's socket speaks for: None when nobody is signed in there.
    player: Option<Player>,
    status: PlayStatus,
}

impl PlayPage {
    fn search(&self) -> Option<&Search> {
        match &self.status {
            PlayStatus::Searching(search) => Some(search),
            PlayStatus::Idle | PlayStatus::Paired(_) => None,
        }
    }
}

enum PlayStatus {
    Idle,
    Searching(Search),
    Paired(i64),
}

struct Search {
    size: i32,
    color: ColorChoice,
    /// Whether it asks for a rated game.
    rated: bool,
    since: Instant,
}

/// A tab the lobby paired into a game.
struct Paired {
    tab: String,
    player: i64,
    game: i64,
    when: Instant,
}

struct LinkPage {
    connection: Connection,
    link: String,
}

/// What a Play page's message comes to, once the lobby has looked at it.
#[derive(Debug, PartialEq)]
enum Decision {
    /// Nothing more to do: it's done, or answered.
    Done,
    /// Start a game between the page that was waiting and the page whose search fits it.
    Pair {
        waiter: usize,
        taker: usize,
        size: i32,
        /// The side the waiter takes. Either, when neither of them minded.
        waiter_plays: ColorChoice,
        /// Whether both asked for a rated game, which only accounts can.
        rated: bool,
    },
}

#[derive(Deserialize)]
pub struct PlayPageId {
    tab: Option<String>,
}

/// Opens a Play page's socket. Anyone may open one; searching needs a player.
pub async fn play_socket(
    ws: WebSocketUpgrade,
    State(app): State<App>,
    Query(PlayPageId { tab: page }): Query<PlayPageId>,
    headers: HeaderMap,
) -> Response {
    let player = match auth::signed_in(&app.db, &headers).await {
        Ok(player) => player,
        Err(error) => return internal(error).into_response(),
    };
    // A page of ours sends a short random id; anything else is no id at all.
    let page = page.filter(|id| id.len() <= 64);
    // The games this tab was paired into while it was away, and how each now stands.
    let missed = match (&page, &player) {
        (Some(page), Some(player)) => app.lobby.missed(page, player.id).await,
        _ => Vec::new(),
    };
    let missed = match games::endings(&app.db, &missed).await {
        Ok(missed) => missed,
        Err(error) => return internal(error).into_response(),
    };
    let with = |ending: Option<EndedBy>| -> Vec<i64> {
        missed
            .iter()
            .filter(|&&(_, ended_by)| ended_by == ending)
            .map(|&(game, _)| game)
            .collect()
    };
    let hello = ToPlay::Hello {
        player: player.as_ref().map(Player::shown),
        started: with(None),
        called_off: with(Some(EndedBy::Aborted)),
    };
    ws.on_upgrade(move |socket| async move {
        let (me, mut tab) = sockets::open(socket);
        me.send(&hello);
        app.lobby.arrive(me.clone(), page, player).await;

        while let Some(text) = tab.next_text().await {
            // Anything else isn't from a page of ours, and is ignored.
            if let Ok(message) = serde_json::from_str::<FromPlay>(&text)
                && let Err(reason) = app.lobby.handle(&app, me.id, message).await
            {
                me.send(&ToPlay::Refused { reason });
            }
        }

        app.lobby.leave(me.id).await;
    })
}

/// Opens the socket of a link's page for its maker, who waits there for their friend. The link
/// can be accepted only while a socket like this is connected.
pub async fn link_socket(
    ws: WebSocketUpgrade,
    State(app): State<App>,
    Path(link): Path<String>,
    headers: HeaderMap,
) -> Response {
    let player = match auth::require_player(&app.db, &headers).await {
        Ok(player) => player,
        Err(refusal) => return refusal.into_response(),
    };
    ws.on_upgrade(move |socket| async move {
        let (me, mut tab) = sockets::open(socket);
        app.lobby
            .offer_link(&app, me.clone(), player.id, &link)
            .await;
        // The page sends nothing here, so this just keeps the socket open until it goes.
        while tab.next_text().await.is_some() {}
        app.lobby.withdraw_link(me.id).await;
    })
}

impl Lobby {
    async fn arrive(&self, connection: Connection, tab: Option<String>, player: Option<Player>) {
        self.0.lock().await.arrive(connection, tab, player);
    }

    async fn leave(&self, page: u64) {
        self.0.lock().await.leave(page);
    }

    async fn missed(&self, tab: &str, player: i64) -> Vec<i64> {
        self.0.lock().await.missed(tab, player)
    }

    /// Does what a Play page asked. A game it pairs is started in the database before the lock
    /// is let go.
    async fn handle(&self, app: &App, page: u64, message: FromPlay) -> Result<(), LobbyRefusal> {
        let mut lobby = self.0.lock().await;
        match lobby.handle_message(page, message)? {
            Decision::Done => Ok(()),
            Decision::Pair {
                waiter,
                taker,
                size,
                waiter_plays,
                rated,
            } => {
                let (waiter_id, taker_id) = (lobby.player_at(waiter)?, lobby.player_at(taker)?);
                let game = start_game(app, waiter_id, taker_id, size, waiter_plays, rated).await?;
                lobby.record_pairing(waiter, taker, game);
                Ok(())
            }
        }
    }

    /// Offers a link from its maker's page, if it's still theirs to offer. If someone accepted
    /// it while the page was away, the page is sent to the game instead.
    async fn offer_link(&self, app: &App, connection: Connection, player: i64, link: &str) {
        // Under the lock, so an accept can't come between looking at the link and offering it.
        let mut lobby = self.0.lock().await;
        match challenges::link_state(&app.db, link, player).await {
            Ok(LinkState::Open) => lobby.links.push(LinkPage {
                connection,
                link: link.to_owned(),
            }),
            Ok(LinkState::Accepted(game)) => {
                connection.send(&Notice::GameStarted { game });
            }
            Ok(LinkState::Ended) => {}
            Err(error) => tracing::error!(%error, link, "couldn't look up a link"),
        }
    }

    async fn withdraw_link(&self, page: u64) {
        let mut lobby = self.0.lock().await;
        lobby.links.retain(|link| link.connection.id != page);
    }

    /// Accepts a link for `player`, if its maker's page is waiting on it, and tells that page the
    /// game has begun. Under the lock, so the page can't leave between the check and the start.
    pub async fn accept_link(&self, app: &App, player: &Player, link: &str) -> ApiResult<i64> {
        let mut lobby = self.0.lock().await;
        let maker_waiting = lobby.is_offered(link);
        match challenges::accept(app, player, link, maker_waiting).await? {
            Acceptance::Again(game) => Ok(game),
            Acceptance::Started(game) => {
                lobby.link_accepted(link, game);
                Ok(game)
            }
        }
    }
}

/// Starts a game between two players on a board this size, the waiter on the side given (drawn
/// at random for either), and opens its room so the first moves fall due.
async fn start_game(
    app: &App,
    waiter: i64,
    taker: i64,
    size: i32,
    waiter_plays: ColorChoice,
    rated: bool,
) -> Result<i64, LobbyRefusal> {
    let not_saved = |error: &dyn std::fmt::Display| {
        tracing::error!(%error, "couldn't start a game");
        LobbyRefusal::NotSaved
    };
    let (black, white) = match waiter_plays.side().map_err(|error| not_saved(&error))? {
        Side::B => (waiter, taker),
        Side::W => (taker, waiter),
    };
    let game = games::create(&app.db, black, white, size, Clock::STANDARD, rated)
        .await
        .map_err(|error| not_saved(&error))?;
    rooms::keep_time(app, game).await;
    Ok(game)
}

impl Waiting {
    fn arrive(&mut self, connection: Connection, tab: Option<String>, player: Option<Player>) {
        self.play.push(PlayPage {
            connection,
            tab,
            player,
            status: PlayStatus::Idle,
        });
        self.tell(self.play.len() - 1);
    }

    /// The page has gone, and its search with it.
    fn leave(&mut self, page: u64) {
        self.play.retain(|play| play.connection.id != page);
    }

    /// The games the lobby lately paired this tab into, for this player. Each is told on every
    /// connect until it's forgotten, since the message that tells it can be lost too; the page
    /// acts on each once.
    fn missed(&mut self, tab: &str, player: i64) -> Vec<i64> {
        self.paired
            .retain(|paired| paired.when.elapsed() < REMEMBERED);
        self.paired
            .iter()
            .filter(|paired| paired.tab == tab && paired.player == player)
            .map(|paired| paired.game)
            .collect()
    }

    /// Handles a Play page's message and returns any pairing that needs a game saved.
    fn handle_message(&mut self, page: u64, message: FromPlay) -> Result<Decision, LobbyRefusal> {
        let me = self.index_of(page)?;
        // A page already paired is done here: it's told its game again, in case it hasn't heard.
        if let PlayStatus::Paired(game) = self.play[me].status {
            self.play[me].connection.send(&Notice::GameStarted { game });
            return Ok(Decision::Done);
        }
        match message {
            FromPlay::Search { size, color, rated } => {
                if !games::SIZES.contains(&size) {
                    return Err(LobbyRefusal::BadSize);
                }
                let player = self.play[me]
                    .player
                    .as_ref()
                    .ok_or(LobbyRefusal::NotSignedIn)?;
                if rated && !player.may_play_rated() {
                    return Err(LobbyRefusal::RatedNeedsAccount);
                }
                let search = Search {
                    size,
                    color,
                    rated,
                    since: Instant::now(),
                };
                if let Some((waiter, theirs)) = self.oldest_fitting(me, &search) {
                    return Ok(Decision::Pair {
                        waiter,
                        taker: me,
                        size,
                        waiter_plays: waiters_side(theirs.color, color),
                        rated,
                    });
                }
                // Nobody to play: this page waits, its search replacing any it had.
                self.play[me].status = PlayStatus::Searching(search);
                self.tell(me);
                Ok(Decision::Done)
            }
            FromPlay::Cancel => {
                self.play[me].status = PlayStatus::Idle;
                self.tell(me);
                Ok(Decision::Done)
            }
        }
    }

    /// The page with the oldest search that fits the one page `me` makes, from anyone but its own
    /// player, and that search.
    fn oldest_fitting(&self, me: usize, mine: &Search) -> Option<(usize, &Search)> {
        let player = self.play[me].player.as_ref()?;
        self.play
            .iter()
            .enumerate()
            .filter_map(|(other, play)| {
                let theirs = play.search()?;
                let them = play.player.as_ref()?;
                let fits = them.id != player.id
                    && theirs.size == mine.size
                    && theirs.color.fits(mine.color)
                    && theirs.rated == mine.rated;
                fits.then_some((other, theirs))
            })
            .min_by_key(|&(_, theirs)| theirs.since)
    }

    /// Two pages have been paired into a game: both are done searching, both are told, and the
    /// lobby remembers it for each tab, in case the telling is lost.
    fn record_pairing(&mut self, waiter: usize, taker: usize, game: i64) {
        self.paired
            .retain(|paired| paired.when.elapsed() < REMEMBERED);
        for page in [waiter, taker] {
            let player = self.player_at(page).ok();
            let page = &mut self.play[page];
            page.status = PlayStatus::Paired(game);
            page.connection.send(&Notice::GameStarted { game });
            if let (Some(tab), Some(player)) = (&page.tab, player) {
                self.paired.push(Paired {
                    tab: tab.clone(),
                    player,
                    game,
                    when: Instant::now(),
                });
            }
        }
    }

    /// Tells the Play page at `index` its search as it now stands.
    fn tell(&self, index: usize) {
        let page = &self.play[index];
        let yours = page.search().map(|search| Searching {
            size: search.size,
            color: search.color,
            rated: search.rated,
            waited: search.since.elapsed().as_secs_f64(),
        });
        page.connection.send(&ToPlay::Lobby { yours });
    }

    /// Where the Play page with this connection sits. A page sends only while it's connected,
    /// so it's there; if not, whatever it asked about has gone.
    fn index_of(&self, page: u64) -> Result<usize, LobbyRefusal> {
        self.play
            .iter()
            .position(|play| play.connection.id == page)
            .ok_or(LobbyRefusal::Gone)
    }

    /// The player at a Play page, who must be signed in to search.
    fn player_at(&self, index: usize) -> Result<i64, LobbyRefusal> {
        self.play[index]
            .player
            .as_ref()
            .map(|player| player.id)
            .ok_or(LobbyRefusal::NotSignedIn)
    }

    /// Whether the link's maker has its page open, waiting for their friend.
    fn is_offered(&self, link: &str) -> bool {
        self.links.iter().any(|page| page.link == link)
    }

    /// Tells the link's pages that its game has begun, and forgets them: they're done waiting.
    fn link_accepted(&mut self, link: &str, game: i64) {
        self.links.retain(|page| {
            if page.link != link {
                return true;
            }
            page.connection.send(&Notice::GameStarted { game });
            false
        });
    }
}

/// The side a waiter takes against a search that fits theirs: the one they asked for, or if they
/// didn't mind, the one the other's choice leaves them.
fn waiters_side(waiter: ColorChoice, taker: ColorChoice) -> ColorChoice {
    match (waiter, taker) {
        (ColorChoice::Random, ColorChoice::B) => ColorChoice::W,
        (ColorChoice::Random, ColorChoice::W) => ColorChoice::B,
        (asked, _) => asked,
    }
}

#[cfg(test)]
mod tests {
    //! The lobby's rules, checked without a database or sockets: pages are test connections,
    //! and time is tokio's paused clock.

    use std::time::Duration;

    use serde_json::Value;
    use tokio::sync::mpsc::UnboundedReceiver;

    use super::{Decision, Waiting, waiters_side};
    use crate::auth::Player;
    use crate::games::ColorChoice;
    use crate::sockets::test_connection;
    use crate::wire::{FromPlay, LobbyRefusal};

    /// A Play page in the lobby, and everything it has been sent.
    struct Page {
        id: u64,
        sent: UnboundedReceiver<String>,
    }

    impl Page {
        /// Everything sent since last asked, parsed.
        fn heard(&mut self) -> Vec<Value> {
            let mut heard = Vec::new();
            while let Ok(json) = self.sent.try_recv() {
                heard.push(serde_json::from_str(&json).unwrap());
            }
            heard
        }

        /// The latest lobby it was sent.
        fn lobby(&mut self) -> Value {
            let heard = self.heard();
            let lobby = heard
                .iter()
                .rev()
                .find(|message| message["type"] == "lobby");
            lobby.expect("a lobby was sent").clone()
        }

        fn games_started(&mut self) -> Vec<i64> {
            let heard = self.heard();
            let started = heard
                .iter()
                .filter(|message| message["type"] == "gameStarted");
            started
                .map(|message| message["game"].as_i64().unwrap())
                .collect()
        }
    }

    fn arrive(lobby: &mut Waiting, tab: &str, player: Option<i64>) -> Page {
        let (connection, sent) = test_connection();
        let id = connection.id;
        let player = player.map(|id| Player {
            id,
            name: format!("Player {id}"),
            guest: true,
        });
        lobby.arrive(connection, Some(tab.to_owned()), player);
        Page { id, sent }
    }

    /// Someone with an account, on the Play page.
    fn arrive_account(lobby: &mut Waiting, tab: &str, player: i64) -> Page {
        let (connection, sent) = test_connection();
        let id = connection.id;
        let account = Player {
            id: player,
            name: format!("account{player}"),
            guest: false,
        };
        lobby.arrive(connection, Some(tab.to_owned()), Some(account));
        Page { id, sent }
    }

    /// A search for a rated game, or a casual one, from someone who doesn't mind their side.
    fn search_kind(
        lobby: &mut Waiting,
        page: &Page,
        rated: bool,
    ) -> Result<Decision, LobbyRefusal> {
        lobby.handle_message(
            page.id,
            FromPlay::Search {
                size: 9,
                color: ColorChoice::Random,
                rated,
            },
        )
    }

    /// A search from someone who doesn't mind which side they play.
    fn search(lobby: &mut Waiting, page: &Page, size: i32) -> Result<Decision, LobbyRefusal> {
        search_as(lobby, page, size, ColorChoice::Random)
    }

    /// A guest's search, which is for a casual game: only an account may ask for a rated one.
    fn search_as(
        lobby: &mut Waiting,
        page: &Page,
        size: i32,
        color: ColorChoice,
    ) -> Result<Decision, LobbyRefusal> {
        lobby.handle_message(
            page.id,
            FromPlay::Search {
                size,
                color,
                rated: false,
            },
        )
    }

    fn index(lobby: &Waiting, page: &Page) -> usize {
        lobby.index_of(page.id).unwrap()
    }

    /// Searches carry the time they were made, so each test lets a moment pass between them.
    async fn a_moment() {
        tokio::time::advance(Duration::from_millis(1)).await;
    }

    #[tokio::test(start_paused = true)]
    async fn a_search_pairs_with_the_oldest_of_its_size_from_someone_else() {
        // Two searches of one size wait side by side only when they're one player's, in two tabs.
        let mut lobby = Waiting::default();
        let (ann, ben, anns_other_tab, dee) = (
            arrive(&mut lobby, "a", Some(1)),
            arrive(&mut lobby, "b", Some(2)),
            arrive(&mut lobby, "c", Some(1)),
            arrive(&mut lobby, "d", Some(4)),
        );
        assert_eq!(search(&mut lobby, &ann, 9), Ok(Decision::Done));
        a_moment().await;
        assert_eq!(search(&mut lobby, &ben, 13), Ok(Decision::Done));
        a_moment().await;
        assert_eq!(search(&mut lobby, &anns_other_tab, 9), Ok(Decision::Done));
        a_moment().await;
        let expected = Decision::Pair {
            waiter: index(&lobby, &ann),
            taker: index(&lobby, &dee),
            size: 9,
            waiter_plays: ColorChoice::Random,
            rated: false,
        };
        assert_eq!(search(&mut lobby, &dee, 9), Ok(expected));
    }

    #[tokio::test(start_paused = true)]
    async fn two_asking_for_the_same_side_wait_apart() {
        let mut lobby = Waiting::default();
        let (ann, ben, cal, dee) = (
            arrive(&mut lobby, "a", Some(1)),
            arrive(&mut lobby, "b", Some(2)),
            arrive(&mut lobby, "c", Some(3)),
            arrive(&mut lobby, "d", Some(4)),
        );
        let black = ColorChoice::B;
        assert_eq!(search_as(&mut lobby, &ann, 9, black), Ok(Decision::Done));
        a_moment().await;
        assert_eq!(search_as(&mut lobby, &ben, 9, black), Ok(Decision::Done));
        a_moment().await;
        // White fits the oldest Black, and someone who doesn't mind fits the other.
        let white_meets_ann = Decision::Pair {
            waiter: index(&lobby, &ann),
            taker: index(&lobby, &cal),
            size: 9,
            waiter_plays: black,
            rated: false,
        };
        let cal_white = search_as(&mut lobby, &cal, 9, ColorChoice::W);
        assert_eq!(cal_white, Ok(white_meets_ann));
        lobby.record_pairing(index(&lobby, &ann), index(&lobby, &cal), 1);
        let either_meets_ben = Decision::Pair {
            waiter: index(&lobby, &ben),
            taker: index(&lobby, &dee),
            size: 9,
            waiter_plays: black,
            rated: false,
        };
        assert_eq!(search(&mut lobby, &dee, 9), Ok(either_meets_ben));
    }

    #[test]
    fn a_waiter_who_doesnt_mind_takes_the_side_left_over() {
        use ColorChoice::{B, Random, W};
        assert_eq!(waiters_side(B, Random), B);
        assert_eq!(waiters_side(W, B), W);
        assert_eq!(waiters_side(Random, B), W);
        assert_eq!(waiters_side(Random, W), B);
        assert_eq!(waiters_side(Random, Random), Random);
    }

    #[tokio::test(start_paused = true)]
    async fn nobody_is_paired_with_themselves() {
        let mut lobby = Waiting::default();
        let (one_tab, other_tab) = (
            arrive(&mut lobby, "a", Some(1)),
            arrive(&mut lobby, "b", Some(1)),
        );
        assert_eq!(search(&mut lobby, &one_tab, 9), Ok(Decision::Done));
        a_moment().await;
        assert_eq!(search(&mut lobby, &other_tab, 9), Ok(Decision::Done));
        assert!(lobby.play[index(&lobby, &one_tab)].search().is_some());
        assert!(lobby.play[index(&lobby, &other_tab)].search().is_some());
    }

    #[tokio::test(start_paused = true)]
    async fn searching_needs_a_player_and_a_real_board() {
        let mut lobby = Waiting::default();
        let (nobody, ann) = (
            arrive(&mut lobby, "a", None),
            arrive(&mut lobby, "b", Some(1)),
        );
        assert_eq!(
            search(&mut lobby, &nobody, 9),
            Err(LobbyRefusal::NotSignedIn)
        );
        assert_eq!(search(&mut lobby, &ann, 8), Err(LobbyRefusal::BadSize));
        assert_eq!(search(&mut lobby, &ann, 20), Err(LobbyRefusal::BadSize));
    }

    #[tokio::test(start_paused = true)]
    async fn any_size_between_pairs_only_with_its_own() {
        let mut lobby = Waiting::default();
        let (ann, ben, cal) = (
            arrive(&mut lobby, "a", Some(1)),
            arrive(&mut lobby, "b", Some(2)),
            arrive(&mut lobby, "c", Some(3)),
        );
        assert_eq!(search(&mut lobby, &ann, 11), Ok(Decision::Done));
        a_moment().await;
        assert_eq!(search(&mut lobby, &ben, 12), Ok(Decision::Done));
        a_moment().await;
        let expected = Decision::Pair {
            waiter: index(&lobby, &ann),
            taker: index(&lobby, &cal),
            size: 11,
            waiter_plays: ColorChoice::Random,
            rated: false,
        };
        assert_eq!(search(&mut lobby, &cal, 11), Ok(expected));
    }

    #[tokio::test(start_paused = true)]
    async fn a_paired_page_is_done_and_answered_with_its_game() {
        let mut lobby = Waiting::default();
        let (mut ann, mut ben, cal) = (
            arrive(&mut lobby, "a", Some(1)),
            arrive(&mut lobby, "b", Some(2)),
            arrive(&mut lobby, "c", Some(3)),
        );
        search(&mut lobby, &ann, 9).unwrap();
        a_moment().await;
        search(&mut lobby, &cal, 13).unwrap();
        lobby.record_pairing(index(&lobby, &ann), index(&lobby, &ben), 42);
        assert_eq!(ann.games_started(), [42]);
        assert_eq!(ben.games_started(), [42]);

        // Ben searches again before hearing of his first game: he's told it again instead.
        assert_eq!(search(&mut lobby, &ben, 13), Ok(Decision::Done));
        assert_eq!(ben.games_started(), [42]);
        assert!(
            lobby.play[index(&lobby, &cal)].search().is_some(),
            "Cal still waits"
        );
    }

    #[tokio::test(start_paused = true)]
    async fn a_tab_is_told_its_games_until_they_are_forgotten() {
        let mut lobby = Waiting::default();
        let (ann, ben) = (
            arrive(&mut lobby, "a", Some(1)),
            arrive(&mut lobby, "b", Some(2)),
        );
        lobby.record_pairing(index(&lobby, &ann), index(&lobby, &ben), 7);
        // Told on every connect, not just the first, since the telling can be lost too.
        assert_eq!(lobby.missed("a", 1), [7]);
        assert_eq!(lobby.missed("a", 1), [7]);
        assert_eq!(lobby.missed("b", 2), [7]);
        // Only that tab, and only that player: another tab of Ann's isn't pulled into it.
        assert!(lobby.missed("another tab", 1).is_empty());
        assert!(lobby.missed("a", 2).is_empty());

        tokio::time::advance(Duration::from_secs(61)).await;
        assert!(lobby.missed("a", 1).is_empty(), "forgotten after a minute");
    }

    #[tokio::test(start_paused = true)]
    async fn a_page_hears_only_of_its_own_search() {
        let mut lobby = Waiting::default();
        let (mut ann, mut ben) = (
            arrive(&mut lobby, "a", Some(1)),
            arrive(&mut lobby, "b", Some(2)),
        );
        assert!(
            ann.lobby()["yours"].is_null(),
            "told on arrival it isn't searching"
        );
        ben.heard();

        search_as(&mut lobby, &ann, 9, ColorChoice::B).unwrap();
        let anns = ann.lobby();
        assert_eq!(anns["yours"]["size"], 9);
        assert_eq!(anns["yours"]["color"], "B");
        assert!(ben.heard().is_empty(), "nobody else hears of it");
    }

    #[tokio::test(start_paused = true)]
    async fn leaving_ends_a_search_and_cancel_withdraws_one() {
        let mut lobby = Waiting::default();
        let (ann, mut ben, cal, dee) = (
            arrive(&mut lobby, "a", Some(1)),
            arrive(&mut lobby, "b", Some(2)),
            arrive(&mut lobby, "c", Some(3)),
            arrive(&mut lobby, "d", Some(4)),
        );
        search(&mut lobby, &ann, 9).unwrap();
        search(&mut lobby, &ben, 13).unwrap();
        lobby.leave(ann.id);
        lobby.handle_message(ben.id, FromPlay::Cancel).unwrap();
        assert!(ben.lobby()["yours"].is_null());
        // Neither is there to pair with.
        assert_eq!(search(&mut lobby, &cal, 9), Ok(Decision::Done));
        assert_eq!(search(&mut lobby, &dee, 13), Ok(Decision::Done));
    }

    #[tokio::test(start_paused = true)]
    async fn accounts_asking_for_rated_and_casual_games_wait_apart() {
        let mut lobby = Waiting::default();
        let (ann, ben) = (
            arrive_account(&mut lobby, "a", 1),
            arrive_account(&mut lobby, "b", 2),
        );
        assert_eq!(search_kind(&mut lobby, &ann, true), Ok(Decision::Done));
        a_moment().await;
        assert_eq!(
            search_kind(&mut lobby, &ben, false),
            Ok(Decision::Done),
            "Ben waits too"
        );

        let cal = arrive_account(&mut lobby, "c", 3);
        let casual = Decision::Pair {
            waiter: index(&lobby, &ben),
            taker: index(&lobby, &cal),
            size: 9,
            waiter_plays: ColorChoice::Random,
            rated: false,
        };
        assert_eq!(
            search_kind(&mut lobby, &cal, false),
            Ok(casual),
            "casual meets casual"
        );
    }

    #[tokio::test(start_paused = true)]
    async fn a_guest_plays_only_casual_games_and_never_meets_a_rated_search() {
        let mut lobby = Waiting::default();
        let guest = arrive(&mut lobby, "g", Some(7));
        assert_eq!(
            search_kind(&mut lobby, &guest, true),
            Err(LobbyRefusal::RatedNeedsAccount)
        );

        let ann = arrive_account(&mut lobby, "a", 1);
        assert_eq!(search_kind(&mut lobby, &ann, true), Ok(Decision::Done));
        a_moment().await;
        assert_eq!(
            search_kind(&mut lobby, &guest, false),
            Ok(Decision::Done),
            "the guest waits, not paired with Ann's rated search"
        );

        let ben = arrive_account(&mut lobby, "b", 2);
        let paired = search_kind(&mut lobby, &ben, false);
        assert!(
            matches!(paired, Ok(Decision::Pair { waiter, rated: false, .. }) if waiter == index(&lobby, &guest)),
            "a casual search from an account meets the guest's: {paired:?}"
        );
    }
}
