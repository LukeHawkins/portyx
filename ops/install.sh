#!/usr/bin/env bash
#
# Install (or reload) the Portyx daemon as an always-on launchd user agent:
#   1. build the SPA the daemon serves in prod,
#   2. render the plist template with this machine's paths,
#   3. (re)load the agent so it starts now and at every login.
#
# Idempotent — safe to re-run after pulling changes.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LABEL="eu.lukehawkins.portyx.daemon"
PLIST_SRC="$REPO_ROOT/ops/launchd/$LABEL.plist"
PLIST_DST="$HOME/Library/LaunchAgents/$LABEL.plist"
LOG_DIR="$HOME/Library/Logs/portyx"

BUN="$(command -v bun || true)"
if [[ -z "$BUN" ]]; then
  echo "error: bun not found on PATH — install it first (https://bun.sh)" >&2
  exit 1
fi
BUN_DIR="$(dirname "$BUN")"

echo "› Building the SPA…"
( cd "$REPO_ROOT" && "$BUN" run build )

echo "› Preparing directories…"
mkdir -p "$LOG_DIR" "$HOME/Library/LaunchAgents"

echo "› Rendering launchd plist → $PLIST_DST"
sed -e "s|__BUN__|$BUN|g" \
    -e "s|__BUN_DIR__|$BUN_DIR|g" \
    -e "s|__WORKDIR__|$REPO_ROOT|g" \
    -e "s|__HOME__|$HOME|g" \
    "$PLIST_SRC" > "$PLIST_DST"

echo "› (Re)loading the agent…"
launchctl unload "$PLIST_DST" 2>/dev/null || true
launchctl load "$PLIST_DST"

echo "✓ $LABEL installed — serving http://localhost:5050"
echo "  logs:   tail -f $LOG_DIR/daemon.log"
echo "  status: launchctl list | grep portyx"
