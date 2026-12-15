#!/usr/bin/env bash
# Build the client, with the rules it plays by (rules/wasm/build.sh, run by npm's prebuild) and the
# bot's files (client/scripts/fetch-bot.mjs, fetched the first time), then run the server, which
# serves it on http://localhost:3000, on Linux. On a Mac: ./dev-mac.sh. To run every check there
# is: ./check.sh
#
# It uses the distribution's Postgres through its socket, as you, so no password is needed (TCP to
# localhost would meet Fedora's default "ident" login, which fails). Node builds the client if it's
# installed, and Bun does if it isn't. DATABASE_URL, if set, is used instead.
#
# It listens on every interface, so a phone on the same network can play too: it prints the address
# to open there. That's plain HTTP; see dev-mac.sh for what it leaves out. Fedora Workstation's
# firewall lets port 3000 in already; elsewhere, open it (sudo firewall-cmd --add-port=3000/tcp). To
# keep it to this machine: VO_ADDR=127.0.0.1:3000 ./dev-linux.sh
set -euo pipefail
cd "$(dirname "$0")"

SOCKET=/var/run/postgresql
export DATABASE_URL="${DATABASE_URL:-postgres:///vo?host=$SOCKET}"

if ! pg_isready -q -h "$SOCKET"; then
  cat >&2 <<MSG
Postgres isn't running. Start it with: sudo systemctl start postgresql
The first time, on Fedora, set it up with:
  sudo dnf install postgresql-server
  sudo postgresql-setup --initdb
  sudo systemctl enable --now postgresql
  sudo -u postgres createuser --superuser "$USER"
MSG
  exit 1
fi
if ! psql -h "$SOCKET" -d postgres -c '' >/dev/null 2>&1; then
  echo "Postgres has no role for $USER: sudo -u postgres createuser --superuser \"$USER\"" >&2
  exit 1
fi
psql -h "$SOCKET" -d vo -c '' >/dev/null 2>&1 || createdb -h "$SOCKET" vo

if command -v npm >/dev/null; then
  (cd client && npm install && npm run build)
elif command -v bun >/dev/null; then
  # --bun stands Bun in for node in the build's own scripts.
  (cd client && bun install && bun --bun run build)
else
  echo "Install Node (sudo dnf install nodejs) or Bun to build the client." >&2
  exit 1
fi
export VO_ADDR="${VO_ADDR:-0.0.0.0:3000}"
port="${VO_ADDR##*:}"
echo "On this machine: http://localhost:$port"
if [[ "$VO_ADDR" == 0.0.0.0:* ]]; then
  for ip in $(hostname -I 2>/dev/null); do
    [[ "$ip" == *:* ]] || echo "On your network: http://$ip:$port"
  done
fi
cargo run -p vo-server
