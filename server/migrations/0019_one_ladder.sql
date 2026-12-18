-- Ratings may be kept at any size a game can have, not only 9, 13 and 19: the ladder is at the
-- standard size, 12, for now, and can grow again (LADDER_SIZES in server/src/games.rs). The server
-- rates every game again when it starts with ratings kept at other sizes (ratings::store::outdated),
-- which fills this table at the ladder's sizes.
alter table rating
    drop constraint rating_size_check,
    add constraint rating_size_check check (size between 9 and 19);
