-- Each side's time left when the game ended, saved with its result, so a finished game shows the
-- clocks as they stopped: a side that ran out shows nothing left. Null while the game goes on, and
-- for a game a restart interrupted, whose clocks stopped with the server.
alter table game
    add column black_left_ms int check (black_left_ms >= 0),
    add column white_left_ms int check (white_left_ms >= 0),
    add check ((black_left_ms is null) = (white_left_ms is null));
