-- Reviews: a game gone over together, or alone, and kept (see server/src/reviews.rs). Its tree of
-- moves, lines and notes is SGF, which browsers write and read and the server only keeps. Until
-- anything is done to it, it's the game's own moves as played, and `tree` is null. `at` is where
-- its leader last was: a node, as the child taken at each step from the start, the line first.
create table review (
    id bigint generated always as identity primary key,
    key text not null unique,   -- its address, /analysis?review=<key>: random, so a private one isn't found
    game bigint not null references game,
    host bigint not null references player,
    title text not null check (length(title) between 1 and 80),
    public boolean not null,
    tree text,
    at int[] not null default '{}',
    started timestamptz not null default now(),
    changed timestamptz not null default now()
);
create index review_host on review (host, changed desc);
create index review_game on review (game, changed desc);

-- What's said in a review, after its game's own chat: each remark at the node its sender was on,
-- and how many moves in that was. A remark says something, or links to a review started from here.
create table review_remark (
    id bigint generated always as identity primary key,
    review bigint not null references review on delete cascade,
    player bigint not null references player,
    at int[] not null,
    moves int not null check (moves >= 0),
    text text check (length(text) between 1 and 500),
    opened text,   -- the key of the review started from here, which may since have been deleted
    sent timestamptz not null default now(),
    check ((text is null) <> (opened is null))
);
create index review_remark_review on review_remark (review, id);

-- Who a review's host has removed from it: they can't come back into it.
create table review_removed (
    review bigint not null references review on delete cascade,
    player bigint not null references player,
    primary key (review, player)
);
