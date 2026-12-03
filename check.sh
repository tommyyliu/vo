#!/usr/bin/env bash
# Every check there is, in order, stopping at the first that fails:
#
#   1. Rust: formatting, lints, and the tests, which also write the client's copies of the wire types
#      (client/src/lib/live/bindings, see .cargo/config.toml), so the client is checked against them.
#   2. The client build, with the rules' WebAssembly and the bot's files, and the browser's rules
#      against the server's.
#   3. The client's types, and its unit tests.
#   4. The end-to-end tests, in Chrome, against a server and database of their own (client/e2e/run.mjs).
#
# Needs Postgres running and Chrome installed. The end-to-end tests take several minutes; to run some
# of them alone: cd client && npm run e2e -- matchmaking recovery
set -euo pipefail
cd "$(dirname "$0")"

cargo fmt --check
cargo clippy -q --workspace --all-targets -- -D warnings
cargo test -q --workspace

(cd client && npm run build)
node rules/wasm/agree.mjs

(cd client && npm run check && npm test)
(cd client && E2E_NO_BUILD=1 npm run e2e)
