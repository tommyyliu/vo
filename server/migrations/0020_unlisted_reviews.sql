-- Public reviews are listed. An unlisted review opens by link, but is never
-- offered by Watch, a game, or someone else's view of the host's profile.
alter table review add column unlisted boolean not null default false,
    add constraint review_visibility check (not (public and unlisted));
