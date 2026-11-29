#!/usr/bin/env bash
# Build the client, then run the server, which serves it on http://localhost:3000.
set -euo pipefail
cd "$(dirname "$0")"

(cd client && npm install && npm run build)
cargo run --manifest-path server/Cargo.toml
