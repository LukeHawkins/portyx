#!/usr/bin/env bash
#
# Remove portyx from this Mac: launchd agents, plists, built binaries, caches.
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

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
AGENTS_DIR="$HOME/Library/LaunchAgents"
UID_N="$(id -u)"

PLISTS=()
if [[ -d "$AGENTS_DIR" ]]; then
  while IFS= read -r f; do PLISTS+=("$f"); done < <(find "$AGENTS_DIR" -maxdepth 1 -name '*.portyx.*.plist' | sort)
fi

REMOVE=()
for f in "${PLISTS[@]+"${PLISTS[@]}"}"; do REMOVE+=("$f"); done
for d in "$REPO_ROOT/ops/bin" "$REPO_ROOT/ops/.gateway-src" "$HOME/Library/Logs/portyx" "$HOME/Library/Caches/portyx"; do
  [[ -e "$d" ]] && REMOVE+=("$d")
done

DATA=()
for d in "$HOME/Library/Application Support/portyx" "$HOME/.config/portyx"; do
  [[ -e "$d" ]] && DATA+=("$d")
done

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

echo "✓ portyx removed"
