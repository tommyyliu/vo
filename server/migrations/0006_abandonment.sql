-- A game can end by abandonment: a side left it, and the other claimed the win.
alter table game drop constraint game_ended_by_check;
alter table game add constraint game_ended_by_check
    check (ended_by in ('passes', 'resignation', 'interrupted', 'aborted', 'time', 'abandonment'));
