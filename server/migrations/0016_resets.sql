-- A link sent to set a forgotten password again. As with sessions and confirmations, the link holds
-- a random token and only its SHA-256 is kept here. Using it uses it up, and every other link sent
-- to the same address. See server/src/resetting.rs.
create table password_reset (
    token_hash bytea primary key,
    provider text not null default 'email' check (provider = 'email'),
    subject text not null,
    created timestamptz not null default now(),
    foreign key (provider, subject) references identity on delete cascade
);

-- The latest link sent to an address, for how soon another may be.
create index password_reset_sent on password_reset (subject, created);
