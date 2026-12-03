-- A game, and a link to one, may be any whole size from 9 to 19, the sizes the rating model was
-- made for (server/src/ratings/MODEL.md). Ratings are still kept only at the ladder's 9, 13 and 19.
alter table game
    drop constraint game_size_check,
    add constraint game_size_check check (size between 9 and 19);
alter table challenge
    drop constraint challenge_size_check,
    add constraint challenge_size_check check (size between 9 and 19);
