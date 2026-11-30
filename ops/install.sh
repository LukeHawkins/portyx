#!/usr/bin/env bash
#
# Install (or reload) the Portyx always-on launchd user agents:
#   1. daemon  — build the compiled binary (the SPA is embedded), install it to
#                ${PORTYX_BIN_DIR:-$HOME/.local/bin}/portyx, render its plist, (re)load it.
#   2. gateway — render the claude-code-proxy plist (if the binary + token exist)
#                and (re)load it; skipped with a hint otherwise.
#
# Both agents start now and at every login. Idempotent — safe to re-run after
# pulling changes.
set -euo pipefail

# render_plist TEMPLATE DEST
#   Fill every __NAME__ placeholder in TEMPLATE from the environment variable PX_NAME and
#   write DEST. Values are XML-escaped (& < >) and inserted literally by perl, so no sed
#   metacharacter (& | \\ /) needs escaping. They travel through the environment, never a
#   command line, so `ps` shows nothing. The file is created under umask 077 (0600) and
#   moved into place, so a token never sits in a world-readable file. An unknown
#   placeholder is left as it is.
render_plist() {
  local src="$1" dst="$2" tmp="$2.tmp.$$"
  ( umask 077
    /usr/bin/perl -pe '
      s{__([A-Z][A-Z_]*)__}{
        my ($whole, $key) = ($&, "PX_$1");
        if (exists $ENV{$key}) {
          my $v = $ENV{$key};
          $v =~ s/&/&amp;/g; $v =~ s/</&lt;/g; $v =~ s/>/&gt;/g;
          $v;
        } else { $whole }
      }ge;
    ' "$src" > "$tmp" ) || { rm -f "$tmp"; return 1; }
  chmod 600 "$tmp"
  mv "$tmp" "$dst"
}

main() {

DRY=0
for a in "$@"; do
  case "$a" in
    --dry-run) DRY=1 ;;
    *) echo "usage: bash ops/install.sh [--dry-run]" >&2; exit 2 ;;
  esac
done

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LAUNCH_AGENTS="$HOME/Library/LaunchAgents"
LOG_DIR="$HOME/Library/Logs/portyx"
ENV_FILE="$REPO_ROOT/.env.local"

BUN="$(command -v bun || true)"
if [[ -z "$BUN" ]]; then
  echo "error: bun not found on PATH. Install it first (https://bun.sh)" >&2
  exit 1
fi
BIN_DIR="${PORTYX_BIN_DIR:-$HOME/.local/bin}"
BIN_DST="$BIN_DIR/portyx"

if [[ $DRY -eq 1 ]]; then
  echo "portyx install (dry run: nothing is built, written or loaded)"
else
  mkdir -p "$LOG_DIR" "$LAUNCH_AGENTS"
fi

# (re)load an installed plist so it runs now and at login.
reload_agent() {
  local dst="$1"
  launchctl unload "$dst" 2>/dev/null || true
  launchctl load "$dst"
}

# --- daemon -----------------------------------------------------------------
if [[ $DRY -eq 1 ]]; then
  echo "› Would build the binary: bun run build:binary"
  echo "› Would install the binary to $BIN_DST (copy to a temp file, chmod 755, rename)"
else
  echo "› Building the binary..."
  ( cd "$REPO_ROOT" && "$BUN" run build:binary )
  if [[ ! -f "$REPO_ROOT/dist/portyx" ]]; then
    echo "error: dist/portyx was not built." >&2
    exit 1
  fi
  # Copy to a temp file in the same folder, then rename. A rename never changes the
  # file a running daemon has open.
  mkdir -p "$BIN_DIR"
  BIN_TMP="$BIN_DST.tmp.$$"
  cp "$REPO_ROOT/dist/portyx" "$BIN_TMP" || { rm -f "$BIN_TMP"; exit 1; }
  chmod 755 "$BIN_TMP"
  mv "$BIN_TMP" "$BIN_DST"
  echo "OK binary installed: $BIN_DST"
fi
case ":$PATH:" in
  *":$BIN_DIR:"*) ;;
  *) echo "Hint: $BIN_DIR is not on your PATH. Add it to run \`portyx doctor\`." ;;
esac

# Read WALLPAPERS_DIR from env, else from .env.local.
WALLPAPERS_DIR="${WALLPAPERS_DIR:-}"
if [[ -z "$WALLPAPERS_DIR" && -f "$ENV_FILE" ]]; then
  WALLPAPERS_DIR="$(grep -E '^[[:space:]]*WALLPAPERS_DIR=' "$ENV_FILE" | tail -1 \
    | sed -E 's/^[[:space:]]*WALLPAPERS_DIR=//; s/[[:space:]]+#.*$//; s/^"(.*)"$/\1/; s/^'\''(.*)'\''$/\1/' || true)"
fi
if [[ -z "$WALLPAPERS_DIR" ]]; then
  echo "Optional: pick an image folder in Settings > Background."
fi

# Read PORTYX_BACKUP_DIR (optional) the same way: env, else .env.local. Empty = the default folder
# `<data dir>/backups` until the user picks a folder in Settings.
PORTYX_BACKUP_DIR="${PORTYX_BACKUP_DIR:-}"
if [[ -z "$PORTYX_BACKUP_DIR" && -f "$ENV_FILE" ]]; then
  PORTYX_BACKUP_DIR="$(grep -E '^[[:space:]]*PORTYX_BACKUP_DIR=' "$ENV_FILE" | tail -1 \
    | sed -E 's/^[[:space:]]*PORTYX_BACKUP_DIR=//; s/[[:space:]]+#.*$//; s/^"(.*)"$/\1/; s/^'\''(.*)'\''$/\1/' || true)"
fi
if [[ -z "$PORTYX_BACKUP_DIR" ]]; then
  echo "Config backup is on: it uses the default folder next to config.json until you choose a folder in Settings."
fi

DAEMON_LABEL="eu.lukehawkins.portyx.daemon"
DAEMON_DST="$LAUNCH_AGENTS/$DAEMON_LABEL.plist"
if [[ $DRY -eq 1 ]]; then
  echo "› Would render daemon plist to $DAEMON_DST and load it"
else
  echo "› Rendering daemon plist to $DAEMON_DST"
  PX_BIN="$BIN_DST" PX_HOME="$HOME" \
    PX_WALLPAPERS_DIR="$WALLPAPERS_DIR" PX_PORTYX_BACKUP_DIR="$PORTYX_BACKUP_DIR" \
    render_plist "$REPO_ROOT/ops/launchd/$DAEMON_LABEL.plist" "$DAEMON_DST"
  reload_agent "$DAEMON_DST"
  echo "OK $DAEMON_LABEL: serving http://localhost:5050"
fi

# --- gateway (claude-code-proxy) --------------------------------------------
# Needs the built binary (ops/build-gateway.sh) and a bearer token in .env.local.
GATEWAY_LABEL="eu.lukehawkins.portyx.gateway"
GATEWAY_BIN="$REPO_ROOT/ops/bin/claude-code-proxy"
CLAUDE_BIN="$(command -v claude || true)"

# Read LLM_GATEWAY_TOKEN from the environment, else from .env.local (strip a
# trailing inline comment and surrounding quotes).
TOKEN="${LLM_GATEWAY_TOKEN:-}"
if [[ -z "$TOKEN" && -f "$ENV_FILE" ]]; then
  # `|| true`: a missing token line makes grep exit 1, which would abort `set -e`.
  TOKEN="$(grep -E '^[[:space:]]*LLM_GATEWAY_TOKEN=' "$ENV_FILE" | tail -1 \
    | sed -E 's/^[[:space:]]*LLM_GATEWAY_TOKEN=//; s/[[:space:]]+#.*$//; s/^"(.*)"$/\1/; s/^'\''(.*)'\''$/\1/' || true)"
fi
MODEL="${CLAUDE_MODEL:-sonnet}"

# --- AI token for the daemon -------------------------------------------------
# The daemon proxies AI calls and adds the token itself, so the browser never holds
# it. Write the token once into <config dir>/ai-token (mode 0600). Never overwrite an
# existing file (a token set in Settings wins) and never print the token.
AI_TOKEN="$TOKEN"
if [[ -z "$AI_TOKEN" ]]; then
  AI_TOKEN="${VITE_GATEWAY_TOKEN:-}"
fi
if [[ -z "$AI_TOKEN" && -f "$ENV_FILE" ]]; then
  AI_TOKEN="$(grep -E '^[[:space:]]*VITE_GATEWAY_TOKEN=' "$ENV_FILE" | tail -1 \
    | sed -E 's/^[[:space:]]*VITE_GATEWAY_TOKEN=//; s/[[:space:]]+#.*$//; s/^"(.*)"$/\1/; s/^'\''(.*)'\''$/\1/' || true)"
fi
CONFIG_DIR="${PORTYX_CONFIG_DIR:-$HOME/Library/Application Support/portyx}"
AI_TOKEN_FILE="$CONFIG_DIR/ai-token"
if [[ $DRY -eq 1 ]]; then
  if [[ -n "$AI_TOKEN" && ! -e "$AI_TOKEN_FILE" ]]; then
    echo "› Would write the daemon AI token to $AI_TOKEN_FILE (mode 0600)"
  fi
elif [[ -n "$AI_TOKEN" && ! -e "$AI_TOKEN_FILE" ]]; then
  ( umask 077; mkdir -p "$CONFIG_DIR" )
  ( umask 077; printf '%s\n' "$AI_TOKEN" > "$AI_TOKEN_FILE.tmp.$$" )
  chmod 600 "$AI_TOKEN_FILE.tmp.$$"
  mv "$AI_TOKEN_FILE.tmp.$$" "$AI_TOKEN_FILE"
  echo "OK daemon AI token written to $AI_TOKEN_FILE (mode 0600)"
elif [[ -n "$AI_TOKEN" ]]; then
  echo "› daemon AI token: kept the existing $AI_TOKEN_FILE"
fi
unset AI_TOKEN

if [[ ! -x "$GATEWAY_BIN" ]]; then
  echo "› gateway: skipped. Binary missing. Run: bash ops/build-gateway.sh"
elif [[ -z "$CLAUDE_BIN" ]]; then
  echo "› gateway: skipped. \`claude\` is not on PATH (the proxy shells out to it)."
elif [[ -z "$TOKEN" ]]; then
  echo "› gateway: skipped. Set LLM_GATEWAY_TOKEN in .env.local (a strong random value)."
else
  GATEWAY_DST="$LAUNCH_AGENTS/$GATEWAY_LABEL.plist"
  # The token goes through the environment (never argv) and is XML-escaped by render_plist.
  if [[ $DRY -eq 1 ]]; then
    echo "› Would render gateway plist to $GATEWAY_DST and load it"
  else
    echo "› Rendering gateway plist to $GATEWAY_DST"
    PX_WORKDIR="$REPO_ROOT" PX_HOME="$HOME" PX_CLAUDE_DIR="$(dirname "$CLAUDE_BIN")" \
      PX_CLAUDE_MODEL="$MODEL" PX_LLM_GATEWAY_TOKEN="$TOKEN" \
      render_plist "$REPO_ROOT/ops/launchd/$GATEWAY_LABEL.plist" "$GATEWAY_DST"
    reload_agent "$GATEWAY_DST"
    echo "OK $GATEWAY_LABEL: proxying http://localhost:8787 (model: $MODEL)"
  fi
fi

echo
echo "  logs:   tail -f $LOG_DIR/{daemon,gateway}.log"
echo "  status: launchctl list | grep portyx"
}

# Run only when executed, so a test can `source` this file and call render_plist alone.
if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
  main "$@"
fi
