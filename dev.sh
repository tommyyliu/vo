#!/usr/bin/env bash
# Build the client, then run the server, which serves it on http://localhost:3000.
set -euo pipefail
cd "$(dirname "$0")"

export DATABASE_URL=postgres://localhost/vo
pg_isready -q || { echo "Postgres isn't running: start Postgres.app"; exit 1; }
psql -d vo -c '' >/dev/null 2>&1 || createdb vo

(cd client && npm install && npm run build)
cargo run --manifest-path server/Cargo.toml
