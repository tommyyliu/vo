//! Who's in a review's room, and who leads. Every tab with the review open is here, and the people
//! they're for, in the order they came; a tab for nobody follows, but isn't listed. One person may
//! lead: their moves are the review's, and everyone else follows them.
//!
//! The host leads whenever they're here and nobody else does: as they come, and whenever the lead
//! comes free while they're here. They, or whoever leads, can hand the lead to anyone here, and the
//! host can take it back. When whoever leads has gone, the lead goes back to the host, or to nobody
//! while the host is gone too. Nothing here waits: the room decides when someone counts as gone
//! (`gone`), and tells everyone. Until then, they're still named as leading, so a page that
//! reloads goes on being followed.

use crate::sockets::Connection;
use crate::wire::{Here, PlayerName, ReviewRefusal};

/// Someone with a name, as a review's room knows them.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Person {
    pub id: i64,
    pub shown: PlayerName,
}

/// A tab in the room, and who it's for, if anyone.
struct Tab {
    connection: Connection,
    person: Option<i64>,
}

pub struct Company {
    host: i64,
    tabs: Vec<Tab>,
    /// Everyone with a tab here, in the order they came.
    people: Vec<Person>,
    /// Who leads, if anyone: they may have just gone, until `gone` says they have.
    leader: Option<Person>,
}

impl Company {
    /// Nobody here yet, in a review `host` started.
    pub fn new(host: i64) -> Self {
        Self {
            host,
            tabs: Vec::new(),
            people: Vec::new(),
            leader: None,
        }
    }

    /// Adds a tab, for `person` or for nobody. True if it brings someone into the room who wasn't
    /// here, or the lead changes: the others are to be told.
    pub fn join(&mut self, connection: &Connection, person: Option<Person>) -> bool {
        let id = person.as_ref().map(|person| person.id);
        if !self
            .tabs
            .iter()
            .any(|tab| tab.connection.id == connection.id)
        {
            self.tabs.push(Tab {
                connection: connection.clone(),
                person: id,
            });
        }
        let Some(person) = person else {
            return false;
        };
        let came = !self.is_here(person.id);
        if came {
            self.people.push(person);
        }
        came | self.host_leads_if_free()
    }

    /// The tab `id` has gone. Who left the room with it, if it was their last tab here.
    pub fn leave(&mut self, id: u64) -> Option<i64> {
        let at = self.tabs.iter().position(|tab| tab.connection.id == id)?;
        let person = self.tabs.remove(at).person?;
        if self.tabs.iter().any(|tab| tab.person == Some(person)) {
            return None;
        }
        self.people.retain(|here| here.id != person);
        Some(person)
    }

    /// `player` left a while ago. If they still lead and haven't come back, the lead goes back to
    /// the host, or to nobody. True if the lead changed.
    pub fn gone(&mut self, player: i64) -> bool {
        if !self.leads(Some(player)) || self.is_here(player) {
            return false;
        }
        self.leader = None;
        self.host_leads_if_free();
        true
    }

    /// Whether this tab is here: one that was removed isn't.
    pub fn has_tab(&self, id: u64) -> bool {
        self.tabs.iter().any(|tab| tab.connection.id == id)
    }

    pub fn is_here(&self, player: i64) -> bool {
        self.people.iter().any(|person| person.id == player)
    }

    pub fn leads(&self, player: Option<i64>) -> bool {
        player.is_some() && self.leader.as_ref().map(|leader| leader.id) == player
    }

    pub fn hosts(&self, player: Option<i64>) -> bool {
        player == Some(self.host)
    }

    /// Hands the lead from `by`, the host or whoever leads, to the person here called `to`.
    pub fn hand(&mut self, by: Option<i64>, to: &str) -> Result<(), ReviewRefusal> {
        if !self.leads(by) && !self.hosts(by) {
            return Err(ReviewRefusal::NotLeading);
        }
        let to = self.named(to).ok_or(ReviewRefusal::NotHere)?;
        self.leader = Some(to.clone());
        Ok(())
    }

    /// The host, `by`, takes the lead.
    pub fn take(&mut self, by: Option<i64>) -> Result<(), ReviewRefusal> {
        if !self.hosts(by) {
            return Err(ReviewRefusal::NotHost);
        }
        self.leader = self.host_here().cloned();
        Ok(())
    }

    /// The person here called `name`, if the host, `by`, may remove them: anyone here but
    /// themselves.
    pub fn removable(&self, by: Option<i64>, name: &str) -> Result<i64, ReviewRefusal> {
        if !self.hosts(by) {
            return Err(ReviewRefusal::NotHost);
        }
        let person = self.named(name).ok_or(ReviewRefusal::NotHere)?.id;
        if person == self.host {
            return Err(ReviewRefusal::Yourself);
        }
        Ok(person)
    }

    /// Takes `person` out of the room, every tab of theirs, and answers their tabs, to be told. If
    /// they led, the lead comes free, and the host takes it if they're here.
    pub fn remove(&mut self, person: i64) -> Vec<Connection> {
        let (theirs, others) = std::mem::take(&mut self.tabs)
            .into_iter()
            .partition(|tab| tab.person == Some(person));
        self.tabs = others;
        self.people.retain(|here| here.id != person);
        if self.leads(Some(person)) {
            self.leader = None;
            self.host_leads_if_free();
        }
        theirs.into_iter().map(|tab| tab.connection).collect()
    }

    /// Who's here and who leads, as tabs are told.
    pub fn here(&self) -> Here {
        Here {
            people: self
                .people
                .iter()
                .map(|person| person.shown.clone())
                .collect(),
            leader: self.leader.as_ref().map(|leader| leader.shown.name.clone()),
        }
    }

    /// How many people are here.
    pub fn count(&self) -> usize {
        self.people.len()
    }

    /// Whether no tab is here, for anyone or nobody.
    pub fn is_empty(&self) -> bool {
        self.tabs.is_empty()
    }

    /// Sends a message, already written as JSON, to every tab here but `except`, if it's given.
    pub fn send(&self, json: &str, except: Option<u64>) {
        for tab in &self.tabs {
            if Some(tab.connection.id) != except {
                tab.connection.send_json(json.to_owned());
            }
        }
    }

    /// Sends a message, already written as JSON, to every tab of whoever leads and of the host,
    /// but `except`.
    pub fn send_to_leader_and_host(&self, json: &str, except: u64) {
        let leader = self.leader.as_ref().map(|leader| leader.id);
        for tab in &self.tabs {
            let theirs = tab
                .person
                .is_some_and(|person| person == self.host || Some(person) == leader);
            if theirs && tab.connection.id != except {
                tab.connection.send_json(json.to_owned());
            }
        }
    }

    fn named(&self, name: &str) -> Option<&Person> {
        self.people.iter().find(|person| person.shown.name == name)
    }

    fn host_here(&self) -> Option<&Person> {
        self.people.iter().find(|person| person.id == self.host)
    }

    /// Gives the host the lead if nobody has it and they're here. True if it did.
    fn host_leads_if_free(&mut self) -> bool {
        if self.leader.is_some() {
            return false;
        }
        self.leader = self.host_here().cloned();
        self.leader.is_some()
    }
}

#[cfg(test)]
mod tests {
    use super::{Company, Person};
    use crate::sockets::{Connection, test_connection};
    use crate::wire::{PlayerName, ReviewRefusal};

    const MAPLE: i64 = 1;
    const COMBOS: i64 = 2;
    const KITE: i64 = 3;

    fn person(id: i64) -> Person {
        let name = ["", "maple", "Combos", "kite"][usize::try_from(id).unwrap()];
        Person {
            id,
            shown: PlayerName {
                name: name.into(),
                guest: false,
            },
        }
    }

    fn tab() -> Connection {
        test_connection().0
    }

    /// maple's review, with maple, Combos and kite here, in that order.
    fn room() -> Company {
        let mut company = Company::new(MAPLE);
        for id in [MAPLE, COMBOS, KITE] {
            company.join(&tab(), Some(person(id)));
        }
        company
    }

    fn leader(company: &Company) -> Option<String> {
        company.here().leader
    }

    #[test]
    fn asking_to_show_reaches_whoever_leads_and_the_host_alone() {
        let mut company = Company::new(MAPLE);
        let [
            (maple, mut to_maple),
            (combos, mut to_combos),
            (kite, mut to_kite),
        ] = [(); 3].map(|()| test_connection());
        company.join(&maple, Some(person(MAPLE)));
        company.join(&combos, Some(person(COMBOS)));
        company.join(&kite, Some(person(KITE)));
        company.hand(Some(MAPLE), "Combos").unwrap();
        company.send_to_leader_and_host("asked", kite.id);
        assert_eq!(to_maple.try_recv().as_deref(), Ok("asked"));
        assert_eq!(to_combos.try_recv().as_deref(), Ok("asked"));
        assert!(to_kite.try_recv().is_err());
    }

    #[test]
    fn the_host_leads_as_they_come_and_the_others_are_listed_in_order() {
        let mut company = Company::new(MAPLE);
        assert!(company.join(&tab(), Some(person(COMBOS))));
        assert_eq!(leader(&company), None, "nobody leads before the host comes");
        assert!(company.join(&tab(), Some(person(MAPLE))));
        assert_eq!(leader(&company).as_deref(), Some("maple"));
        assert!(
            !company.join(&tab(), Some(person(MAPLE))),
            "a second tab brings nobody new"
        );
        assert!(!company.join(&tab(), None), "nor does a tab for nobody");
        let names: Vec<_> = company.here().people.into_iter().map(|p| p.name).collect();
        assert_eq!(names, ["Combos", "maple"]);
    }

    #[test]
    fn the_host_or_whoever_leads_hands_the_lead_to_someone_here() {
        let mut company = room();
        assert_eq!(
            company.hand(Some(KITE), "Combos"),
            Err(ReviewRefusal::NotLeading)
        );
        assert_eq!(
            company.hand(Some(MAPLE), "nobody"),
            Err(ReviewRefusal::NotHere)
        );
        assert_eq!(company.hand(Some(MAPLE), "Combos"), Ok(()));
        assert!(company.leads(Some(COMBOS)));
        assert_eq!(
            company.hand(Some(COMBOS), "kite"),
            Ok(()),
            "whoever leads hands it on"
        );
        assert_eq!(company.take(Some(COMBOS)), Err(ReviewRefusal::NotHost));
        assert_eq!(
            company.take(Some(MAPLE)),
            Ok(()),
            "and the host takes it back"
        );
        assert!(company.leads(Some(MAPLE)));
    }

    #[test]
    fn when_the_leader_has_gone_the_lead_goes_back_to_the_host() {
        let mut company = Company::new(MAPLE);
        let combos = tab();
        company.join(&tab(), Some(person(MAPLE)));
        company.join(&combos, Some(person(COMBOS)));
        company.hand(Some(MAPLE), "Combos").unwrap();
        assert_eq!(company.leave(combos.id), Some(COMBOS));
        assert!(company.leads(Some(COMBOS)), "not until they count as gone");
        assert_eq!(
            leader(&company).as_deref(),
            Some("Combos"),
            "and they're named as leading till then"
        );
        assert!(company.gone(COMBOS));
        assert!(company.leads(Some(MAPLE)));
    }

    #[test]
    fn closing_one_of_several_tabs_leaves_nobody() {
        let mut company = room();
        company.hand(Some(MAPLE), "kite").unwrap();
        let kite = tab();
        company.join(&kite, Some(person(KITE)));
        assert_eq!(company.leave(kite.id), None, "kite has another tab here");
        assert_eq!(company.leave(kite.id), None, "and a tab leaves once");
        assert!(!company.gone(KITE), "so they still lead");
        assert!(company.leads(Some(KITE)));
    }

    #[test]
    fn with_the_host_gone_too_nobody_leads_until_they_come_back() {
        let mut company = Company::new(MAPLE);
        let (maple, combos) = (tab(), tab());
        company.join(&maple, Some(person(MAPLE)));
        company.join(&combos, Some(person(COMBOS)));
        company.join(&tab(), Some(person(KITE)));
        company.hand(Some(MAPLE), "Combos").unwrap();
        company.leave(maple.id);
        assert!(
            !company.gone(MAPLE),
            "the host leaving changes nothing while Combos leads"
        );
        company.leave(combos.id);
        assert!(company.gone(COMBOS));
        assert_eq!(leader(&company), None);
        assert!(company.join(&tab(), Some(person(MAPLE))));
        assert_eq!(
            leader(&company).as_deref(),
            Some("maple"),
            "the host coming back leads"
        );
    }

    #[test]
    fn the_host_removes_someone_and_all_their_tabs() {
        let mut company = room();
        company.join(&tab(), Some(person(COMBOS)));
        company.hand(Some(MAPLE), "Combos").unwrap();
        assert_eq!(
            company.removable(Some(KITE), "Combos"),
            Err(ReviewRefusal::NotHost)
        );
        assert_eq!(
            company.removable(Some(MAPLE), "maple"),
            Err(ReviewRefusal::Yourself)
        );
        assert_eq!(
            company.removable(Some(MAPLE), "nobody"),
            Err(ReviewRefusal::NotHere)
        );
        assert_eq!(company.removable(Some(MAPLE), "Combos"), Ok(COMBOS));
        assert_eq!(company.remove(COMBOS).len(), 2);
        assert!(!company.is_here(COMBOS));
        assert!(
            company.leads(Some(MAPLE)),
            "the lead they had goes back to the host"
        );
        assert_eq!(company.count(), 2);
    }
}
