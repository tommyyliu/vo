-- Nobody chooses a side any more: a game's sides are drawn when it starts, and komi makes either
-- as good. So a link no longer keeps one.
alter table challenge drop column color;
