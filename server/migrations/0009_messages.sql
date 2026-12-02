-- What's said in a game, by its players or by those watching it. While the game goes on, the
-- players see only what the players said, and the watchers only what the watchers said; once it's
-- over, everyone sees everything (see server/src/rooms/chat.rs). Whether a message is the players'
-- is whether its player is one of the game's.
create table message (
    id bigint generated always as identity primary key,
    game bigint not null references game,
    player bigint not null references player,
    after_moves int not null check (after_moves >= 0),   -- how many moves had been played
    text text not null check (length(text) between 1 and 500),
    sent timestamptz not null default now()
);
create index message_game on message (game, id);
