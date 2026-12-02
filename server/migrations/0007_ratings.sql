-- Ratings: see server/src/ratings/MODEL.md.

-- What's believed of a player's strength: the model's weights and their covariance, as of a
-- moment. Null until their first rated game.
alter table player add column strength jsonb;

-- Each player's rating where games are played now, read off their strength each time it changes,
-- so the ladder and profiles don't read beliefs. Time away only adds to the level's variance, so
-- a rating as of now is worked out from these and `at`.
create table rating (
    player bigint not null references player,
    size int not null check (size in (9, 13, 19)),
    rating double precision not null,
    variance double precision not null,         -- the rating's, at `at`
    level_variance double precision not null,   -- the level's, at `at`: what time away adds to
    at timestamptz not null,
    primary key (player, size)
);
create index rating_ladder on rating (size, rating desc);

-- Whether a game is rated, decided when it's made: when both players have accounts.
alter table game add column rated boolean not null default false;
alter table game alter column rated drop default;
-- Each side's rating at the game's point, before it and, once it's been rated, after.
alter table game add column ratings jsonb;
