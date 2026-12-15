#!/usr/bin/env bash
# Build the client, with the rules it plays by (rules/wasm/build.sh, run by npm's prebuild) and the
# bot's files (client/scripts/fetch-bot.mjs, fetched the first time), then run the server, which
# serves it on http://localhost:3000, on a Mac, with Postgres.app. On Linux: ./dev-linux.sh. To run
# every check there is: ./check.sh
#
# To play from a phone on the same Wi-Fi, run VO_ADDR=0.0.0.0:3000 ./dev-mac.sh and open this Mac's
# address on port 3000 there. That's plain HTTP, which browsers don't treat as secure away from
# localhost: a debug build's session cookie works there (see COOKIE_ATTRIBUTES in
# server/src/auth.rs), but features browsers keep for secure pages, such as the clipboard, don't.
set -euo pipefail
cd "$(dirname "$0")"

export DATABASE_URL=postgres://localhost/vo
pg_isready -q || { echo "Postgres isn't running: start Postgres.app"; exit 1; }
psql -d vo -c '' >/dev/null 2>&1 || createdb vo

(cd client && npm install && npm run build)
cargo run -p vo-server
