// server/index.js
import "dotenv/config";
import express from "express";
import cors from "cors";
import { createServer } from "http";
import { Server } from "socket.io";
import os from "os";
import { randomBytes } from "crypto";
import {
  createDeck,
  shuffleDeck,
  dealCards,
  revealInitialCards,
} from "./src/utils/cardUtils.js";
import authRouter from "./src/routes/auth.js";
import friendsRouter from "./src/routes/friends.js";
import profileRouter from "./src/routes/profile.js";
import { verifyToken, isStaleToken } from "./src/authMiddleware.js";
import { sanitizeDisplayName } from "./src/displayName.js";
import { initDb, backfillFriendCodes, deleteStaleGuests } from "./src/db.js";

// Initialize Express app and HTTP server
const app = express();
const server = createServer(app);

const CLIENT_ORIGIN = process.env.CLIENT_ORIGIN || "http://localhost:5173";

// Middleware
// Behind a reverse proxy (Render) req.ip is the proxy unless we trust its forwarded header
app.set("trust proxy", 1);
// Don't advertise the framework (Nginx also strips it; this covers direct hits on the port)
app.disable("x-powered-by");
app.use(cors({ origin: CLIENT_ORIGIN, credentials: true }));
app.use(express.json());

// Auth REST routes
app.use("/api/auth", authRouter);
app.use("/api/friends", friendsRouter);
app.use("/api/profile", profileRouter);

// Initialize Socket.IO with CORS
// Allow connections from localhost and network IPs
const io = new Server(server, {
  cors: {
    origin: true, // Allow all origins (for network access from phones)
    methods: ["GET", "POST"],
    credentials: true,
  },
});

// Socket.IO auth middleware — attach userId if valid token provided
io.use(async (socket, next) => {
  const clientId = socket.handshake.auth?.clientId;
  if (typeof clientId === "string" && clientId.length > 0 && clientId.length <= 100) {
    socket.clientId = clientId;
  }
  const token = socket.handshake.auth?.token;
  if (token) {
    const decoded = verifyToken(token);
    // A guest token from before the account was saved (or a token from before an account was taken back from a squatter) no longer identifies anyone
    const stale = decoded?.userId ? await isStaleToken(decoded).catch(() => true) : false;
    if (decoded?.userId && !stale) {
      socket.userId = decoded.userId;
      socket.displayName = decoded.displayName;
      socket.isGuest = !!decoded.isGuest;
      socket.tokenClaims = decoded;
    }
  }
  next(); // allow unauthenticated sockets for now (guest fallback)
});

// Online presence tracking: userId → Set of socketIds
const onlineUsers = new Map();
app.set("io", io);
app.set("onlineUsers", onlineUsers);

// Game rooms storage - store all active game rooms
const rooms = {};
// Track elimination locks to prevent multiple simultaneous eliminations
const eliminationLocks = {};
// Server-held elimination awaiting the eliminator's card give: roomId -> { eliminator, owner, cardIndex, card, timer }
// (kept out of `rooms` so it is never serialised into game-state broadcasts)
const pendingEliminations = {};
// Card pair a King holder was shown: player object -> { id1, id2 } (also kept out of broadcasts)
const kingPreviews = new WeakMap();
// Per-phase turn timers (server-authoritative; the client only displays them).
// draw: no card drawn yet -> auto-draw. keep: holding the drawn card -> auto-discard.
// power: a power waits to be used -> auto-skip, turn passes. Env overrides are for tests.
const phaseMs = (name, fallback) => {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};
const TURN_PHASE_MS = Object.freeze({
  draw: phaseMs("TURN_DRAW_MS", 30000),
  keep: phaseMs("TURN_KEEP_MS", 20000),
  power: phaseMs("TURN_POWER_MS", 30000),
});
// roomId -> { key, phase, durationMs, endsAt, handle }. Kept out of `rooms` so timer
// handles are never serialised into game-state broadcasts.
const turnTimers = {};
// room -> roomId (rooms do not carry their own id)
const roomIds = new WeakMap();
// room -> number of turn changes, so a new turn always gets a fresh timer
const turnCounts = new WeakMap();
// room -> Map(seat key -> id of the card the keep clock just discarded for that seat), so a
// discard click that raced the auto-discard is ignored instead of answered with an error
const autoDiscards = new WeakMap();

// Card ids are random and opaque: an id must never tell anyone which card it is. New ids are
// given at every deal and to every card the discard pile returns to the deck (those cards were
// face up, so their old ids are known to everyone).
// True when `cardId` is the card the keep clock just auto-discarded for `seat` (and it is
// not held again): a keep/discard click that crossed the auto-discard, to be ignored quietly.
const isLateAutoDiscardClick = (room, seat, cardId) =>
  !!room &&
  !!seat &&
  cardId !== undefined &&
  autoDiscards.get(room)?.get(playerKey(seat)) === cardId &&
  room.drawnCard?.id !== cardId;

const newCardId = () => randomBytes(9).toString("base64url");
const withFreshIds = (cards) => cards.map((c) => ({ ...c, id: newCardId(), isRevealed: false }));

// Grace periods so a reload / brief network drop doesn't cost a player their seat
const WAITING_GRACE_MS = 60 * 1000; // lobby: keep seat this long after disconnect
const TURN_GRACE_MS = 30 * 1000; // in game: wait this long before skipping a disconnected player's turn
const ABANDON_GRACE_MS = 10 * 60 * 1000; // in game: reset to lobby if everyone stays gone this long
const departureTimers = {}; // `${roomId}:${playerKey}` -> { turn, abandon, waiting }

const playerKey = (player) => player.clientId || player.id;

const clearDepartureTimers = (roomId, key) => {
  const t = departureTimers[`${roomId}:${key}`];
  if (!t) return;
  Object.values(t).forEach((id) => clearTimeout(id));
  delete departureTimers[`${roomId}:${key}`];
};

const setDepartureTimer = (roomId, key, name, ms, fn) => {
  const k = `${roomId}:${key}`;
  departureTimers[k] = departureTimers[k] || {};
  clearTimeout(departureTimers[k][name]);
  departureTimers[k][name] = setTimeout(fn, ms);
};

// Point an existing seat at a new socket id (the same person after reload/reconnect)
const rebindPlayerId = (room, player, newId) => {
  const oldId = player.id;
  if (oldId === newId) return;
  player.id = newId;
  if (room.drawnCardPlayer === oldId) room.drawnCardPlayer = newId;
  if (room.declarer === oldId) room.declarer = newId;
  if (room.lastAction?.playerId === oldId) room.lastAction.playerId = newId;
  if (room.lastAction?.targetPlayerId === oldId) room.lastAction.targetPlayerId = newId;
};

const clearTurnTimer = (roomId) => {
  clearTimeout(turnTimers[roomId]?.handle);
  delete turnTimers[roomId];
};

// Which timed phase the current player is in, or null when no timer should run.
const turnPhase = (room) => {
  if (!room || room.gameStatus !== "playing") return null;
  const cur = getCurrentPlayer(room);
  if (!cur) return null;
  if (cur.activePower) return "power";
  if (room.drawnCard && room.drawnCardPlayer === cur.id) return "keep";
  return "draw";
};

// Identifies one phase of one turn. Uses the seat's stable key (not the socket id) so a
// reconnect does not restart the clock; usingPower and King previews are not part of it,
// so choosing "Use power" or previewing a King swap does not restart it either.
const turnPhaseKey = (room, phase) => {
  const cur = getCurrentPlayer(room);
  return [
    turnCounts.get(room) || 0,
    room.currentPlayerIndex,
    playerKey(cur),
    phase,
    room.drawnCard?.id ?? "",
    cur.activePower ?? "",
  ].join("|");
};

// Idempotent: (re)schedules only when the phase key changes; called on every broadcast.
const syncTurnTimer = (roomId) => {
  const room = rooms[roomId];
  const phase = turnPhase(room);
  if (!phase) {
    clearTurnTimer(roomId);
    return;
  }
  const key = turnPhaseKey(room, phase);
  if (turnTimers[roomId]?.key === key) return;
  clearTurnTimer(roomId);
  const durationMs = TURN_PHASE_MS[phase];
  turnTimers[roomId] = {
    key,
    phase,
    durationMs,
    endsAt: Date.now() + durationMs,
    handle: setTimeout(() => onTurnTimerExpired(roomId, key), durationMs),
  };
};

const onTurnTimerExpired = (roomId, key) => {
  if (turnTimers[roomId]?.key !== key) return;
  delete turnTimers[roomId];
  const room = rooms[roomId];
  const phase = turnPhase(room);
  // Defensive: the state moved on without a broadcast; just resync
  if (!phase || turnPhaseKey(room, phase) !== key) {
    if (room) syncTurnTimer(roomId);
    return;
  }
  const player = getCurrentPlayer(room);
  console.log(`⏰ ${phase} timer expired for ${player.name} in room ${roomId}`);
  if (phase === "draw") {
    if (!drawCardFor(room, player, { auto: true })) {
      // Nothing left to draw anywhere: pass the turn rather than stall
      room.lastAction = { type: "turn-passed", playerId: player.id, auto: true, timestamp: Date.now() };
      moveToNextPlayer(room);
    }
  } else if (phase === "keep") {
    discardDrawnCardFor(roomId, room, player, { auto: true });
  } else {
    expirePowerFor(room, player);
  }
  emitGameState(roomId);
};

// Draw for `player` (deck reshuffle included). Sends the card to that player's socket only.
// Returns false when there is nothing to draw. Shared by draw-card and the draw timer.
const drawCardFor = (room, player, { auto = false } = {}) => {
  if (room.deck.length === 0) {
    // If deck is empty, shuffle discard pile except the top card
    if (room.discardPile.length > 1) {
      const topCard = room.discardPile.pop();
      room.deck = withFreshIds(shuffleDeck(room.discardPile));
      room.discardPile = [topCard];
    } else {
      return false;
    }
  }

  const drawnCard = room.deck.pop();
  autoDiscards.get(room)?.delete(playerKey(player));

  // Store the drawn card in the room (for potential discard)
  room.drawnCard = drawnCard;
  room.drawnCardPlayer = player.id;

  // Note: Do NOT reset eliminationUsedThisRound on draw.
  // It should only reset when a NEW card is actively discarded (replace-with-drawn, discard-drawn-card, etc.)
  // Resetting on draw would allow multiple successful eliminations for the same discard card rank,
  // since the eliminated card gets pushed onto the discard pile with the same rank.

  // Mark that first card has been drawn (affects card visibility for all players)
  if (!room.firstCardDrawn) {
    room.firstCardDrawn = true;
    console.log(`🎯 First card drawn - all initial cards will now be hidden`);
  }

  console.log(`✅ Stored drawn card for potential discard: ${drawnCard.rank}${drawnCard.suit} (ID: ${drawnCard.id}) for player ${player.id}${auto ? " (auto)" : ""}`);

  // Send the drawn card to the player only (a seat's id is its socket id)
  io.to(player.id).emit("card-drawn", drawnCard);

  room.lastAction = {
    type: "draw",
    playerId: player.id,
    timestamp: Date.now(),
    ...(auto ? { auto: true } : {}),
  };
  return true;
};

// Discard `player`'s drawn card (already validated). Power cards start the power phase,
// a Jack skips the next player, anything else passes the turn. Shared by
// discard-drawn-card and the keep timer.
const discardDrawnCardFor = (roomId, room, player, { auto = false } = {}) => {
  const discardedCard = room.drawnCard;
  console.log(`✅ Discarding drawn card: ${discardedCard.rank}${discardedCard.suit} (ID: ${discardedCard.id})${auto ? " (auto)" : ""}`);

  // Clear the drawn card state
  room.drawnCard = null;
  room.drawnCardPlayer = null;

  // Add card to discard pile
  room.discardPile.push(discardedCard);
  if (auto) {
    if (!autoDiscards.has(room)) autoDiscards.set(room, new Map());
    autoDiscards.get(room).set(playerKey(player), discardedCard.id);
  }

  // Record this action
  room.lastAction = {
    type: "discard-drawn",
    playerId: player.id,
    cardId: discardedCard.id,
    timestamp: Date.now(),
    ...(auto ? { auto: true } : {}),
  };

  // Reset elimination tracking and lock for new round
  room.players.forEach((p) => {
    p.hasEliminatedThisRound = false;
  });
  room.eliminationUsedThisRound = false; // Reset room-level elimination flag
  eliminationLocks[roomId] = false;
  console.log(`🔓 Elimination lock reset for room ${roomId} - new eliminations allowed`);

  // Apply special card powers if needed
  if (discardedCard.rank === "J") {
    // Jack: Skip the next player's turn
    const nextPlayerIndex = (room.currentPlayerIndex + 1) % room.players.length;
    room.players[nextPlayerIndex].skippedTurn = true;

    // Move to next player (Jack doesn't require player choice)
    moveToNextPlayer(room);
  } else if (["7", "8", "9", "10", "Q", "K"].includes(discardedCard.rank)) {
    // Power cards: make the power available for choice. The turn waits; the power
    // phase timer (TURN_PHASE_MS.power) passes it on if the player never answers.
    player.activePower = discardedCard.rank;
    kingPreviews.delete(player);
    player.usingPower = false; // Player needs to choose to use or skip
    console.log(`⚡ ${discardedCard.rank} power available for ${player.name} - awaiting choice`);
  } else {
    // Regular card (A-6): Move to next player normally
    moveToNextPlayer(room);
  }
};

// Power phase ran out: clear the power (and any King preview) and pass the turn.
const expirePowerFor = (room, player) => {
  console.warn(`⏰ Power ${player.activePower} timed out for ${player.name} - auto-skipping`);
  kingPreviews.delete(player);
  player.activePower = null;
  player.usingPower = false;
  room.lastAction = { type: "skip-power", playerId: player.id, auto: true, timestamp: Date.now() };
  moveToNextPlayer(room);
};

const broadcastRoom = (roomId) => {
  const room = rooms[roomId];
  if (!room) return;
  emitPlayers(roomId, room);
  emitGameState(roomId, room);
};

// Called by routes/profile.js after a display-name change: refresh the name on the user's
// live sockets and on any seat they hold, then re-broadcast the affected rooms.
app.set("renamePlayer", (userId, displayName) => {
  const roomsToUpdate = new Set();
  for (const socketId of onlineUsers.get(userId) || []) {
    const s = io.sockets.sockets.get(socketId);
    if (!s) continue;
    s.displayName = displayName;
    const room = s.roomId && rooms[s.roomId];
    const player = room?.players.find(
      (p) => p.id === s.id || (s.clientId && p.clientId === s.clientId)
    );
    if (player) {
      player.name = displayName;
      roomsToUpdate.add(s.roomId);
    }
  }
  roomsToUpdate.forEach(broadcastRoom);
});

// Server-side state that belongs to one game only: a pending elimination give, the
// elimination lock and King previews. Cleared whenever a game ends, starts or is abandoned,
// so nothing from one game can be acted on in the next.
const clearTransientGameState = (room) => {
  for (const [rid, r] of Object.entries(rooms)) {
    if (r === room) {
      clearTimeout(pendingEliminations[rid]?.timer);
      delete pendingEliminations[rid];
      eliminationLocks[rid] = false;
      clearTurnTimer(rid);
    }
  }
  room.players.forEach((pl) => kingPreviews.delete(pl));
  autoDiscards.delete(room);
};

const resetRoomToLobby = (room) => {
  clearTransientGameState(room);
  room.eliminationUsedThisRound = false;
  room.firstCardDrawn = false;
  room.gameStatus = "waiting";
  room.deck = [];
  room.discardPile = [];
  room.currentPlayerIndex = 0;
  room.drawnCard = null;
  room.drawnCardPlayer = null;
  room.lastAction = null;
  room.players.forEach((player) => {
    player.hand = [];
    player.score = 0; // Legacy field
    player.roundScore = 0; // Reset round score
    // Keep cumulativeScore - don't reset it
    player.knownCards = [];
    player.skippedTurn = false;
    player.hasEliminatedThisRound = false;
    player.activePower = null;
    player.usingPower = false;
  });
};

// Run when a player's socket drops. Marks them away right away; the heavier
// consequences (losing the seat, skipping their turn) wait for a grace period.
const handlePlayerDisconnected = (roomId, player) => {
  const room = rooms[roomId];
  if (!room) return;
  player.connected = false;
  const key = playerKey(player);
  console.log(`Player ${player.name} disconnected from room: ${roomId}`);

  if (room.gameStatus === "waiting") {
    setDepartureTimer(roomId, key, "waiting", WAITING_GRACE_MS, () => {
      const r = rooms[roomId];
      if (!r) return;
      const idx = r.players.findIndex((p) => playerKey(p) === key);
      if (idx === -1 || r.players[idx].connected) return;
      const wasHost = r.players[idx].isHost;
      r.players.splice(idx, 1);
      delete departureTimers[`${roomId}:${key}`];
      if (r.players.length === 0) {
        clearTurnTimer(roomId);
        delete rooms[roomId];
        console.log(`Room ${roomId} deleted - no players left`);
        return;
      }
      if (wasHost) r.players[0].isHost = true;
      broadcastRoom(roomId);
    });
  } else if (room.gameStatus === "playing") {
    if (getCurrentPlayer(room) === player) {
      const turnAtDisconnect = turnCounts.get(room) || 0;
      setDepartureTimer(roomId, key, "turn", TURN_GRACE_MS, () => {
        const r = rooms[roomId];
        if (!r || r.gameStatus !== "playing") return;
        const cur = getCurrentPlayer(r);
        // Only the turn they left in, and never while they hold a drawn card: the keep
        // timer discards it properly (skipping here would drop the card from the game).
        if (
          cur &&
          playerKey(cur) === key &&
          !cur.connected &&
          (turnCounts.get(r) || 0) === turnAtDisconnect &&
          turnPhase(r) !== "keep"
        ) {
          moveToNextPlayer(r);
          broadcastRoom(roomId);
        }
      });
    }
    if (room.players.every((p) => !p.connected)) {
      setDepartureTimer(roomId, key, "abandon", ABANDON_GRACE_MS, () => {
        const r = rooms[roomId];
        if (r && r.gameStatus === "playing" && r.players.every((p) => !p.connected)) {
          console.log(`All players gone from room ${roomId}, resetting to lobby`);
          resetRoomToLobby(r);
          broadcastRoom(roomId);
        }
      });
    }
  }
  broadcastRoom(roomId);
};

// Helper function to ensure game state includes all required fields when emitting
const prepareGameStateForEmit = (room) => {
  if (!room) return room;
  
  // Ensure eliminationUsedThisRound is always a boolean (default to false if undefined/null)
  // Socket.io might not serialize undefined properties, so we MUST ensure it's always a boolean
  const eliminationUsed = room.eliminationUsedThisRound === true;
  
  // Explicitly include eliminationUsedThisRound - don't rely on spread operator
  // because if the property doesn't exist on room, it won't be in the spread result
  const state = {
    ...room,
    eliminationUsedThisRound: eliminationUsed, // ALWAYS include as boolean, never undefined
  };

  // Every broadcast passes through here, so this is where the turn timer follows the state.
  // remainingMs (not an end time) so the client's clock skew does not matter.
  const roomId = roomIds.get(room);
  if (roomId !== undefined && rooms[roomId] === room) syncTurnTimer(roomId);
  const t = roomId !== undefined ? turnTimers[roomId] : undefined;
  state.turnTimer = t
    ? {
        phase: t.phase,
        playerId: getCurrentPlayer(room)?.id ?? null,
        durationMs: t.durationMs,
        remainingMs: Math.max(0, t.endsAt - Date.now()),
      }
    : null;
  
  // Double-check: ensure the field is actually in the object
  if (!('eliminationUsedThisRound' in state)) {
    console.error(`❌ CRITICAL: eliminationUsedThisRound missing from prepared state!`);
    state.eliminationUsedThisRound = false; // Force add it
  }
  
  return state;
};

// ---- What each recipient may see ----
// Face down for the recipient: no rank, suit or value; only a position and the opaque id.
const hiddenCard = (card) => (card ? { id: card.id, position: card.position, isRevealed: false } : card);

// A hand as `viewerId` may see it. Everything is face up once the round has ended (scoring and
// the end screen need it). Before that, a seat sees only its own two starting cards (3 and 4)
// and only until the first card of the round is drawn, the same rule the client renders.
// Peeks, King previews and the drawn card never enter the shared state: they travel in one-off
// events to the one socket allowed to see them.
const handFor = (room, player, viewerId) =>
  (player.hand || []).map((card, index) => {
    if (!card) return card;
    if (room.gameStatus === "ended") return { ...card };
    if (player.id === viewerId && !room.firstCardDrawn && (index === 2 || index === 3)) return { ...card };
    return hiddenCard(card);
  });

const playersFor = (room, viewerId) =>
  room.players.map((p) => ({
    ...p,
    hand: handFor(room, p, viewerId),
    knownCards: p.id === viewerId ? [...(p.knownCards || [])] : [],
  }));

// The shared state for one recipient. deck stays an (empty) array so older clients that read
// deck.length keep working; deckCount carries the size.
const stateFor = (room, base, viewerId) => ({
  ...base,
  deck: [],
  deckCount: room.deck.length,
  drawnCard: room.drawnCard && room.drawnCardPlayer === viewerId ? room.drawnCard : null,
  players: playersFor(room, viewerId),
});

// Every socket currently in the Socket.IO room (seated players, plus any other socket in the
// room, which is not seated and so sees every hand face down).
const roomSocketIds = (roomId) => [...(io.sockets.adapter.rooms.get(roomId) || [])];

// One game-state-update per socket, each redacted for that socket. The base state (and with it
// the turn timer sync) is built once per state change, not once per recipient.
const emitGameState = (roomId, room = rooms[roomId]) => {
  if (!room) return;
  const base = prepareGameStateForEmit(room);
  for (const sid of roomSocketIds(roomId)) io.to(sid).emit("game-state-update", stateFor(room, base, sid));
};

const emitPlayers = (roomId, room = rooms[roomId]) => {
  if (!room) return;
  for (const sid of roomSocketIds(roomId)) io.to(sid).emit("update-players", playersFor(room, sid));
};

// ---- Test-only hooks ----
// Registered only when NODE_ENV=test AND DECLARE_TEST_HOOKS=1 (the server test suite sets both),
// never in production. They let a test read the unredacted room and arrange cards so that
// redaction and power tests are deterministic.
const TEST_HOOKS = process.env.NODE_ENV === "test" && process.env.DECLARE_TEST_HOOKS === "1";

const registerTestHooks = (socket) => {
  const reply = (ack, value) => typeof ack === "function" && ack(value);
  socket.on("test:room", ({ roomId }, ack) => {
    const r = Object.hasOwn(rooms, roomId) ? rooms[roomId] : null;
    reply(ack, r && JSON.parse(JSON.stringify({
      deck: r.deck,
      discardPile: r.discardPile,
      drawnCard: r.drawnCard,
      drawnCardPlayer: r.drawnCardPlayer,
      players: r.players,
    })));
  });
  // Moves the first card of `rank` (and `suit`, if given) found in the deck, or else in a hand,
  // into `to` ({ deckTop: true } or { player, index }), swapping it with the card already there.
  socket.on("test:place", ({ roomId, rank, suit, to }, ack) => {
    const r = Object.hasOwn(rooms, roomId) ? rooms[roomId] : null;
    if (!r || !to) return reply(ack, { ok: false, error: "no room" });
    const slots = [
      ...r.deck.map((_, i) => [r.deck, i]),
      ...r.players.flatMap((p) => p.hand.map((_, i) => [p.hand, i])),
    ];
    const dest = to.deckTop ? [r.deck, r.deck.length - 1] : [r.players[to.player]?.hand, to.index];
    if (!dest[0] || !dest[0][dest[1]]) return reply(ack, { ok: false, error: "no destination" });
    const src = slots.find(
      ([arr, i]) => arr[i] && arr[i].rank === rank && (!suit || arr[i].suit === suit) && !(arr === dest[0] && i === dest[1])
    );
    if (!src) {
      const here = dest[0][dest[1]];
      return reply(ack, here.rank === rank && (!suit || here.suit === suit) ? { ok: true } : { ok: false, error: "not found" });
    }
    const a = src[0][src[1]];
    const b = dest[0][dest[1]];
    src[0][src[1]] = { ...b, position: a.position };
    dest[0][dest[1]] = { ...a, position: b.position };
    reply(ack, { ok: true });
  });
  // Moves all but the top `keep` deck cards under the discard pile.
  socket.on("test:drain-deck", ({ roomId, keep = 0 }, ack) => {
    const r = Object.hasOwn(rooms, roomId) ? rooms[roomId] : null;
    if (!r) return reply(ack, { ok: false });
    const moved = r.deck.splice(0, Math.max(0, r.deck.length - keep));
    r.discardPile.unshift(...moved);
    reply(ack, { ok: true });
  });
};

// Helper function to get current player
// Fix #1: Add bounds checking to prevent invalid index access
const getCurrentPlayer = (room) => {
  if (!room || !room.players || room.players.length === 0) return null;
  const index = room.currentPlayerIndex || 0;
  if (index < 0 || index >= room.players.length) {
    console.error(`❌ Invalid currentPlayerIndex: ${index} (players.length: ${room.players.length}), resetting to 0`);
    room.currentPlayerIndex = 0;
    return room.players[0] || null;
  }
  return room.players[index];
};

// Helper function to move to next player
// Turn system: Simple rotation - Player 1 → Player 2 → ... → Player N → Player 1
// Only Jack card (when discarded directly after picking) can skip a turn
// Eliminations do NOT affect turn progression
// Fix #3: Clear power state when turn changes
// Fix #4: Add debug logging
const moveToNextPlayer = (room) => {
  if (!room) return;

  // Fix #4: Debug logging - track turn change
  const oldIndex = room.currentPlayerIndex;
  const oldPlayer = room.players[oldIndex]?.name || "Unknown";

  // Fix #3: Clear active powers for the current player before moving
  const currentPlayer = getCurrentPlayer(room);
  if (currentPlayer && (currentPlayer.activePower || currentPlayer.usingPower)) {
    console.log(`🧹 Clearing power state for ${currentPlayer.name}: activePower=${currentPlayer.activePower}, usingPower=${currentPlayer.usingPower}`);
    const powerRank = currentPlayer.activePower;
    currentPlayer.activePower = null;
    currentPlayer.usingPower = false;
    console.log(`🧹 Cleared ${powerRank} power for ${currentPlayer.name}`);
  }

  // Simple rotation: move to next player
  let nextPlayerIndex = (room.currentPlayerIndex + 1) % room.players.length;
  let attempts = 0;
  const maxAttempts = room.players.length * 2; // Prevent infinite loop
  
  while (attempts < maxAttempts) {
    const nextPlayer = room.players[nextPlayerIndex];
    
    // Only skip players with skippedTurn flag (set by Jack card)
    if (nextPlayer?.skippedTurn) {
      console.log(`⏭️ Skipping ${nextPlayer.name}'s turn (Jack card effect)`);
      nextPlayer.skippedTurn = false;
      nextPlayerIndex = (nextPlayerIndex + 1) % room.players.length;
      attempts++;
      continue;
    }
    
    // Found a valid player - eliminations do NOT affect turn progression
    break;
  }
  
  room.currentPlayerIndex = nextPlayerIndex;
  turnCounts.set(room, (turnCounts.get(room) || 0) + 1);
  const newPlayer = room.players[nextPlayerIndex]?.name || "Unknown";
  
  // Fix #4: Debug logging - log turn change
  console.log(`🔄 Turn: ${oldPlayer} (index ${oldIndex}) → ${newPlayer} (index ${nextPlayerIndex})`);
};

// Handle socket connections
io.on("connection", (socket) => {
  // A malformed payload (null, a string, a getter that throws) must never take the process down:
  // coerce non-object payloads to {} and contain any exception a handler throws.
  const registerOn = socket.on.bind(socket);
  socket.on = (event, handler) =>
    registerOn(event, (...args) => {
      try {
        if (!["disconnect", "disconnecting", "error"].includes(event)) {
          if (args[0] === null || typeof args[0] !== "object") args[0] = {};
        }
        return handler(...args);
      } catch (err) {
        console.error(`❌ ${event} handler threw:`, err);
        socket.emit("error", { message: "Invalid request" });
      }
    });

  console.log("A user connected:", socket.id);

  // Track online presence
  if (socket.userId) {
    if (!onlineUsers.has(socket.userId)) onlineUsers.set(socket.userId, new Set());
    onlineUsers.get(socket.userId).add(socket.id);
    // The handshake check and this registration are not atomic. If the account was taken back
    // in between, the revocation sweep missed this socket, so check once more now that it is
    // registered (anything revoked after this point is caught by the sweep itself).
    if (socket.tokenClaims) {
      isStaleToken(socket.tokenClaims)
        .then((stale) => stale && socket.disconnect(true))
        .catch(() => {});
    }
  }

  // Which running game (if any) does this browser hold a seat in? Lets the lobby offer
  // "Rejoin". Matched on the browser's secret clientId, so a player only ever sees their own seat.
  socket.on("get-active-game", () => {
    if (socket.clientId) {
      for (const [rid, room] of Object.entries(rooms)) {
        if (room.gameStatus !== "playing") continue;
        const seat = room.players.find((p) => p.clientId === socket.clientId);
        if (seat) {
          socket.emit("active-game", { roomId: rid, playerName: seat.name, playerCount: room.players.length });
          return;
        }
      }
    }
    socket.emit("active-game", null);
  });

  // Handle game invite
  socket.on("send-game-invite", ({ roomId, toUserId }) => {
    if (!socket.userId || socket.isGuest || !roomId || !toUserId) return;
    const targetSockets = onlineUsers.get(toUserId);
    if (targetSockets) {
      for (const socketId of targetSockets) {
        io.to(socketId).emit("game-invite", {
          fromDisplayName: socket.displayName || "Someone",
          fromUserId: socket.userId,
          roomId,
        });
      }
    }
  });

  // Handle joining a room
  socket.on("join-room", ({ roomId, playerName: rawPlayerName }) => {
    // Untrusted: strip control/bidi characters and cap the length before it is stored or logged
    const playerName = sanitizeDisplayName(rawPlayerName, "");
    console.log(`📥 Received join-room: roomId=${roomId}, playerName=${playerName}, socketId=${socket.id}`);
    
    if (!roomId || !playerName) {
      console.error("❌ Invalid join-room request: missing roomId or playerName");
      socket.emit("error", { message: "Missing roomId or playerName" });
      return;
    }

    // Create room if it doesn't exist
    if (!rooms[roomId]) {
      rooms[roomId] = {
        players: [],
        deck: [],
        discardPile: [],
        gameStatus: "waiting",
        currentPlayerIndex: 0,
        matchingDiscardWindow: false,
        matchingDiscardCard: null,
        roundNumber: 1,
        declarer: null,
        lastAction: null,
        firstCardDrawn: false, // Track if ANY player has drawn their first card
        eliminationUsedThisRound: false, // Track if ANY player has eliminated this round
      };
      roomIds.set(rooms[roomId], roomId);
      eliminationLocks[roomId] = false; // Initialize elimination lock
      console.log(`🆕 Created new room: ${roomId}`);
    }

    // Reconnection check: same stable clientId (reload / dropped connection) or same socket id
    const room = rooms[roomId];
    let existing = room.players.find(
      (p) => p.id === socket.id || (socket.clientId && p.clientId === socket.clientId)
    );
    if (existing) {
      console.log(`🔄 ${playerName} reconnected to room: ${roomId} (socketId: ${socket.id})`);
      rebindPlayerId(room, existing, socket.id);
      existing.connected = true;
      existing.name = playerName; // Update name in case it changed
      clearDepartureTimers(roomId, playerKey(existing));
      // A reload loses the client's copy of a card drawn before (or by the timer during)
      // the drop: send it again so the player can keep or discard it.
      if (room.gameStatus === "playing" && room.drawnCard && room.drawnCardPlayer === socket.id) {
        socket.emit("card-drawn", room.drawnCard);
      }
    } else if (room.gameStatus !== "waiting") {
      // Game already running and this isn't a known player
      socket.emit("error", { message: "Game already in progress" });
      return;
    } else if (room.players.length >= 6) {
      socket.emit("error", { message: "This table is full (6 players max)" });
      return;
    } else {
      // New player joining
      const isHost = room.players.length === 0;

      const player = {
        id: socket.id,
        name: playerName,
        isHost,
        hand: [],
        score: 0, // Legacy field, kept for compatibility
        cumulativeScore: 0, // Cumulative score across all rounds
        roundScore: 0, // Score for current round only
        knownCards: [],
        skippedTurn: false,
        hasEliminatedThisRound: false,
        connected: true,
      };
      // Stable identity; non-enumerable so it is never sent to other clients
      Object.defineProperty(player, "clientId", {
        value: socket.clientId || null,
        writable: true,
        enumerable: false,
      });

      room.players.push(player);
      console.log(
        `✅ [${room.players.length}] ${playerName} joined room: ${roomId} (socketId: ${socket.id}, isHost: ${isHost})`
      );
    }

    // Join the socket room
    socket.join(roomId);

    // Store reference to roomId on socket for disconnect handling
    socket.roomId = roomId;

    // Send the player list and the game state to everyone in the room, each redacted for its recipient
    const playersList = rooms[roomId].players;
    console.log(`📤 Emitting update-players to room ${roomId} with ${playersList.length} players:`, playersList.map(p => ({ id: p.id, name: p.name })));
    emitPlayers(roomId);
    console.log(`📤 Emitting game-state-update to room ${roomId} with ${playersList.length} players`);
    emitGameState(roomId);
  });

  // Handle starting the game
  socket.on("start-game", ({ roomId }) => {
    const room = rooms[roomId];
    if (!room) return;

    const player = room.players.find((p) => p.id === socket.id);
    if (!player?.isHost) return; // Only host can start the game
    if (room.gameStatus === "playing") {
      socket.emit("error", { message: "Game already in progress" });
      return;
    }

    if (room.players.length < 2) {
      socket.emit("error", { message: "Need at least 2 players to start" });
      return;
    }

    clearTransientGameState(room);

    // Create and shuffle the deck; ids are random so they say nothing about the card
    const deck = withFreshIds(shuffleDeck(createDeck()));

    // Deal cards to players
    const { playerHands, remainingDeck } = dealCards(deck, room.players.length);

    // Assign hands to players and reveal initial cards
    playerHands.forEach((hand, index) => {
      room.players[index].hand = revealInitialCards(hand);
    });

    // Update room state
    room.deck = remainingDeck;
    room.discardPile = [];
    room.gameStatus = "playing";
    room.currentPlayerIndex = 0;
    room.firstCardDrawn = false; // Reset on game start
    // A card still held when the last round was declared belongs to no one now (left in place,
    // it put the first player of the new round straight into a keep phase with a stale card)
    room.drawnCard = null;
    room.drawnCardPlayer = null;
    room.eliminationUsedThisRound = false; // Reset elimination flag on game start

    console.log(
      `Game started in room: ${roomId} with ${room.players.length} players`
    );

    // Notify clients that game has started
    io.to(roomId).emit("start-game");

    // Send updated game state to all players
    emitGameState(roomId);
  });

  // Handle returning to lobby: the host any time, any seated player once the game has ended
  socket.on("return-to-lobby", (payload) => {
    if (!payload || typeof payload.roomId !== "string" || !Object.hasOwn(rooms, payload.roomId)) return;
    const { roomId } = payload;
    const room = rooms[roomId];
    const seat = room.players.find((p) => p.id === socket.id);
    if (!seat || (!seat.isHost && room.gameStatus !== "ended")) {
      socket.emit("error", { message: "Only the host can end a game in progress" });
      return;
    }

    resetRoomToLobby(room);
    room.players.forEach((player) => {
      player.isReady = false;
    });

    console.log(`Game reset to lobby in room: ${roomId}`);
    emitPlayers(roomId);
    emitGameState(roomId);
  });

  // Resolve the acting player from the SOCKET, never from client-supplied ids.
  // Every in-game event goes through this: the sender must hold a seat in the room, and
  // playerId / eliminatingPlayerId are overwritten with the socket's own seat id.
  const onSeated = (event, handler, { requirePlaying = false } = {}) => {
    socket.on(event, (payload) => {
      try {
        if (!payload || typeof payload !== "object" || typeof payload.roomId !== "string") return;
        if (!Object.hasOwn(rooms, payload.roomId)) return;
        const room = rooms[payload.roomId];
        const seat = room.players.find((p) => p.id === socket.id);
        if (!seat) {
          socket.emit("error", { message: "You are not seated in this room" });
          return;
        }
        if (requirePlaying && room.gameStatus !== "playing") return;
        const safe = { ...payload, playerId: socket.id };
        if ("eliminatingPlayerId" in payload) safe.eliminatingPlayerId = socket.id;
        handler(safe, { room, seat });
      } catch (err) {
        console.error(`❌ ${event} handler failed:`, err);
        socket.emit("error", { message: "Invalid request" });
      }
    });
  };

  if (TEST_HOOKS) registerTestHooks(socket);

  // Handle drawing a card
  onSeated("draw-card", ({ roomId, playerId }) => {
    const room = rooms[roomId];
    if (!room || room.gameStatus !== "playing") return;

    // Check if it's this player's turn
    const currentPlayer = getCurrentPlayer(room);
    if (!currentPlayer || currentPlayer.id !== playerId) {
      socket.emit("error", { message: "Not your turn" });
      return;
    }

    // One drawn card at a time: drawing again would drop the held card from the game
    if (room.drawnCard) {
      socket.emit("error", { message: "You already drew a card: keep it or discard it first" });
      return;
    }

    // Eliminations do NOT prevent drawing - they are independent of turns
    if (!drawCardFor(room, currentPlayer)) {
      socket.emit("error", { message: "No cards left to draw" });
      return;
    }

    // Update game state for all players
    emitGameState(roomId);
  });

  // Handle replacing a hand card with drawn card
  onSeated("replace-with-drawn", ({ roomId, playerId, drawnCardId, handCardId }, { seat }) => {
    console.log(`📥 RECEIVED replace-with-drawn event - roomId: ${roomId}, playerId: ${playerId}, drawnCardId: ${drawnCardId}, handCardId: ${handCardId}`);

    // The keep clock already discarded this drawn card for this player (their swap click
    // crossed the auto-discard): nothing left to swap, so no error and no state change.
    if (isLateAutoDiscardClick(rooms[roomId], seat, drawnCardId)) {
      console.log(`ℹ️ Ignoring late replace with ${drawnCardId}: already auto-discarded`);
      return;
    }

    const room = rooms[roomId];
    if (!room) {
      console.log(`❌ Room ${roomId} not found`);
      return;
    }
    if (room.gameStatus !== "playing") {
      console.log(`❌ Game status is ${room.gameStatus}, not playing`);
      return;
    }

    // Check if it's this player's turn
    const currentPlayer = getCurrentPlayer(room);
    if (!currentPlayer) {
      console.log(`❌ No current player found`);
      socket.emit("error", { message: "Not your turn" });
      return;
    }
    if (currentPlayer.id !== playerId) {
      console.log(`❌ Not player's turn. Current: ${currentPlayer.id}, Requesting: ${playerId}`);
      socket.emit("error", { message: "Not your turn" });
      return;
    }

    // Verify the player has a drawn card and it matches the drawnCardId
    console.log(`🔍 Checking drawn card - room.drawnCard: ${room.drawnCard?.id}, room.drawnCardPlayer: ${room.drawnCardPlayer}`);
    if (!room.drawnCard) {
      console.log(`❌ No drawn card stored in room`);
      socket.emit("error", { message: "No matching drawn card found" });
      return;
    }
    if (room.drawnCardPlayer !== playerId) {
      console.log(`❌ Drawn card player mismatch. Expected: ${room.drawnCardPlayer}, Got: ${playerId}`);
      socket.emit("error", { message: "No matching drawn card found" });
      return;
    }
    if (room.drawnCard.id !== drawnCardId) {
      console.log(`❌ Card ID mismatch. Expected: ${room.drawnCard.id}, Got: ${drawnCardId}`);
      socket.emit("error", { message: "No matching drawn card found" });
      return;
    }

    // Find the player
    const playerIndex = room.players.findIndex((p) => p.id === playerId);
    if (playerIndex === -1) {
      console.log(`❌ Player not found`);
      socket.emit("error", { message: "Player not found" });
      return;
    }

    // Find the hand card to replace
    const handCardIndex = room.players[playerIndex].hand.findIndex(
      (c) => c && c.id === handCardId
    );
    if (handCardIndex === -1) {
      console.log(`❌ Hand card not found`);
      socket.emit("error", { message: "Card not found in your hand" });
      return;
    }

    // Get the cards
    const drawnCard = room.drawnCard;
    const handCard = room.players[playerIndex].hand[handCardIndex];

    console.log(`✅ Replacing hand card ${handCard.rank}${handCard.suit} (ID: ${handCard.id}) with drawn card ${drawnCard.rank}${drawnCard.suit} (ID: ${drawnCard.id})`);

    // Replace the hand card with the drawn card
    room.players[playerIndex].hand[handCardIndex] = { ...drawnCard, isRevealed: false };

    // Add the old hand card to discard pile
    room.discardPile.push(handCard);

    // Clear the drawn card state
    room.drawnCard = null;
    room.drawnCardPlayer = null;

    // Record this action
    room.lastAction = {
      type: "replace-with-drawn",
      playerId: playerId,
      drawnCardId: drawnCardId,
      handCardId: handCardId,
      timestamp: Date.now(),
    };

    // Opening elimination window: A card was discarded, so eliminations are now possible
    // Window will close when the next player draws a card
    room.eliminationUsedThisRound = false; // Reset to allow eliminations for this new discard
    eliminationLocks[roomId] = false; // Reset lock for new elimination opportunity
    room.players.forEach((player) => {
      player.hasEliminatedThisRound = false;
    });

    // IMPORTANT: Cards that were in hand lose their powers when discarded
    // Only cards directly discarded from deck (via discard-drawn-card) have powers
    // So we do NOT activate powers for handCard here - just move to next player
    console.log(`ℹ️ Hand card ${handCard.rank}${handCard.suit} discarded - NO POWERS (cards lose powers once in hand)`);
    console.log(`   Hand card rank: ${handCard.rank}, is power card: ${["7", "8", "9", "10", "J", "Q", "K"].includes(handCard.rank)}`);
    console.log(`   NOT activating power - hand cards lose powers when discarded`);
    
    // Ensure no power is set for this player
    if (room.players[playerIndex].activePower) {
      console.log(`   ⚠️ WARNING: Player had activePower=${room.players[playerIndex].activePower}, clearing it`);
      room.players[playerIndex].activePower = null;
      room.players[playerIndex].usingPower = false;
    }
    
    // Move to next player normally (no powers for hand cards)
    moveToNextPlayer(room);

    console.log(`✅ Replace complete. Discard pile now has ${room.discardPile.length} cards. Top card: ${room.discardPile[room.discardPile.length - 1]?.rank}${room.discardPile[room.discardPile.length - 1]?.suit}`);

    // Update game state for all players
    emitGameState(roomId);
    console.log(`📤 Emitted game-state-update to room ${roomId}`);
  });

  // Handle discarding a drawn card (not yet in hand)
  onSeated("discard-drawn-card", ({ roomId, playerId, cardId }, { seat }) => {
    console.log(`📥 RECEIVED discard-drawn-card event - roomId: ${roomId}, playerId: ${playerId}, cardId: ${cardId}`);

    // The keep clock already discarded this very card for this player (their click crossed the
    // auto-discard): nothing left to do, so no error and no state change.
    if (isLateAutoDiscardClick(rooms[roomId], seat, cardId)) {
      console.log(`ℹ️ Ignoring late discard of ${cardId}: already auto-discarded`);
      return;
    }

    const room = rooms[roomId];
    if (!room) {
      console.log(`❌ Room ${roomId} not found`);
      return;
    }
    if (room.gameStatus !== "playing") {
      console.log(`❌ Game status is ${room.gameStatus}, not playing`);
      return;
    }

    // Check if it's this player's turn
    const currentPlayer = getCurrentPlayer(room);
    if (!currentPlayer) {
      console.log(`❌ No current player found`);
      socket.emit("error", { message: "Not your turn" });
      return;
    }
    if (currentPlayer.id !== playerId) {
      console.log(`❌ Not player's turn. Current: ${currentPlayer.id}, Requesting: ${playerId}`);
      socket.emit("error", { message: "Not your turn" });
      return;
    }

    // Verify the player has a drawn card and it matches the cardId
    console.log(`🔍 Checking drawn card - room.drawnCard: ${room.drawnCard?.id}, room.drawnCardPlayer: ${room.drawnCardPlayer}`);
    if (!room.drawnCard) {
      console.log(`❌ No drawn card stored in room`);
      socket.emit("error", { message: "No matching drawn card found" });
      return;
    }
    if (room.drawnCardPlayer !== playerId) {
      console.log(`❌ Drawn card player mismatch. Expected: ${room.drawnCardPlayer}, Got: ${playerId}`);
      socket.emit("error", { message: "No matching drawn card found" });
      return;
    }
    if (room.drawnCard.id !== cardId) {
      console.log(`❌ Card ID mismatch. Expected: ${room.drawnCard.id}, Got: ${cardId}`);
      socket.emit("error", { message: "No matching drawn card found" });
      return;
    }

    discardDrawnCardFor(roomId, room, currentPlayer);

    console.log(`✅ Discard complete. Discard pile now has ${room.discardPile.length} cards. Top card: ${room.discardPile[room.discardPile.length - 1]?.rank}${room.discardPile[room.discardPile.length - 1]?.suit}`);

    // Update game state for all players
    emitGameState(roomId);
    console.log(`📤 Emitted game-state-update to room ${roomId}`);
  });

  // Handle declaring (ending the game)
  onSeated("declare", ({ roomId, playerId, declaredRanks }) => {
    console.log(`📥 RECEIVED declare event - roomId: ${roomId}, playerId: ${playerId}, declaredRanks:`, declaredRanks);
    
    const room = rooms[roomId];
    if (!room || room.gameStatus !== "playing") {
      console.log(`❌ Cannot declare - room not found or game not playing`);
      socket.emit("error", { message: "Game not in playing state" });
      return;
    }

    // Check if it's this player's turn
    const currentPlayer = getCurrentPlayer(room);
    if (!currentPlayer || currentPlayer.id !== playerId) {
      console.log(`❌ Cannot declare - not player's turn`);
      socket.emit("error", { message: "Not your turn" });
      return;
    }

    // Find the player
    const playerIndex = room.players.findIndex((p) => p.id === playerId);

    if (playerIndex === -1) {
      console.log(`❌ Cannot declare - player not found`);
      socket.emit("error", { message: "Player not found" });
      return;
    }

    const declaringPlayer = room.players[playerIndex];
    
    // Validate declaration if declaredRanks are provided
    let isValidDeclaration = true;
    if (declaredRanks && Array.isArray(declaredRanks)) {
      // Get actual ranks from player's hand (filter out null cards)
      const actualCards = declaringPlayer.hand.filter(card => card !== null);
      const actualRanks = actualCards.map(card => card.rank);
      
      console.log(`🔍 Validating declaration - Declared:`, declaredRanks, `Actual:`, actualRanks);
      
      // Check if declared ranks match actual ranks (order matters)
      if (declaredRanks.length !== actualRanks.length) {
        isValidDeclaration = false;
        console.log(`❌ Declaration invalid - length mismatch`);
      } else {
        isValidDeclaration = declaredRanks.every((rank, index) => rank === actualRanks[index]);
        if (!isValidDeclaration) {
          console.log(`❌ Declaration invalid - ranks don't match`);
        }
      }
    }

    // Calculate round scores for all players (hand value only, not cumulative)
    const roundScores = room.players.map((player) => {
      // Reveal all cards (including null positions) - check for null before setting properties
      player.hand.forEach((card) => {
        if (card) {
          card.isRevealed = true;
        }
        // If card is null (eliminated), skip it
      });

      // Sum the values of cards (null cards = 0 points) - this is the round score
      const roundScore = player.hand.reduce((total, card) => {
        if (!card) return total; // Eliminated cards = 0
        return total + (card.value || 0);
      }, 0);
      
      return { id: player.id, name: player.name, roundScore };
    });

    // Apply penalty for invalid declaration (adds to round score)
    if (!isValidDeclaration) {
      console.log(`⚠️ Invalid declaration - applying +20 penalty to ${declaringPlayer.name}`);
      const declaringPlayerRoundScore = roundScores.find(s => s.id === playerId);
      if (declaringPlayerRoundScore) {
        declaringPlayerRoundScore.roundScore += 20;
      }
    }

    // Find winner(s) - lowest round score wins
    const minRoundScore = Math.min(...roundScores.map(s => s.roundScore));
    const winners = roundScores.filter(s => s.roundScore === minRoundScore);
    
    // If declarer tied for lowest, they lose (declarer must have strictly lowest to win)
    const finalWinners = winners.filter(w => {
      if (w.id === playerId && winners.length > 1) {
        // Declarer tied for lowest - they lose
        console.log(`   ⚠️ Declarer ${declaringPlayer.name} tied for lowest score - they lose`);
        return false;
      }
      return true;
    });

    // Calculate points for this round:
    // - Losers get negative points equal to their round score
    // - Winner gets sum of all negative points from losers
    const roundPoints = roundScores.map((playerRoundScore) => {
      const isWinner = finalWinners.some(w => w.id === playerRoundScore.id);
      
      if (isWinner) {
        // Winner: sum of all negative points from losers
        const totalNegativePoints = roundScores
          .filter(p => !finalWinners.some(w => w.id === p.id))
          .reduce((sum, loser) => sum + loser.roundScore, 0);
        
        return {
          id: playerRoundScore.id,
          name: playerRoundScore.name,
          roundScore: playerRoundScore.roundScore,
          roundPoints: totalNegativePoints, // Winner gets positive points (sum of losers' scores)
          isWinner: true
        };
      } else {
        // Loser: negative points equal to round score
        return {
          id: playerRoundScore.id,
          name: playerRoundScore.name,
          roundScore: playerRoundScore.roundScore,
          roundPoints: -playerRoundScore.roundScore, // Loser gets negative points
          isWinner: false
        };
      }
    });

    // Update cumulative scores (add round points to existing score)
    roundPoints.forEach((playerPoints) => {
      const player = room.players.find(p => p.id === playerPoints.id);
      if (player) {
        // Initialize cumulative score if not set (for first round)
        if (player.cumulativeScore === undefined) {
          player.cumulativeScore = 0;
        }
        // Add round points to cumulative score
        player.cumulativeScore += playerPoints.roundPoints;
        // Also keep round score for display
        player.roundScore = playerPoints.roundScore;
        console.log(`   ${player.name}: Round score=${playerPoints.roundScore}, Round points=${playerPoints.roundPoints}, Cumulative=${player.cumulativeScore}`);
      }
    });

    // Set game to ended
    clearTransientGameState(room);
    room.gameStatus = "ended";
    room.declarer = playerId;

    // Record this action
    room.lastAction = {
      type: "declare",
      playerId: playerId,
      timestamp: Date.now(),
      isValid: isValidDeclaration,
      declaredRanks: declaredRanks || null,
    };

    console.log(`🏆 Game ended! Declarer: ${declaringPlayer.name}, Valid: ${isValidDeclaration}`);
    console.log(`   Round scores:`, roundScores.map(s => `${s.name}: ${s.roundScore}`).join(", "));
    console.log(`   Round points:`, roundPoints.map(p => `${p.name}: ${p.roundPoints}${p.isWinner ? ' (WINNER)' : ''}`).join(", "));
    console.log(`   Cumulative scores:`, room.players.map(p => `${p.name}: ${p.cumulativeScore || 0}`).join(", "));
    console.log(`   Winners:`, finalWinners.map(w => w.name).join(", "));

    // Prepare scores for client (include both round and cumulative)
    // Also update player objects in room so gameState includes these fields
    const scoresForClient = room.players.map((player) => {
      const playerPoints = roundPoints.find(p => p.id === player.id);
      const scoreData = {
        id: player.id,
        name: player.name,
        roundScore: playerPoints?.roundScore || 0,
        roundPoints: playerPoints?.roundPoints || 0,
        cumulativeScore: player.cumulativeScore || 0,
        isWinner: playerPoints?.isWinner || false
      };
      
      // Update player object in room with new score fields
      player.roundScore = scoreData.roundScore;
      player.roundPoints = scoreData.roundPoints;
      player.isWinner = scoreData.isWinner;
      
      return scoreData;
    });

    // Notify all players of the game end and scores
    const winnersForClient = finalWinners.map(w => ({
      id: w.id,
      name: w.name,
      roundScore: roundScores.find(s => s.id === w.id)?.roundScore || 0
    }));
    
    console.log(`📤 Sending game-ended event with winners:`, winnersForClient.map(w => w.name).join(", "));
    
    io.to(roomId).emit("game-ended", {
      declarer: playerId,
      declarerName: declaringPlayer.name,
      isValid: isValidDeclaration,
      scores: scoresForClient,
      winners: winnersForClient,
      declaredRanks: declaredRanks || null,
    });

    // Update game state for all players
    emitGameState(roomId);
    
    console.log(`📤 Emitted game-ended and game-state-update to room ${roomId}`);
  });

  // Handle using power on own card (7, 8 powers)
  onSeated("use-power-on-own-card", ({ roomId, playerId, cardIndex }) => {
    const room = rooms[roomId];
    if (!room || room.gameStatus !== "playing") return;

    // Check if player is in the game
    const playerIndex = room.players.findIndex((p) => p.id === playerId);

    if (playerIndex === -1) {
      socket.emit("error", { message: "Player not found" });
      return;
    }

    // Check if player has an active power
    const player = room.players[playerIndex];
    if (!player.activePower || !["7", "8"].includes(player.activePower)) {
      socket.emit("error", { message: "No valid power available" });
      return;
    }

    // Check if card exists
    if (!player.hand[cardIndex]) {
      socket.emit("error", { message: "Card not found" });
      return;
    }

    // Get the card (DO NOT permanently reveal - it's a temporary peek)
    const card = player.hand[cardIndex];
    
    // Add card to known cards (player remembers what they saw)
    if (!player.knownCards.includes(card.id)) {
      player.knownCards.push(card.id);
    }

    // Log the power usage before clearing
    console.log(
      `[${player.name}] Used ${player.activePower} power to peek at own card ${card.rank} of ${card.suit} (temporary reveal)`
    );

    // Clear the active power
    player.activePower = null;
    player.usingPower = false;

    // Send power peek result for own card (temporary reveal - client will hide after 5 seconds)
    socket.emit("power-peek-result", {
      card: { ...card, isRevealed: false }, // Send card info but mark as not permanently revealed
      targetPlayer: `${player.name} (You)`,
      cardIndex,
    });

    // Move to next player
    moveToNextPlayer(room);

    // Update game state
    emitGameState(roomId);
  });

  // Handle activating a power (player chooses to use it)
  onSeated("activate-power", ({ roomId, playerId, powerType }) => {
    const room = rooms[roomId];
    if (!room || room.gameStatus !== "playing") return;

    // Check if player is in the game
    const playerIndex = room.players.findIndex((p) => p.id === playerId);
    if (playerIndex === -1) {
      socket.emit("error", { message: "Player not found" });
      return;
    }

    const player = room.players[playerIndex];

    // Check if player has the matching active power
    if (!player.activePower || player.activePower !== powerType) {
      socket.emit("error", { message: "No matching power available to activate" });
      return;
    }

    console.log(
      `[${player.name}] Activated ${powerType} power - now using it`
    );

    // Set usingPower to true so player can use the power
    player.usingPower = true;

    // Update game state
    emitGameState(roomId);
  });

  // Handle skipping a power (player chooses not to use it)
  onSeated("skip-power", ({ roomId, playerId, powerType }) => {
    const room = rooms[roomId];
    if (!room || room.gameStatus !== "playing") return;

    // Check if player is in the game
    const playerIndex = room.players.findIndex((p) => p.id === playerId);
    if (playerIndex === -1) {
      socket.emit("error", { message: "Player not found" });
      return;
    }

    const player = room.players[playerIndex];

    // Check if player has the matching active power
    if (!player.activePower || player.activePower !== powerType) {
      socket.emit("error", { message: "No matching power available to skip" });
      return;
    }

    console.log(
      `[${player.name}] Skipped ${powerType} power`
    );

    // Clear the active power
    player.activePower = null;
    player.usingPower = false;

    // Move to next player since power was skipped
    moveToNextPlayer(room);

    // Update game state
    emitGameState(roomId);
  });

  // Handle using power on opponent card (9, 10 powers)
  onSeated(
    "use-power-on-opponent-card",
    ({ roomId, playerId, targetPlayerId, cardIndex }) => {
      const room = rooms[roomId];
      if (!room || room.gameStatus !== "playing") return;

      // Check if player is in the game
      const playerIndex = room.players.findIndex((p) => p.id === playerId);
      const targetPlayerIndex = room.players.findIndex(
        (p) => p.id === targetPlayerId
      );

      if (playerIndex === -1 || targetPlayerIndex === -1) {
        socket.emit("error", { message: "Player not found" });
        return;
      }

      // Check if player has an active power
      const player = room.players[playerIndex];
      if (!player.activePower || !["9", "10"].includes(player.activePower)) {
        socket.emit("error", { message: "No valid power available" });
        return;
      }

      // Check if target card exists
      const targetPlayer = room.players[targetPlayerIndex];
      if (!targetPlayer.hand[cardIndex]) {
        socket.emit("error", { message: "Target card not found" });
        return;
      }

      // Reveal the card for the player using the power
      const card = targetPlayer.hand[cardIndex];
      const revealedCard = { ...card, isRevealed: true };

      // Log the power usage before clearing
      console.log(
        `[${player.name}] Used ${player.activePower} power to peek at ${targetPlayer.name}'s ${card.rank} of ${card.suit}`
      );

      // Clear the active power
      player.activePower = null;
      player.usingPower = false;

      // Send card reveal to the player who used the power
      socket.emit("power-peek-result", {
        card: revealedCard,
        targetPlayer: targetPlayer.name,
        targetPlayerId,
        cardIndex,
      });

      // Move to next player
      moveToNextPlayer(room);

      // Update game state
      emitGameState(roomId);
    }
  );

  // Handle using power to swap cards (Q and K powers)
  onSeated(
    "use-power-swap",
    ({
      roomId,
      playerId,
      card1PlayerId,
      card1Index,
      card2PlayerId,
      card2Index,
    }) => {
      const room = rooms[roomId];
      if (!room || room.gameStatus !== "playing") return;

      // Check if player is in the game
      const playerIndex = room.players.findIndex((p) => p.id === playerId);
      if (playerIndex === -1) {
        socket.emit("error", { message: "Player not found" });
        return;
      }

      const player = room.players[playerIndex];

      // Check if player has an active Q or K power
      if (!player.activePower || !["Q", "K"].includes(player.activePower)) {
        socket.emit("error", { message: "No valid swap power available" });
        return;
      }

      // Prevent same-player swaps
      if (card1PlayerId === card2PlayerId) {
        socket.emit("error", {
          message: "Cannot swap cards within the same player's hand",
        });
        return;
      }

      // Find the players who own the cards
      const player1Index = room.players.findIndex((p) => p.id === card1PlayerId);
      const player2Index = room.players.findIndex((p) => p.id === card2PlayerId);

      if (player1Index === -1 || player2Index === -1) {
        socket.emit("error", { message: "Card owner not found" });
        return;
      }

      // Check if cards exist
      const card1 = room.players[player1Index].hand[card1Index];
      const card2 = room.players[player2Index].hand[card2Index];

      if (!card1 || !card2 || card1 === null || card2 === null) {
        socket.emit("error", { message: "One or both cards not found" });
        return;
      }

      const player1Name = room.players[player1Index].name;
      const player2Name = room.players[player2Index].name;

      // For K (King) power: Show preview first, then wait for confirmation
      if (player.activePower === "K") {
        if (kingPreviews.has(player)) {
          socket.emit("error", { message: "You already previewed a swap with this King" });
          return;
        }
        // Remember exactly which two cards were shown; confirm may only swap these
        kingPreviews.set(player, { id1: card1.id, id2: card2.id });
        console.log(
          `👁️ K Power: Revealing both cards to ${player.name} for confirmation`
        );

        // Send preview to the power wielder only
        socket.emit("king-power-preview", {
          powerUserId: playerId,
          powerUserName: player.name,
          card1: {
            card: card1,
            playerId: card1PlayerId,
            playerName: player1Name,
            cardIndex: card1Index,
          },
          card2: {
            card: card2,
            playerId: card2PlayerId,
            playerName: player2Name,
            cardIndex: card2Index,
          },
          message: `Do you want to swap ${card1.rank} (${player1Name}) with ${card2.rank} (${player2Name})?`,
          swapData: {
            card1PlayerId,
            card1Index,
            card2PlayerId,
            card2Index,
          },
        });
      } else {
        // For Q (Queen) power: Swap immediately without revealing
        console.log(`🔄 Q Power: Unseen swap by ${player.name}`);

        // Perform the swap - ensure cards are NOT revealed (unseen swap)
        const card1Position = card1.position;
        const card2Position = card2.position;

        // Create new card objects with isRevealed: false to ensure unseen swap
        const swappedCard1 = { ...card1, position: card2Position, isRevealed: false };
        const swappedCard2 = { ...card2, position: card1Position, isRevealed: false };

        room.players[player1Index].hand[card1Index] = swappedCard2;
        room.players[player2Index].hand[card2Index] = swappedCard1;

        console.log(
          `🔄 ${player.name} used Q power: swapped ${card2.rank} (${player1Name}) ↔ ${card1.rank} (${player2Name})`
        );

        // Clear the active power
        player.activePower = null;
        player.usingPower = false;

        // Move to next player
        moveToNextPlayer(room);

        // Broadcast the completed swap
        io.to(roomId).emit("power-swap-completed", {
          powerUserId: playerId,
          powerUserName: player.name,
          power: "Q",
          // No ranks: a Q swap is unseen, and a K's preview went to its holder only
          swapDetails: {
            player1Name,
            player2Name,
            // Which two slots moved (public: everyone sees where cards sit), for the swap animation
            card1PlayerId,
            card1Index,
            card2PlayerId,
            card2Index,
          },
        });

        // Update game state
        emitGameState(roomId);
      }
    }
  );

  // Handle confirming King power swap after preview
  onSeated(
    "confirm-king-power-swap",
    (payload) => {
      // Older clients sent the pair only nested under swapData
      const pair = payload.card1PlayerId === undefined && payload.swapData && typeof payload.swapData === "object"
        ? payload.swapData
        : payload;
      const { roomId, playerId } = payload;
      const { card1PlayerId, card1Index, card2PlayerId, card2Index } = pair;
      const room = rooms[roomId];
      if (!room || room.gameStatus !== "playing") return;

      // Check if player is in the game
      const playerIndex = room.players.findIndex((p) => p.id === playerId);
      if (playerIndex === -1) {
        socket.emit("error", { message: "Player not found" });
        return;
      }

      const player = room.players[playerIndex];

      // Check if player has active K power
      if (!player.activePower || player.activePower !== "K") {
        socket.emit("error", { message: "No active King power" });
        return;
      }

      if (!kingPreviews.has(player)) {
        socket.emit("error", { message: "Preview a swap before confirming it" });
        return;
      }

      // Find the players who own the cards
      const player1Index = room.players.findIndex((p) => p.id === card1PlayerId);
      const player2Index = room.players.findIndex((p) => p.id === card2PlayerId);

      if (player1Index === -1 || player2Index === -1 || player1Index === player2Index) {
        socket.emit("error", { message: "Card owner not found" });
        return;
      }

      // Check if cards exist
      const card1 = room.players[player1Index].hand[card1Index];
      const card2 = room.players[player2Index].hand[card2Index];

      if (!card1 || !card2 || card1 === null || card2 === null) {
        socket.emit("error", { message: "One or both cards not found" });
        return;
      }

      // Only the exact pair that was previewed may be swapped
      const { id1, id2 } = kingPreviews.get(player);
      if (!((card1.id === id1 && card2.id === id2) || (card1.id === id2 && card2.id === id1))) {
        socket.emit("error", { message: "That is not the swap you previewed" });
        return;
      }
      kingPreviews.delete(player);

      const player1Name = room.players[player1Index].name;
      const player2Name = room.players[player2Index].name;

      // Perform the swap - ensure cards are NOT revealed (unseen swap for K power too)
      const card1Position = card1.position;
      const card2Position = card2.position;

      // Create new card objects with isRevealed: false to ensure cards remain hidden
      const swappedCard1 = { ...card1, position: card2Position, isRevealed: false };
      const swappedCard2 = { ...card2, position: card1Position, isRevealed: false };

      room.players[player1Index].hand[card1Index] = swappedCard2;
      room.players[player2Index].hand[card2Index] = swappedCard1;

      console.log(
        `🔄 ${player.name} confirmed K power: swapped ${card2.rank} (${player1Name}) ↔ ${card1.rank} (${player2Name})`
      );

      // Clear the active power
      player.activePower = null;
      player.usingPower = false;

      // Move to next player
      moveToNextPlayer(room);

      // Broadcast the completed swap
      io.to(roomId).emit("power-swap-completed", {
        powerUserId: playerId,
        powerUserName: player.name,
        power: "K",
        // No ranks: the King's holder saw them in the preview, nobody else may
        swapDetails: {
          player1Name,
          player2Name,
          // Which two slots moved (public: everyone sees where cards sit), for the swap animation
          card1PlayerId,
          card1Index,
          card2PlayerId,
          card2Index,
        },
      });

      // Update game state
      emitGameState(roomId);
    }
  );

  // Handle cancelling King power swap
  onSeated("cancel-king-power-swap", ({ roomId, playerId }) => {
    const room = rooms[roomId];
    if (!room || room.gameStatus !== "playing") return;

    // Check if player is in the game
    const playerIndex = room.players.findIndex((p) => p.id === playerId);
    if (playerIndex === -1) {
      socket.emit("error", { message: "Player not found" });
      return;
    }

    const player = room.players[playerIndex];

    // Check if player has active K power
    if (!player.activePower || player.activePower !== "K") {
      socket.emit("error", { message: "No active King power" });
      return;
    }

    console.log(`❌ ${player.name} cancelled King power swap`);

    // Clear the active power
    player.activePower = null;
    player.usingPower = false;

    // Move to next player (power cancelled, turn ends)
    console.log(`🔄 Moving to next player after King power cancellation`);
    moveToNextPlayer(room);

    // Update game state
    emitGameState(roomId);
    console.log(`📤 Emitted game-state-update after King power cancellation`);
  });

  // Handle player leaving a room
  onSeated("leave-room", ({ roomId, playerId }) => {
    if (!rooms[roomId]) return;

    const playerIndex = rooms[roomId].players.findIndex(
      (p) => p.id === playerId
    );
    if (playerIndex !== -1) {
      // Mark player as disconnected instead of removing
      rooms[roomId].players[playerIndex].connected = false;

      console.log(
        `Player ${rooms[roomId].players[playerIndex].name} left room: ${roomId}`
      );

      // If game is in progress, we keep the player in the array but mark them as disconnected
      // If game is waiting, we can remove them
      if (rooms[roomId].gameStatus === "waiting") {
        rooms[roomId].players.splice(playerIndex, 1);

        // If no players left, delete the room
        if (rooms[roomId].players.length === 0) {
          clearTurnTimer(roomId);
          delete rooms[roomId];
          console.log(`Room ${roomId} deleted - no players left`);
          return;
        }

        // If host left, assign a new host
        if (playerIndex === 0 && rooms[roomId].players.length > 0) {
          rooms[roomId].players[0].isHost = true;
        }
      }

      // Update players in room
      emitPlayers(roomId);
      emitGameState(roomId);
    }

    // Leave the socket room
    socket.leave(roomId);
  });

  // Handle card elimination
  onSeated("eliminate-card", ({ roomId, playerId, cardId }) => {
    const room = rooms[roomId];
    if (!room || room.gameStatus !== "playing") return;

    // Check if elimination is already in progress for this room
    if (eliminationLocks[roomId]) {
      console.log(
        `🔒 Elimination already in progress for room ${roomId} - blocking ${playerId}`
      );
      socket.emit("error", { message: "Another elimination is in progress" });
      return;
    }

    // Find the player trying to eliminate
    const eliminatingPlayerIndex = room.players.findIndex(
      (p) => p.id === playerId
    );
    if (eliminatingPlayerIndex === -1) {
      socket.emit("error", { message: "Player not found" });
      return;
    }

    // Check if ANY player has already eliminated a card this round (only one elimination per round total)
    if (room.eliminationUsedThisRound) {
      console.log("An elimination has already been used this round");
      socket.emit("error", {
        message: "Only one elimination is allowed per round. Someone has already eliminated a card.",
      });
      return;
    }

    // Don't set lock yet - wait to see if elimination is valid

    // Find which player owns the card being eliminated
    let cardOwnerIndex = -1;
    let cardIndex = -1;
    let cardToEliminate = null;

    for (let i = 0; i < room.players.length; i++) {
      const foundCardIndex = room.players[i].hand.findIndex(
        (c) => c && c.id === cardId
      );
      if (foundCardIndex !== -1) {
        cardOwnerIndex = i;
        cardIndex = foundCardIndex;
        cardToEliminate = room.players[i].hand[foundCardIndex];
        break;
      }
    }

    if (cardOwnerIndex === -1 || cardIndex === -1 || !cardToEliminate) {
      socket.emit("error", { message: "Card not found or already eliminated" });
      return;
    }

    // Check if elimination is valid (matches top discard card rank)
    const topDiscardCard =
      room.discardPile.length > 0
        ? room.discardPile[room.discardPile.length - 1]
        : null;

    const canEliminate =
      topDiscardCard && topDiscardCard.rank === cardToEliminate.rank;

    if (canEliminate) {
      // Valid elimination - NOW set the lock to prevent others
      eliminationLocks[roomId] = true;
      console.log(
        `🔒 Elimination lock set for room ${roomId} by ${playerId} after VALID elimination`
      );

      const eliminatedCard = { ...cardToEliminate };

      console.log(
        `✅ ${room.players[eliminatingPlayerIndex].name} eliminated ${eliminatedCard.rank} from ${room.players[cardOwnerIndex].name}`
      );

      // Add the eliminated card to discard pile
      room.discardPile.push(eliminatedCard);

      // Set the eliminated position to null
      room.players[cardOwnerIndex].hand[cardIndex] = null;

      // Mark that an elimination has been used this round (room-level, prevents other players)
      // The window will close when the next player draws a card
      room.eliminationUsedThisRound = true;
      
      // Track which player eliminated (for UI/display purposes only - doesn't affect turns)
      room.players[eliminatingPlayerIndex].hasEliminatedThisRound = true;

      console.log(`🔴 Room ${roomId} - eliminationUsedThisRound set to TRUE`);
      console.log(`🔴 Room state:`, {
        eliminationUsedThisRound: room.eliminationUsedThisRound,
        type: typeof room.eliminationUsedThisRound,
        hasProperty: 'eliminationUsedThisRound' in room,
        players: room.players.map(p => ({ name: p.name, hasEliminated: p.hasEliminatedThisRound }))
      });

      // Send immediate state update to hide elimination buttons for all players
      emitGameState(roomId);
      console.log(`📤 Emitted immediate game-state-update after elimination`);

      // Only require card selection if eliminating ANOTHER player's card
      if (eliminatingPlayerIndex !== cardOwnerIndex) {
        // Server-side record of what the eliminator must now do; the give handler trusts only this
        const eliminator = room.players[eliminatingPlayerIndex];
        const owner = room.players[cardOwnerIndex];
        clearTimeout(pendingEliminations[roomId]?.timer);
        pendingEliminations[roomId] = {
          eliminator,
          owner,
          cardIndex,
          card: eliminatedCard,
          timer: setTimeout(() => {
            if (pendingEliminations[roomId]?.eliminator === eliminator) {
              delete pendingEliminations[roomId];
              eliminationLocks[roomId] = false;
              console.log(`⏱️ Elimination give timed out in room ${roomId} - lock released`);
              emitGameState(roomId);
            }
          }, 60 * 1000),
        };
        // Emit elimination card selection required event for opponent's card
        io.to(roomId).emit("elimination-card-selection-required", {
          eliminatingPlayerId: playerId,
          cardOwnerId: room.players[cardOwnerIndex].id,
          cardOwnerName: room.players[cardOwnerIndex].name,
          cardIndex: cardIndex,
          eliminatedCard: eliminatedCard,
        });

        console.log(
          `🔒 Elimination lock remains active for room ${roomId} - waiting for card selection`
        );
      } else {
        // Player eliminated their own card - no card exchange needed
        console.log(
          `✅ Player eliminated their own card - no card exchange needed`
        );

        // Release elimination lock since no card selection is needed
        eliminationLocks[roomId] = false;

        // Note: Keep room.eliminationUsedThisRound = true to prevent other players from eliminating
        // Only reset player-level flag for non-eliminators (they can still play normally)
        room.players.forEach((player) => {
          if (player.id !== playerId) {
            player.hasEliminatedThisRound = false;
          }
        });

        // An elimination never touches a pending power: only using it, skipping it or the
        // power clock running out ends it (clearing it here left the turn stuck in a new draw phase)

        // Eliminations are independent of turns - they do NOT affect turn progression
        // Player can still draw normally on their turn regardless of elimination
        const currentPlayer = getCurrentPlayer(room);
        if (currentPlayer && currentPlayer.id === playerId) {
          console.log(
            `ℹ️ ${room.players[eliminatingPlayerIndex].name} eliminated their own card during their turn - can still draw normally`
          );
        } else {
          console.log(
            `ℹ️ ${room.players[eliminatingPlayerIndex].name} eliminated during another player's turn - can still draw normally on their turn`
          );
        }
      }

      // Record this action
      room.lastAction = {
        type: "elimination",
        playerId: playerId,
        cardId: cardId,
        timestamp: Date.now(),
        message: "Valid elimination completed",
      };

      // Update game state for all players - ensure eliminationUsedThisRound is included
      emitGameState(roomId);
    } else {
      // Invalid elimination - apply penalty
      console.log("❌ Invalid elimination - applying penalty");

      if (room.deck.length > 0) {
        const penaltyCard = room.deck.pop();
        penaltyCard.isRevealed = false;

        // Add penalty card to eliminating player's hand
        room.players[eliminatingPlayerIndex].hand.push(penaltyCard);

        // Dealt face down: everyone (the penalised player too) sees only that a card arrived
        io.to(roomId).emit("penalty-card", {
          playerId,
          penaltyCard: hiddenCard(penaltyCard),
          reason: "Invalid elimination attempt",
        });
      }

      // Don't set hasEliminatedThisRound for invalid eliminations - let them try again!

      // Record this action
      room.lastAction = {
        type: "elimination",
        playerId: playerId,
        cardId: cardId,
        timestamp: Date.now(),
        message: "Invalid elimination attempt",
      };

      // Update game state for all players - ensure eliminationUsedThisRound is included
      emitGameState(roomId);
    }
  });

  // Handle completion of elimination card give
  onSeated(
    "complete-elimination-card-give",
    ({ roomId, selectedCardIndex }, { room, seat }) => {
      if (room.gameStatus !== "playing") return;

      const pending = pendingEliminations[roomId];
      if (!pending || pending.eliminator !== seat) {
        socket.emit("error", { message: "No elimination awaiting your card" });
        return;
      }

      const eliminatingPlayerIndex = room.players.indexOf(pending.eliminator);
      const cardOwnerIndex = room.players.indexOf(pending.owner);
      if (eliminatingPlayerIndex === -1 || cardOwnerIndex === -1) {
        socket.emit("error", { message: "Player not found" });
        return;
      }

      const eliminatingPlayer = pending.eliminator;
      const cardOwner = pending.owner;
      const eliminatingPlayerId = eliminatingPlayer.id;
      // Everything below comes from the server record, never from the client payload
      const targetCardIndex = pending.cardIndex;

      if (
        !Number.isInteger(selectedCardIndex) ||
        selectedCardIndex < 0 ||
        selectedCardIndex >= eliminatingPlayer.hand.length ||
        (eliminatingPlayer === cardOwner && selectedCardIndex === targetCardIndex)
      ) {
        socket.emit("error", { message: "Selected card not found" });
        return;
      }

      // Get the card to give from eliminating player
      const cardToGive = eliminatingPlayer.hand[selectedCardIndex];

      if (!cardToGive) {
        socket.emit("error", { message: "Selected card not found" });
        return;
      }

      // Consume the pending record before mutating
      clearTimeout(pending.timer);
      delete pendingEliminations[roomId];

      console.log(
        `🎁 ${eliminatingPlayer.name} giving ${cardToGive.rank} to ${cardOwner.name} at position ${targetCardIndex}`
      );

      // Perform the card transfer
      // 1. Place the given card in the eliminated card's position
      cardOwner.hand[targetCardIndex] = { ...cardToGive };

      // 2. Replace the given card with null in eliminating player's hand
      eliminatingPlayer.hand[selectedCardIndex] = null;

      // Reset elimination tracking for the next round
      room.players.forEach((player, idx) => {
        if (idx !== eliminatingPlayerIndex) {
          player.hasEliminatedThisRound = false;
        }
      });

      // The current player's pending power is left alone: an elimination (and its card give)
      // never ends it; only using it, skipping it or the power clock running out does

      // Release elimination lock
      eliminationLocks[roomId] = false;
      console.log(
        `🔓 Elimination lock released for room ${roomId} after card exchange`
      );

      // Eliminations are independent of turns - no turn advancement needed
      // The elimination window will close when the next player draws a card

      // Update game state
      room.lastAction = {
        type: "elimination-completed",
        playerId: eliminatingPlayerId,
        timestamp: Date.now(),
        message: "Elimination card transfer completed",
      };

      emitGameState(roomId);
    }
  );

  // Handle disconnections
  socket.on("disconnect", () => {
    console.log("User disconnected:", socket.id);

    // Remove from online presence
    if (socket.userId) {
      const sockets = onlineUsers.get(socket.userId);
      if (sockets) {
        sockets.delete(socket.id);
        if (sockets.size === 0) onlineUsers.delete(socket.userId);
      }
    }

    const roomId = socket.roomId;
    if (roomId && rooms[roomId]) {
      // Only act if this socket still owns a seat (a reload rebinds the seat to the new socket)
      const player = rooms[roomId].players.find((p) => p.id === socket.id);
      if (player) handlePlayerDisconnected(roomId, player);
    }
  });
});

// Add a route for the root path
app.get("/", (req, res) => {
  res.send("Game server is running");
});

// Start the server
const PORT = process.env.PORT || 4000;
// Initialize DB schema then start
try {
  await initDb();
  await backfillFriendCodes();
} catch (err) {
  // Don't crash the whole server (and the guest game) if the DB is unreachable
  console.error("Database init failed; continuing without persistence:", err);
}

// Remove abandoned guest profiles: at startup (the host sleeps, so a timer alone isn't reliable) and daily
const cleanGuests = () =>
  deleteStaleGuests(60)
    .then((n) => n && console.log(`Removed ${n} stale guest profiles.`))
    .catch((err) => console.error("Guest cleanup failed:", err.message));
cleanGuests();
setInterval(cleanGuests, 24 * 60 * 60 * 1000).unref();

// Listen on all interfaces (0.0.0.0) to allow network access from phones
server.listen(PORT, "0.0.0.0", () => {
  console.log(`Server running on http://localhost:${PORT}`);
  console.log(`Server accessible on network at http://<your-ip>:${PORT}`);
  
  // Try to detect and log the actual network IP
  const networkInterfaces = os.networkInterfaces();
  const addresses = [];
  for (const interfaceName in networkInterfaces) {
    for (const iface of networkInterfaces[interfaceName]) {
      // Skip internal (loopback) and non-IPv4 addresses
      if (iface.family === "IPv4" && !iface.internal) {
        addresses.push(iface.address);
      }
    }
  }
  if (addresses.length > 0) {
    console.log(`🌐 Network IPs detected: ${addresses.join(", ")}`);
    console.log(`   Try connecting from other devices using: http://${addresses[0]}:${PORT}`);
  } else {
    console.log(`⚠️  Could not detect network IP. Make sure your device is on a network.`);
  }
});
