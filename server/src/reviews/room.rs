//! Reviews being gone over. Every review someone has open has a room in memory: the review, its
//! game's record, its chat, and every tab connected to it (`Company`). A room handles one message at
//! a time, and saves what's changed before anyone hears of it, but for where the leader steps:
//! that's only read when the room's made again, so it's saved once, as the last tab leaves. A room
//! is made from the database the first time a tab opens it, and goes once nothing holds it, so it
//! holds nothing the database doesn't, but who's here and who leads.
//!
//! The tree is whoever leads's: their page sends all of it after each change, and where they are in
//! it after each step, and the room keeps it and passes it on. Viewers can follow or explore.
//! The room never reads the tree.
//!
//! Someone whose last tab leaves while they lead keeps the lead for `GRACE`, so a page reloading,
//! or a connection dropping for a moment, doesn't hand it around: the room is held that long.

use std::collections::{HashMap, HashSet};
use std::future::Future;
use std::sync::{Arc, Mutex as SyncMutex};
use std::time::Duration;

use axum::extract::ws::{Message, WebSocket};
use axum::extract::{Path as UrlPath, State, WebSocketUpgrade};
use axum::http::HeaderMap;
use axum::response::{IntoResponse, Response};
use sqlx::PgPool;
use tokio::sync::Mutex;

use super::company::{Company, Person};
use super::{LARGEST_TREE, NewReview, Review, remarks};
use crate::App;
use crate::auth::{self, Player};
use crate::errors::internal;
use crate::games::{self, GameRecord};
use crate::rooms::chat;
use crate::sockets::{self, Connection};
use crate::watch::WatchedReview;
use crate::wire::{
    FromReview, NodePath, Refusal, Remark, Remarked, ReviewRefusal, Reviewing, ToReview,
};

/// The most a tab may send in one message: a tree, whose quotes and line breaks JSON escapes, so
/// it may take up to twice its size, and what's sent with it.
const LARGEST_MESSAGE: usize = 2 * LARGEST_TREE + sockets::SMALL_MESSAGES;

/// How long someone who leads may be gone before the lead goes back to the host.
const GRACE: Duration = Duration::from_secs(5);

/// Every review with a room, by key.
#[derive(Clone, Default)]
pub struct ReviewRooms(Arc<SyncMutex<HashMap<String, Held>>>);

/// A room, the game its review goes over if it has one, and how many hold it: tabs that have it open, and the
/// waits for anyone on their way to it, or back.
struct Held {
    room: Arc<Mutex<Room>>,
    game: Option<i64>,
    holders: usize,
}

impl ReviewRooms {
    /// Opens the room for a review, made from the database if nobody holds it, and holds it, until
    /// `let_go`. None when there's no such review.
    async fn open(&self, db: &PgPool, key: &str) -> sqlx::Result<Option<Arc<Mutex<Room>>>> {
        if let Some(room) = self.hold(key) {
            return Ok(Some(room));
        }
        let Some(review) = super::load(db, key).await? else {
            return Ok(None);
        };
        // A review's game is over, so it has a record.
        let game = match review.game {
            Some(id) => match games::load(db, id).await? {
                Some(game) => Some(game),
                None => return Ok(None),
            },
            None => None,
        };
        let record = match &game {
            Some(game) => match GameRecord::of(game) {
                Some(record) => Some(record),
                None => return Ok(None),
            },
            None => None,
        };
        let chat = remarks::load(db, review.id, game.as_ref()).await?;
        let removed = super::removed(db, review.id).await?;
        Ok(Some(
            self.hold_new(Room::new(review, record, chat, removed)),
        ))
    }

    /// Holds the room for a review, if it has one.
    fn hold(&self, key: &str) -> Option<Arc<Mutex<Room>>> {
        let mut rooms = self.0.lock().expect("no panic while holding it");
        let held = rooms.get_mut(key)?;
        held.holders += 1;
        Some(held.room.clone())
    }

    /// Holds `room` as its review's room, or the room it has already: another tab may have made
    /// one while this one was loading, and theirs wins.
    fn hold_new(&self, room: Room) -> Arc<Mutex<Room>> {
        let mut rooms = self.0.lock().expect("no panic while holding it");
        let held = rooms
            .entry(room.review.key.clone())
            .or_insert_with(|| Held {
                game: room.review.game,
                room: Arc::new(Mutex::new(room)),
                holders: 0,
            });
        held.holders += 1;
        held.room.clone()
    }

    /// Lets go of a review's room. Once nothing holds it, it goes.
    fn let_go(&self, key: &str) {
        let mut rooms = self.0.lock().expect("no panic while holding it");
        let Some(held) = rooms.get_mut(key) else {
            return;
        };
        held.holders -= 1;
        if held.holders == 0 {
            rooms.remove(key);
        }
    }

    /// Holds a room already held while `wait` runs, then does `then` in it, and lets it go.
    fn hold_while(
        &self,
        key: String,
        room: Arc<Mutex<Room>>,
        wait: impl Future<Output = ()> + Send + 'static,
        then: impl FnOnce(&mut Room) + Send + 'static,
    ) {
        let Some(_) = self.hold(&key) else {
            return;
        };
        let rooms = self.clone();
        tokio::spawn(async move {
            wait.await;
            then(&mut *room.lock().await);
            rooms.let_go(&key);
        });
    }

    /// Opens a review's room and keeps it open `for_a_while`, for the people on their way to it,
    /// so it counts as going on before they arrive.
    pub async fn keep_open(&self, db: &PgPool, key: &str, for_a_while: Duration) {
        match self.open(db, key).await {
            Ok(Some(_)) => {
                let rooms = self.clone();
                let key = key.to_owned();
                tokio::spawn(async move {
                    tokio::time::sleep(for_a_while).await;
                    rooms.let_go(&key);
                });
            }
            Ok(None) => {}
            Err(error) => tracing::error!(review = key, %error, "couldn't open a review"),
        }
    }

    /// The rooms of `game`'s reviews, or of every game's, copied out so no room is waited on under
    /// the map's lock.
    fn rooms_of(&self, game: Option<i64>) -> Vec<Arc<Mutex<Room>>> {
        let rooms = self.0.lock().expect("no panic while holding it");
        rooms
            .values()
            .filter(|held| game.is_none_or(|game| held.game == Some(game)))
            .map(|held| held.room.clone())
            .collect()
    }

    /// The public review of `game` going on now, if there is one: the one with the most people in
    /// it, or one opened for the people on their way to it.
    pub async fn reviewing(&self, game: i64) -> Option<Reviewing> {
        let mut going: Option<Reviewing> = None;
        for room in self.rooms_of(Some(game)) {
            let room = room.lock().await;
            if !room.review.public || room.deleted {
                continue;
            }
            let here = room.company.count();
            if going.as_ref().is_none_or(|most| here > most.here) {
                going = Some(Reviewing {
                    review: room.review.key.clone(),
                    here,
                });
            }
        }
        going
    }

    /// Every public review with people in it, as Watch shows it.
    pub async fn watched(&self) -> Vec<WatchedReview> {
        let mut watched = Vec::new();
        for room in self.rooms_of(None) {
            let room = room.lock().await;
            if room.review.public && !room.deleted && room.company.count() > 0 {
                watched.push(room.watched());
            }
        }
        watched
    }
}

/// Opens a review's socket, for anyone with its link: anyone may open a public or unlisted review, and only
/// its host may open a private one.
pub async fn socket(
    ws: WebSocketUpgrade,
    State(app): State<App>,
    UrlPath(key): UrlPath<String>,
    headers: HeaderMap,
) -> Response {
    let player = match auth::signed_in(&app.db, &headers).await {
        Ok(player) => player,
        Err(error) => return internal(error).into_response(),
    };
    sockets::limited(ws, LARGEST_MESSAGE).on_upgrade(move |socket| serve(app, key, player, socket))
}

async fn serve(app: App, key: String, player: Option<Player>, mut socket: WebSocket) {
    let room = match app.reviews.open(&app.db, &key).await {
        Ok(Some(room)) => room,
        Ok(None) => {
            let missing = sockets::to_json(&ToReview::Missing);
            let _ = socket.send(Message::Text(missing.into())).await;
            return;
        }
        Err(error) => {
            // Closing the socket makes the tab try again shortly.
            tracing::error!(review = key, %error, "couldn't open a review");
            return;
        }
    };
    let (me, mut tab) = sockets::open(socket);
    while let Some(text) = tab.next_text().await {
        // Anything else isn't from a page of ours, and is ignored.
        if let Ok(message) = serde_json::from_str::<FromReview>(&text) {
            room.lock()
                .await
                .handle(&app.db, &me, player.as_ref(), message)
                .await;
        }
    }
    let leader_left = room.lock().await.leave(&app.db, me.id).await;
    if let Some(leader) = leader_left {
        let wait = tokio::time::sleep(GRACE);
        app.reviews
            .hold_while(key.clone(), room, wait, move |room| room.gone(leader));
    }
    app.reviews.let_go(&key);
}

pub struct Room {
    review: Review,
    /// The game it goes over, or None for a review of a tree alone.
    record: Option<GameRecord>,
    /// Everyone here, and who leads.
    company: Company,
    /// Everything said, the game's chat first.
    chat: Vec<Remark>,
    /// Everyone the host has removed, who can't come back.
    removed: HashSet<i64>,
    /// Whether the host has deleted it: nobody joins it again.
    deleted: bool,
    /// Whether the leader has stepped since where they are was last saved.
    stepped: bool,
}

/// What came of something a tab asked for: done, or why not.
type Done = Result<(), ReviewRefusal>;

impl Room {
    fn new(
        review: Review,
        record: Option<GameRecord>,
        chat: Vec<Remark>,
        removed: HashSet<i64>,
    ) -> Self {
        Self {
            company: Company::new(review.host.id),
            review,
            record,
            chat,
            removed,
            deleted: false,
            stepped: false,
        }
    }

    /// Handles one message from the tab `me`, whose player is `player` (None when nobody is signed
    /// in there).
    async fn handle(
        &mut self,
        db: &PgPool,
        me: &Connection,
        player: Option<&Player>,
        message: FromReview,
    ) {
        let id = player.map(|player| player.id);
        let done = match message {
            FromReview::Join { rules } => {
                self.join(me, player, &rules);
                Ok(())
            }
            // A tab that isn't here, as one removed or turned away isn't, does nothing.
            _ if !self.company.has_tab(me.id) => Ok(()),
            FromReview::Change { tree, at } => self.change(db, me, id, tree, at).await,
            FromReview::Show { at } => self.show(me, id, at),
            FromReview::Say { text, at, moves } => self.say(db, id, &text, at, moves).await,
            FromReview::HandLead { to } => self.company.hand(id, &to).map(|()| self.tell_here()),
            FromReview::TakeLead => self.company.take(id).map(|()| self.tell_here()),
            FromReview::Remove { name } => self.remove(db, id, &name).await,
            FromReview::Rename { title } => self.rename(db, id, &title).await,
            FromReview::MakePublic => self.share(db, id, true).await,
            FromReview::MakeUnlisted => self.share(db, id, false).await,
            FromReview::Delete => self.delete(db, id).await,
            FromReview::AskToShow => self.ask_to_show(me, player),
            FromReview::NewReview { tree, at, moves } => {
                self.new_review(db, me, id, tree, at, moves).await
            }
        };
        if let Err(reason) = done {
            me.send(&ToReview::Refused { reason });
            if reason == ReviewRefusal::NotLeading {
                me.send(&ToReview::Tree {
                    tree: self.review.tree.clone(),
                    at: self.review.at.clone(),
                });
            }
        }
    }

    /// Adds the tab to the room and sends it the review, or tells it to reload when it runs other
    /// rules, or that there's no review here for it: a private one is its host's alone.
    fn join(&mut self, me: &Connection, player: Option<&Player>, rules: &str) {
        let id = player.map(|player| player.id);
        if rules != rules::VERSION {
            me.send(&ToReview::Reload);
            return;
        }
        if self.deleted || (!self.review.public && !self.review.unlisted && !self.company.hosts(id))
        {
            me.send(&ToReview::Missing);
            return;
        }
        if id.is_some_and(|id| self.removed.contains(&id)) {
            me.send(&ToReview::Removed);
            return;
        }
        let person = player.map(|player| Person {
            id: player.id,
            shown: player.shown(),
        });
        let told = self.company.join(me, person);
        me.send(&ToReview::Review {
            title: self.review.title.clone(),
            host: self.review.host.shown(),
            public: self.review.public,
            unlisted: self.review.unlisted,
            game: self.review.game,
            record: self.record.clone(),
            tree: self.review.tree.clone(),
            at: self.review.at.clone(),
            here: self.company.here(),
            you: player.map(Player::shown),
            chat: self.chat.clone(),
        });
        if told {
            self.tell_here();
        }
    }

    /// The tab `id` has gone. Whoever leads, if it was their last tab: they keep the lead for now.
    /// The last tab gone, where the leader was is saved, for the review to open there next time:
    /// the room's still held, so nobody can open it from the database meanwhile.
    async fn leave(&mut self, db: &PgPool, id: u64) -> Option<i64> {
        let left = self.company.leave(id);
        if self.company.is_empty() {
            self.save_where(db).await;
        }
        let left = left?;
        self.tell_here();
        self.company.leads(Some(left)).then_some(left)
    }

    /// Saves where the leader is, if they've stepped since it was. If that fails, the review only
    /// opens where it last changed.
    async fn save_where(&mut self, db: &PgPool) {
        if !self.stepped || self.deleted {
            return;
        }
        match super::save_at(db, self.review.id, &self.review.at).await {
            Ok(()) => self.stepped = false,
            Err(error) => {
                tracing::warn!(review = self.review.key, %error, "couldn't save where a review is")
            }
        }
    }

    /// `player`, who led, left `GRACE` ago: if they're still gone, the lead goes back.
    fn gone(&mut self, player: i64) {
        if self.company.gone(player) {
            self.tell_here();
        }
    }

    /// Keeps the leader's tree, and passes it on.
    async fn change(
        &mut self,
        db: &PgPool,
        me: &Connection,
        player: Option<i64>,
        tree: String,
        at: NodePath,
    ) -> Done {
        if !self.company.leads(player) {
            return Err(ReviewRefusal::NotLeading);
        }
        if tree.len() > LARGEST_TREE {
            return Err(ReviewRefusal::TooBig);
        }
        super::save_tree(db, self.review.id, &tree, &at)
            .await
            .map_err(|error| not_saved(&self.review, "its tree", &error))?;
        let changed = ToReview::Changed {
            tree: tree.clone(),
            at: at.clone(),
        };
        self.company.send(&sockets::to_json(&changed), Some(me.id));
        self.review.tree = Some(tree);
        self.review.at = at;
        self.stepped = false;
        Ok(())
    }

    /// Passes on where the leader went, and keeps it here, to be saved as the room empties.
    fn show(&mut self, me: &Connection, player: Option<i64>, at: NodePath) -> Done {
        if !self.company.leads(player) {
            return Err(ReviewRefusal::NotLeading);
        }
        let shown = sockets::to_json(&ToReview::Shown { at: at.clone() });
        self.company.send(&shown, Some(me.id));
        self.review.at = at;
        self.stepped = true;
        Ok(())
    }

    /// Says `text` in the review as `player`: saved, then sent to every tab here.
    async fn say(
        &mut self,
        db: &PgPool,
        player: Option<i64>,
        text: &str,
        at: NodePath,
        moves: usize,
    ) -> Done {
        let player = player.ok_or(ReviewRefusal::Nameless)?;
        let text = chat::checked(text).map_err(|refusal| match refusal {
            Refusal::LongMessage => ReviewRefusal::LongMessage,
            _ => ReviewRefusal::EmptyMessage,
        })?;
        let said = Remarked::Said { text: text.into() };
        self.remark(db, player, &at, moves, &said).await
    }

    /// Saves a remark, and tells everyone here.
    async fn remark(
        &mut self,
        db: &PgPool,
        player: i64,
        at: &NodePath,
        moves: usize,
        what: &Remarked,
    ) -> Done {
        let remark = remarks::save(db, self.review.id, player, at, moves, what)
            .await
            .map_err(|error| not_saved(&self.review, "a remark", &error))?;
        self.company.send(
            &sockets::to_json(&ToReview::Said {
                remark: remark.clone(),
            }),
            None,
        );
        self.chat.push(remark);
        Ok(())
    }

    /// Removes the person here called `name`, as the host, `by`, asked: they can't come back.
    async fn remove(&mut self, db: &PgPool, by: Option<i64>, name: &str) -> Done {
        let person = self.company.removable(by, name)?;
        super::remove(db, self.review.id, person)
            .await
            .map_err(|error| not_saved(&self.review, "a removal", &error))?;
        self.removed.insert(person);
        let removed = sockets::to_json(&ToReview::Removed);
        for tab in self.company.remove(person) {
            tab.send_json(removed.clone());
        }
        self.tell_here();
        Ok(())
    }

    async fn rename(&mut self, db: &PgPool, by: Option<i64>, title: &str) -> Done {
        if !self.company.hosts(by) {
            return Err(ReviewRefusal::NotHost);
        }
        let title = super::checked_title(title)?;
        super::rename(db, self.review.id, title)
            .await
            .map_err(|error| not_saved(&self.review, "a title", &error))?;
        self.review.title = title.into();
        let renamed = ToReview::Renamed {
            title: title.into(),
        };
        self.company.send(&sockets::to_json(&renamed), None);
        Ok(())
    }

    async fn share(&mut self, db: &PgPool, by: Option<i64>, listed: bool) -> Done {
        if !self.company.hosts(by) {
            return Err(ReviewRefusal::NotHost);
        }
        if self.review.public && listed || self.review.unlisted && !listed {
            return Ok(());
        }
        super::share(db, self.review.id, listed)
            .await
            .map_err(|error| not_saved(&self.review, "sharing it", &error))?;
        self.review.public = listed;
        self.review.unlisted = !listed;
        let change = if listed {
            ToReview::MadePublic
        } else {
            ToReview::MadeUnlisted
        };
        self.company.send(&sockets::to_json(&change), None);
        Ok(())
    }

    async fn delete(&mut self, db: &PgPool, by: Option<i64>) -> Done {
        if !self.company.hosts(by) {
            return Err(ReviewRefusal::NotHost);
        }
        super::delete(db, self.review.id)
            .await
            .map_err(|error| not_saved(&self.review, "deleting it", &error))?;
        self.deleted = true;
        self.company
            .send(&sockets::to_json(&ToReview::Deleted), None);
        Ok(())
    }

    /// Asks, for `player`, whoever leads and the host to hand them the lead. Whoever leads already
    /// has it, and isn't heard.
    fn ask_to_show(&self, me: &Connection, player: Option<&Player>) -> Done {
        let player = player.ok_or(ReviewRefusal::Nameless)?;
        if self.company.leads(Some(player.id)) {
            return Ok(());
        }
        let asked = ToReview::Asked {
            name: player.shown().name,
        };
        self.company
            .send_to_leader_and_host(&sockets::to_json(&asked), me.id);
        Ok(())
    }

    /// Starts a review of `player`'s own from this one as it stands, at `at`, `moves` moves in, and
    /// links to it in the chat for public reviews only. Their tab goes to the new review.
    async fn new_review(
        &mut self,
        db: &PgPool,
        me: &Connection,
        player: Option<i64>,
        tree: String,
        at: NodePath,
        moves: usize,
    ) -> Done {
        let player = player.ok_or(ReviewRefusal::Nameless)?;
        if tree.len() > LARGEST_TREE {
            return Err(ReviewRefusal::TooBig);
        }
        let new = NewReview {
            game: self.review.game,
            host: player,
            title: &self.review.title,
            public: self.review.public,
            unlisted: self.review.unlisted,
            tree: Some(&tree),
            at: &at,
        };
        let review = super::create(db, new)
            .await
            .map_err(|error| not_saved(&self.review, "a new review from it", &*error))?;
        me.send(&ToReview::Opened {
            review: review.clone(),
        });
        // The original chat could later be made public by a different host.
        if !self.review.public {
            return Ok(());
        }
        self.remark(db, player, &at, moves, &Remarked::Opened { review })
            .await
    }

    /// Tells everyone who's here and who leads.
    fn tell_here(&self) {
        let here = ToReview::Here {
            here: self.company.here(),
        };
        self.company.send(&sockets::to_json(&here), None);
    }

    /// The review as Watch shows it.
    fn watched(&self) -> WatchedReview {
        WatchedReview {
            review: self.review.key.clone(),
            title: self.review.title.clone(),
            game: self.review.game,
            record: self.record.clone(),
            tree: self.review.tree.clone(),
            at: self.review.at.clone(),
            here: self.company.here(),
        }
    }
}

/// Logs what couldn't be saved, and answers why the tab's asking wasn't done.
fn not_saved(review: &Review, what: &str, error: &dyn std::fmt::Display) -> ReviewRefusal {
    tracing::error!(review = review.key, %error, "couldn't save {what}");
    ReviewRefusal::NotSaved
}
