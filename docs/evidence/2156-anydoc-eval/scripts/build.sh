#!/bin/sh
# Build anydoc v0.2.5 (examples/convert) inside a rust container.
# Usage (from a scratch directory that contains ./src = git checkout of tag v0.2.5):
#   sh build.sh <scratch-dir>
# Step 1 fetches crates with network; step 2 builds with --network none, so
# build scripts of dependencies run without network.
set -eu
E="$1"
RUST=rust@sha256:e8e9a26557403bec5a37ba8b0c3f57ec0992f984ade7dee820071ab418a86b85
mkdir -p "$E/cargo-home" "$E/work" "$E/bin"
docker run --rm --user 1000:1000 -e CARGO_HOME=/cargo -e HOME=/tmp \
  -v "$E/src:/src:ro" -v "$E/cargo-home:/cargo" "$RUST" \
  sh -c 'cd /src && cargo fetch --locked && cargo --version && rustc --version'
docker run --rm --network none --user 1000:1000 -e CARGO_HOME=/cargo -e HOME=/tmp \
  -v "$E/src:/src:ro" -v "$E/cargo-home:/cargo:ro" -v "$E/work:/work" -v "$E/bin:/bin-out" "$RUST" \
  sh -c 'cp -r /src/. /work/anydoc && cd /work/anydoc && cargo build --release --locked --offline -p anydoc --example convert && cp target/release/examples/convert /bin-out/anydoc-convert && sha256sum /bin-out/anydoc-convert'
