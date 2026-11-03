#!/usr/bin/env bash
#
# Remove portyx from this Mac: launchd agents, plists, the installed binary, built binaries, caches.
# Lists what it removes first. Never deletes user data unless you pass --purge
# AND type "yes" at the prompt.
#
# Usage: bash ops/uninstall.sh [--dry-run] [--purge]
#   --dry-run  list the actions, change nothing
#   --purge    also delete your data (config, to-dos, rice folder) after a prompt
set -euo pipefail

DRY=0; PURGE=0
for a in "$@"; do
  case "$a" in
    --dry-run) DRY=1 ;;
    --purge) PURGE=1 ;;
    *) echo "usage: bash ops/uninstall.sh [--dry-run] [--purge]" >&2; exit 2 ;;
  esac
done

if [[ -z "${HOME:-}" ]]; then
  echo "error: HOME is empty. Refusing to run." >&2
  exit 1
fi

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
AGENTS_DIR="$HOME/Library/LaunchAgents"
UID_N="$(id -u)"

PLISTS=()
for label in eu.lukehawkins.portyx.daemon eu.lukehawkins.portyx.gateway; do
  [[ -e "$AGENTS_DIR/$label.plist" ]] && PLISTS+=("$AGENTS_DIR/$label.plist")
done

REMOVE=()
for f in "${PLISTS[@]+"${PLISTS[@]}"}"; do REMOVE+=("$f"); done
# The installed binary: only a file whose `version` output starts with "portyx ".
BIN_DST="${PORTYX_BIN_DIR:-$HOME/.local/bin}/portyx"
if [[ -f "$BIN_DST" && -x "$BIN_DST" && ! -L "$BIN_DST" ]]; then
  if "$BIN_DST" version 2>/dev/null | head -n 1 | grep -q '^portyx '; then
    REMOVE+=("$BIN_DST")
  else
    echo "Note: $BIN_DST is not a portyx binary, so it is kept."
  fi
fi
for d in "$REPO_ROOT/ops/bin" "$REPO_ROOT/ops/.gateway-src" "$HOME/Library/Logs/portyx" "$HOME/Library/Caches/portyx"; do
  [[ -e "$d" ]] && REMOVE+=("$d")
done

DATA=()
SKIPPED=()
add_data() {
  local d="$1" x base
  [[ -n "$d" ]] || return 0
  # Strip all trailing slashes: the stored path is the one rm -rf runs on.
  while [[ "$d" == */ ]]; do d="${d%/}"; done
  [[ -e "$d" || -L "$d" ]] || return 0
  # A symlink could point outside portyx, and rm -rf would follow a trailing-slash form.
  if [[ -L "$d" ]]; then
    echo "Note: $d is a symlink, so it is never deleted."
    return 0
  fi
  base="${d##*/}"
  # Only a path that is absolute, not / or $HOME, and named for portyx may be purged.
  if [[ "$d" != /* || "$d" == "" || "$d" == "${HOME%/}" || "$base" != *portyx* ]]; then
    SKIPPED+=("$d")
    return 0
  fi
  for x in "${DATA[@]+"${DATA[@]}"}"; do [[ "$x" == "$d" ]] && return 0; done
  DATA+=("$d")
}
add_data "${PORTYX_CONFIG_DIR:-}"
add_data "${PORTYX_CACHE_DIR:-}"
add_data "${PORTYX_RICE_DIR:-}"
add_data "$HOME/Library/Application Support/portyx"
add_data "$HOME/.config/portyx"

echo "portyx uninstall"
[[ $DRY -eq 1 ]] && echo "(dry run: nothing changes)"
echo
echo "Will stop and remove:"
if [[ ${#REMOVE[@]} -eq 0 ]]; then echo "  (nothing found)"; fi
for p in "${REMOVE[@]+"${REMOVE[@]}"}"; do echo "  $p"; done
echo
if [[ $PURGE -eq 1 ]]; then
  echo "Will ALSO delete your data (--purge, needs confirmation):"
  if [[ ${#DATA[@]} -eq 0 ]]; then echo "  (nothing found)"; fi
  for p in "${DATA[@]+"${DATA[@]}"}"; do echo "  $p"; done
else
  echo "Your data is kept (pass --purge to delete it):"
  for p in "${DATA[@]+"${DATA[@]}"}"; do echo "  $p"; done
fi
for p in "${SKIPPED[@]+"${SKIPPED[@]}"}"; do
  echo "Skipped (not an absolute path named portyx, so it is never deleted): $p"
done
echo "Your backup folder is never touched. The repo folder itself stays: delete it by hand."
echo

if [[ $DRY -eq 1 ]]; then exit 0; fi

if [[ $PURGE -eq 1 && ${#DATA[@]} -gt 0 ]]; then
  read -r -p "Type yes to delete the data folders above: " ans
  [[ "$ans" == "yes" ]] || { echo "Data purge cancelled. Continuing without it."; PURGE=0; }
fi

for f in "${PLISTS[@]+"${PLISTS[@]}"}"; do
  launchctl bootout "gui/$UID_N" "$f" 2>/dev/null || true
  rm -f "$f"
done
for p in "${REMOVE[@]+"${REMOVE[@]}"}"; do
  [[ "$p" == *.plist ]] && continue
  rm -rf "$p"
done
if [[ $PURGE -eq 1 ]]; then
  for p in "${DATA[@]+"${DATA[@]}"}"; do rm -rf "$p"; done
fi

echo "portyx removed"
