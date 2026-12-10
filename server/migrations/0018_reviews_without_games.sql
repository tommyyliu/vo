-- A review can go over a tree that isn't a game's: an SGF file, moves tried on an empty board, or
-- a game played on one device or against the bot. It has no game, so its tree is all it has: it
-- says the board, the players if it names them, and every move.
alter table review alter column game drop not null;
alter table review add constraint review_game_or_tree check (game is not null or tree is not null);
