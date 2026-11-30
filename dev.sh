#!/usr/bin/env bash
# Build the client, with the rules it plays by (rules/wasm/build.sh, run by npm's prebuild), then
# run the server, which serves it on http://localhost:3000 (VO_ADDR=0.0.0.0:3000 ./dev.sh to reach
# it from a phone).
set -euo pipefail
cd "$(dirname "$0")"

export DATABASE_URL=postgres://localhost/vo
pg_isready -q || { echo "Postgres isn't running: start Postgres.app"; exit 1; }
psql -d vo -c '' >/dev/null 2>&1 || createdb vo

(cd client && npm install && npm run build)
cargo run -p vo-server
