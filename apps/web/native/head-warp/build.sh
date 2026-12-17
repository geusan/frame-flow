#!/bin/sh
set -eu
cd "$(dirname "$0")"
rustc --crate-type cdylib --target wasm32-unknown-unknown -C opt-level=3 \
    -C panic=abort -C strip=symbols -C target-feature=+simd128 lib.rs \
    -o ../../public/avatars/head-warp-v1.wasm
