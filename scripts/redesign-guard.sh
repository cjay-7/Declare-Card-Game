#!/usr/bin/env bash
# redesign-guard.sh - fail if the branch changes server or game-logic files,
# except for the approved server changes: the 6-player table cap and per-phase
# turn timers (draw / keep-or-discard / power; approved by the user on 2026-12-12).
#
# Usage: scripts/redesign-guard.sh [base-ref]
#   base-ref defaults to feat/redesign-integration.
# Compares "$base"...HEAD (merge-base diff, so only this branch's own changes).
#
# Allowed under server/: server/index.js and files in server/test/. index.js used
# to be limited to one hunk (the join-room cap); the turn timers touch the turn,
# draw, discard and power handlers, so that limit was lifted when the user
# approved turn timers on 2026-12-12. GameContext.tsx is allowed for the same
# feature (it must drop the local drawn card / King dialog after a timer auto
# action). gameLogic.ts and socket.ts stay strictly protected. Anything else
# under server/, and those game-logic files, fails. Exit 1 lists every hit.
#
# The user approved card redaction and server quirk fixes on 2026-12-12: per-recipient
# game state (no secret card faces, no deck, drawnCard only to the drawer), random card ids,
# and three turn-flow fixes (double draw, eliminations clearing a pending power, a discard
# racing the auto-discard). Those touch server/index.js, server/test/ and GameContext.tsx,
# all already allowed above; gameLogic.ts and socket.ts were not needed and stay protected.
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
allowed_context="client/src/contexts/GameContext.tsx"

changed="$(git diff --name-only "$base"...HEAD)"

hits=""
allowed=""
while IFS= read -r file; do
  [ -z "$file" ] && continue
  for p in "${protected[@]}"; do
    case "$file" in
      "$p"|"$p"*)
        case "$file" in
          "$allowed_index"|"$allowed_test_prefix"*|"$allowed_context") allowed+="$file"$'\n' ;;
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
  echo "guard: allowed changes (approved: 6-player table cap; turn timers, card redaction and server quirk fixes 2026-12-12):"
  printf '%s' "$allowed" | sed 's/^/  /'
fi

# server/index.js: report the size of the change (no hunk limit since the turn timers).
if git diff --name-only "$base"...HEAD -- "$allowed_index" | grep -q .; then
  hunks="$(git diff -U0 "$base"...HEAD -- "$allowed_index" | grep -c '^@@' || true)"
  echo "guard: server/index.js diff has $hunks hunk(s) (table cap + turn timers + card redaction + quirk fixes)"
fi

echo "guard ok: no unapproved server or game-logic changes"
