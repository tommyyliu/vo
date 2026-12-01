-- A game between two players. Its moves are rows of `move`; its result is set once, when it ends.
create table game (
    id bigint generated always as identity primary key,
    black bigint not null references player,
    white bigint not null references player,
    size int not null check (size in (9, 13, 19)),  -- stones across the board
    komi double precision not null,                  -- a share of the board, given to White
    created timestamptz not null default now(),

    -- The result, all null while the game goes on.
    ended timestamptz,
    ended_by text check (ended_by in ('passes', 'resignation', 'interrupted', 'aborted')),
    winner text check (winner in ('B', 'W')),        -- null for a tie, an interrupted or aborted game
    margin double precision,                         -- komi included; only when passes ended it
    check ((ended is null) = (ended_by is null))
);

-- One move of a game, numbered from 1. A pass has no point. The fingerprint is of the position the
-- move led to: replaying the game later, with whatever rules the server then runs, is checked
-- against it, so a game the rules no longer replay as it was played is caught, not shown wrong.
create table move (
    game bigint not null references game,
    number int not null check (number >= 1),
    x double precision,
    y double precision,
    fingerprint text not null,                       -- 16 hex digits: see Position::fingerprint
    played timestamptz not null default now(),
    primary key (game, number),
    check ((x is null) = (y is null))
);

-- An invitation to a game, sent as a link. Open until someone accepts it or its maker cancels it,
-- though it can be accepted only while its maker's page for it is open (see server/src/lobby.rs).
create table challenge (
    id text primary key,                             -- random: having the link is the invitation
    challenger bigint not null references player,
    size int not null check (size in (9, 13, 19)),
    color text not null check (color in ('random', 'B', 'W')),  -- the challenger's
    created timestamptz not null default now(),
    cancelled timestamptz,
    game bigint references game,                     -- the game it became, once accepted
    check (cancelled is null or game is null)
);
