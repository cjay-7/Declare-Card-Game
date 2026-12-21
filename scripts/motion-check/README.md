# motion-check

Local tools that exercise the card-motion code (`client/src/motion/diffMoves.ts`) against real
server payloads. Everything here talks to a LOCAL server only (`record.mjs` refuses any other URL).

## Start a test server

The bots and the recorder use the test-only socket hooks (`test:room`, `test:place`,
`test:drain-deck`), which exist only when the server runs with both variables set:

    cd server && NODE_ENV=test DECLARE_TEST_HOOKS=1 PORT=4000 node index.js

Set `DECLARE_URL` (a localhost URL) if the server is not on `http://localhost:4000`.

## record.mjs

    node scripts/motion-check/record.mjs

Plays a scripted 3-player game (deal, draw/discard, replace, valid and wrong elimination,
Queen and King swaps, an elimination card give, a deck reshuffle, a disconnect and reconnect
with the same clientId) and writes `fixtures/session.json`: player A's `game-state-update`,
`update-players`, `power-swap-completed`, `penalty-card` and `elimination-card-selection-required`
events in order, with a `mark` before each step holding the moves that step should produce
(worked out from the server's own state, not from diffMoves). It holds game data only, no tokens.
`client/src/motion/__tests__/diffMoves.recorded.test.ts` replays it. Re-record after a change to
the server's payloads; a fresh deal is retried automatically if the script's setup cannot be met.

## Bots (join an existing room, e.g. to watch the UI)

    node scripts/motion-check/pen-bot.mjs <roomId> [times]   # makes wrong eliminations -> penalty cards
    node scripts/motion-check/swap-bot.mjs <roomId>          # on its turn: Queen on top, draw, discard, swap

Join the room in the browser too (host starts the game with three seats filled for the swap bot).
