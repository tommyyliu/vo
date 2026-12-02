-- When a game started: when each side had made a first move, with the second move. Until then the
-- clocks don't run, and a side slow to make its first move calls the game off. Kept as a fact,
-- not worked out from the moves, so taking a move back never unstarts a game.
alter table game add column started timestamptz;
update game set started = move.played
from move
where move.game = game.id and move.number = 2;
