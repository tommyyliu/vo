-- Clocks. A game has a Fischer clock: each side starts with base_ms, and gains increment_ms with
-- every move it makes. Each move keeps how long its player had left once it was played, increment
-- included, so a room can be rebuilt from the database, and a game reviewed with its clocks.
--
-- Games from before had no clock. They're all over, and are given the one games now start with.
alter table game
    add column base_ms int not null default 600000 check (base_ms > 0),
    add column increment_ms int not null default 10000 check (increment_ms >= 0);
alter table game
    alter column base_ms drop default,
    alter column increment_ms drop default;

alter table move add column left_ms int not null default 600000 check (left_ms >= 0);
alter table move alter column left_ms drop default;

-- A game can now end with a side's clock run out.
alter table game drop constraint game_ended_by_check;
alter table game add constraint game_ended_by_check
    check (ended_by in ('passes', 'resignation', 'interrupted', 'aborted', 'time'));
