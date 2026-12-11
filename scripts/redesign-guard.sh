#!/usr/bin/env bash
# redesign-guard.sh - fail if the branch changes server or game-logic files.
#
# Usage: scripts/redesign-guard.sh [base-ref]
#   base-ref defaults to feat/redesign-integration.
# Compares "$base"...HEAD (merge-base diff, so only this branch's own changes)
# against the protected paths below. Exit 1 lists every hit; exit 0 means the
# branch is UI-only.
set -euo pipefail

base="${1:-feat/redesign-integration}"
protected=(
  "server/"
  "client/src/contexts/GameContext.tsx"
  "client/src/utils/gameLogic.ts"
  "client/src/socket.ts"
)

changed="$(git diff --name-only "$base"...HEAD)"

hits=""
while IFS= read -r file; do
  [ -z "$file" ] && continue
  for p in "${protected[@]}"; do
    case "$file" in
      "$p"|"$p"*) hits+="$file"$'\n'; break ;;
    esac
  done
done <<< "$changed"

if [ -n "$hits" ]; then
  echo "guard FAIL: protected server/game-logic files changed vs $base:" >&2
  printf '  %s' "$hits" >&2
  exit 1
fi

echo "guard ok: no server or game-logic files changed"
