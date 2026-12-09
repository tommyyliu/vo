-- The stones a game's players agreed were dead, when two passes ended it: indices into the
-- stones of the position its moves left, in order. The result was scored without them
-- (rules::Analysis::without). Null for a game that ended another way, or before marking was.
alter table game add column dead integer[];
