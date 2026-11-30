#!/usr/bin/env bash
# Build the rules for the browser: the `rules` crate compiled to WebAssembly through this crate,
# with its JavaScript glue, into client/src/lib/board/wasm, which is not committed. The client's
# build runs this first (npm's prebuild), so `npm run build` works from a clean checkout. Takes a
# moment when nothing has changed.
#
# Needs, besides Rust, the wasm32 target and wasm-bindgen-cli at exactly the version this crate
# pins. Both are installed below if missing (the CLI compiles from source, which takes minutes).
set -euo pipefail
cd "$(dirname "$0")/../.."

BINDGEN=0.2.127

rustup target list --installed | grep -qx wasm32-unknown-unknown \
  || rustup target add wasm32-unknown-unknown
[ "$(wasm-bindgen --version 2>/dev/null)" = "wasm-bindgen $BINDGEN" ] \
  || { echo "Installing wasm-bindgen-cli $BINDGEN (a few minutes the first time)..."; \
       cargo install wasm-bindgen-cli --version "$BINDGEN" --locked --force; }

cargo build -p rules-wasm --profile wasm-release --target wasm32-unknown-unknown
wasm-bindgen --target web --out-dir client/src/lib/board/wasm \
  target/wasm32-unknown-unknown/wasm-release/rules_wasm.wasm
