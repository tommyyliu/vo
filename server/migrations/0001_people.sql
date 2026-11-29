-- Anyone who plays. For now, everyone signs up with an email and password.
create table player (
    id bigint generated always as identity primary key,
    name text not null,
    created timestamptz not null default now()
);

-- Names are unique regardless of case, so nobody can pass as "Tommy" beside "tommy".
create unique index player_name on player (lower(name));

-- A way to sign in. Only 'email' for now; Google and Discord come later.
create table identity (
    provider text not null,
    subject text not null,  -- the provider's id for this person; for 'email', the lowercased address
    player bigint not null references player,
    password text,          -- argon2id PHC string, for 'email' only
    primary key (provider, subject)
);

-- A signed-in browser. The cookie holds a random token; only its SHA-256 is kept here.
create table session (
    token_hash bytea primary key,
    player bigint not null references player,
    created timestamptz not null default now()
);
