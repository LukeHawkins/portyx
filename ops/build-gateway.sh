#!/usr/bin/env bash
#
# Build the LLM gateway (claude-code-proxy, Rust) from source and drop the
# single release binary into ops/bin/. The daemon and SPA never link this: the
# gateway is a *separate* always-on OpenAI-compatible endpoint (see DECISIONS.md).
#
# Licence: claude-code-proxy is CC BY-NC-SA 4.0 (NON-COMMERCIAL). Fine for this
# personal/internal tool; revisit if it ever serves commercial workloads.
#
# Idempotent: re-running fetches the pinned tag and verifies its commit SHA and rebuilds only if needed.
set -euo pipefail

# Pin the upstream release so builds are reproducible. Bump deliberately.
GATEWAY_REPO="https://github.com/i-am-logger/claude-code-proxy.git"
GATEWAY_TAG="claude-code-proxy-v0.4.0"
# Commit the tag pointed to when pinned (git ls-remote <repo> refs/tags/<tag>).
# A moved or re-pushed tag fails the check below.
GATEWAY_SHA="84027634d439daf10924833ab510d37afe918668"

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SRC_DIR="$REPO_ROOT/ops/.gateway-src"      # gitignored clone/build tree
BIN_DIR="$REPO_ROOT/ops/bin"               # gitignored output
BIN_DST="$BIN_DIR/claude-code-proxy"

if ! command -v cargo >/dev/null 2>&1; then
  echo "error: cargo not found: install the Rust toolchain (https://rustup.rs)" >&2
  exit 1
fi

echo "› Fetching ${GATEWAY_TAG}…"
if [[ -d "$SRC_DIR/.git" ]]; then
  git -C "$SRC_DIR" fetch --depth 1 origin "refs/tags/$GATEWAY_TAG" --quiet
  git -C "$SRC_DIR" -c advice.detachedHead=false checkout --quiet FETCH_HEAD
else
  rm -rf "$SRC_DIR"
  git clone --depth 1 --branch "$GATEWAY_TAG" "$GATEWAY_REPO" "$SRC_DIR" --quiet
fi

ACTUAL_SHA="$(git -C "$SRC_DIR" rev-parse HEAD)"
if [[ "$ACTUAL_SHA" != "$GATEWAY_SHA" ]]; then
  echo "error: gateway commit mismatch (expected $GATEWAY_SHA, got $ACTUAL_SHA). Refusing to build." >&2
  exit 1
fi
echo "› Verified commit ${GATEWAY_SHA:0:12}"

echo "› Building release binary (cargo build --release)…"
( cd "$SRC_DIR" && cargo build --release --quiet )

echo "› Installing → $BIN_DST"
mkdir -p "$BIN_DIR"
cp "$SRC_DIR/target/release/claude-code-proxy" "$BIN_DST"
chmod +x "$BIN_DST"

echo "✓ gateway built: $("$BIN_DST" --version)"
echo "  licence: CC BY-NC-SA 4.0 (non-commercial): see DECISIONS.md"
echo "  next:    bash ops/install.sh   # render + load the launchd agent"
