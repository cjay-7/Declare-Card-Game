#!/usr/bin/env bash
# redesign-guard.sh - fail if the branch changes server or game-logic files,
# except for the one approved server change (6-player table cap).
#
# Usage: scripts/redesign-guard.sh [base-ref]
#   base-ref defaults to feat/redesign-integration.
# Compares "$base"...HEAD (merge-base diff, so only this branch's own changes).
#
# Allowed under server/: server/index.js (join-room cap only; see the hunk
# check below) and files in server/test/. Anything else under server/, and the
# game-logic files below, fails. Exit 1 lists every hit.
set -euo pipefail

base="${1:-feat/redesign-integration}"
protected=(
  "server/"
  "client/src/contexts/GameContext.tsx"
  "client/src/utils/gameLogic.ts"
  "client/src/socket.ts"
)
allowed_index="server/index.js"
allowed_test_prefix="server/test/"

changed="$(git diff --name-only "$base"...HEAD)"

hits=""
allowed=""
while IFS= read -r file; do
  [ -z "$file" ] && continue
  for p in "${protected[@]}"; do
    case "$file" in
      "$p"|"$p"*)
        case "$file" in
          "$allowed_index"|"$allowed_test_prefix"*) allowed+="$file"$'\n' ;;
          *) hits+="$file"$'\n' ;;
        esac
        break ;;
    esac
  done
done <<< "$changed"

if [ -n "$hits" ]; then
  echo "guard FAIL: protected server/game-logic files changed vs $base:" >&2
  printf '%s' "$hits" | sed 's/^/  /' >&2
  exit 1
fi

if [ -n "$allowed" ]; then
  echo "guard: allowed server changes (approved: 6-player table cap):"
  printf '%s' "$allowed" | sed 's/^/  /'
fi

# server/index.js may only change inside the join-room handler: at most one hunk.
if git diff --name-only "$base"...HEAD -- "$allowed_index" | grep -q .; then
  hunks="$(git diff -U0 "$base"...HEAD -- "$allowed_index" | grep -c '^@@' || true)"
  echo "guard: server/index.js diff has $hunks hunk(s)"
  if [ "$hunks" -gt 1 ]; then
    echo "guard FAIL: server/index.js must change in at most one hunk (the join-room cap):" >&2
    git diff -U0 "$base"...HEAD -- "$allowed_index" >&2
    exit 1
  fi
  git diff -U0 "$base"...HEAD -- "$allowed_index"
fi

echo "guard ok: no unapproved server or game-logic changes"
