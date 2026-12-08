-- When an account showed its email address is its own, by opening the link sent to it; null until
-- then. See server/src/confirming.rs.
alter table identity add column confirmed timestamptz;

-- A link sent to confirm an email address. The link holds a random token; only its SHA-256 is kept
-- here, as with sessions. Opening it uses it up.
create table confirmation (
    token_hash bytea primary key,
    provider text not null default 'email' check (provider = 'email'),
    subject text not null,
    created timestamptz not null default now(),
    foreign key (provider, subject) references identity on delete cascade
);

-- The latest link sent to an address, for how soon another may be.
create index confirmation_sent on confirmation (subject, created);
