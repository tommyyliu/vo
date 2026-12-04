-- Whether a game began from a link, between people who know each other, rather than from a search:
-- its page then offers no search for another game. A rematch keeps its game's.
alter table game add column by_link boolean not null default false;
update game set by_link = true where id in (select game from challenge where game is not null);
