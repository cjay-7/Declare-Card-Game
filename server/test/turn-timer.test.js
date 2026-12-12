// Per-phase turn timers: draw (auto-draw), keep (auto-discard), power (auto-skip).
// The server runs with short durations so each expiry happens within a test.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer, connected, nextEvent, collect, sleep } from "./helpers.js";

const DRAW = 800;
const KEEP = 500;
const POWER = 500;
const POWER_RANKS = ["7", "8", "9", "10", "Q", "K"];

let srv;
before(async () => {
  srv = await startServer({
    env: { TURN_DRAW_MS: String(DRAW), TURN_KEEP_MS: String(KEEP), TURN_POWER_MS: String(POWER) },
  });
});
after(async () => {
  await srv?.stop();
});

let seq = 0;
const roomId = () => `tt-${process.pid}-${++seq}`;

/** Keeps the latest game state a socket received. */
function track(s) {
  const t = { state: null };
  s.on("game-state-update", (g) => (t.state = g));
  return t;
}

/** n seated players (host first); the game is NOT started. */
async function seated(n = 2, tag = roomId()) {
  const id = tag;
  const socks = [];
  for (let i = 0; i < n; i++) {
    const s = await connected(srv.connect({ clientId: `${id}-c${i}` }));
    s.emit("join-room", { roomId: id, playerName: `P${i}` });
    await nextEvent(s, "update-players", { filter: (ps) => ps.length === i + 1 });
    socks.push(s);
  }
  return { id, socks };
}

/** n seated players with the game started; resolves with the first "playing" state. */
async function startedGame(n = 2) {
  const { id, socks } = await seated(n);
  const trackers = socks.map(track);
  const started = nextEvent(socks[0], "game-state-update", { filter: (g) => g.gameStatus === "playing" });
  const t0 = Date.now();
  socks[0].emit("start-game", { roomId: id });
  const state = await started;
  return { id, socks, trackers, state, t0 };
}

const sockOf = (socks, playerId) => socks.find((s) => s.id === playerId);
const current = (g) => g.players[g.currentPlayerIndex];

/**
 * Plays manual turns (draw, then discard the drawn card) until a power card is
 * discarded, leaving its holder in the power phase. Returns { state, holder, card }.
 */
async function reachPowerPhase(id, socks, tracker, ranks = POWER_RANKS) {
  for (let i = 0; i < 200; i++) {
    const g = tracker.state;
    assert.equal(g.turnTimer?.phase, "draw");
    const cur = sockOf(socks, current(g).id);
    const drawn = nextEvent(cur, "card-drawn");
    cur.emit("draw-card", { roomId: id });
    const card = await drawn;
    const after = nextEvent(socks[0], "game-state-update", {
      filter: (s) => s.lastAction?.type === "discard-drawn" && s.lastAction.cardId === card.id,
    });
    cur.emit("discard-drawn-card", { roomId: id, cardId: card.id });
    const state = await after;
    if (ranks.includes(card.rank)) return { state, holder: cur, card };
    if (POWER_RANKS.includes(card.rank)) {
      // Not the power we want: skip it by hand and keep going
      const moved = nextEvent(socks[0], "game-state-update", { filter: (x) => x.turnTimer?.phase === "draw" });
      cur.emit("skip-power", { roomId: id, powerType: card.rank });
      await moved;
    }
  }
  throw new Error("never drew a power card");
}

describe("turnTimer in the broadcast", () => {
  test("no timer runs in the lobby", async () => {
    const { id, socks } = await seated(2);
    const t = track(socks[0]);
    socks[1].emit("join-room", { roomId: id, playerName: "P1" }); // re-broadcast
    await nextEvent(socks[0], "game-state-update");
    assert.equal(t.state.gameStatus, "waiting");
    assert.equal(t.state.turnTimer, null);
  });

  test("a started game carries a draw timer for the first player with a sane remainingMs", async () => {
    const { socks, state } = await startedGame();
    assert.ok(state.turnTimer, "turnTimer present");
    assert.equal(state.turnTimer.phase, "draw");
    assert.equal(state.turnTimer.playerId, socks[0].id);
    assert.equal(state.turnTimer.durationMs, DRAW);
    assert.ok(state.turnTimer.remainingMs > DRAW - 300 && state.turnTimer.remainingMs <= DRAW, `remainingMs ${state.turnTimer.remainingMs}`);
    // Timer handles never leak into the broadcast
    assert.equal(JSON.stringify(state).includes("_idleTimeout"), false);
  });
});

describe("draw phase", () => {
  test("on expiry the current player auto-draws; only they receive card-drawn", async () => {
    const { socks: [a, b], t0 } = await startedGame();
    const bDrew = collect(b, "card-drawn", DRAW + 600);
    const aDrew = nextEvent(a, "card-drawn", { ms: DRAW + 1500 });
    const keep = nextEvent(b, "game-state-update", { ms: DRAW + 1500, filter: (g) => g.turnTimer?.phase === "keep" });
    const card = await aDrew;
    const elapsed = Date.now() - t0;
    assert.ok(elapsed >= DRAW - 50, `auto-draw too early (${elapsed}ms)`);
    assert.ok(card.id !== undefined);
    const g = await keep;
    assert.equal(g.lastAction.type, "draw");
    assert.equal(g.lastAction.auto, true);
    assert.equal(g.lastAction.playerId, a.id);
    assert.equal(g.turnTimer.playerId, a.id);
    assert.equal(g.turnTimer.durationMs, KEEP);
    assert.equal(g.drawnCardPlayer, a.id);
    assert.equal((await bDrew).length, 0, "the opponent never receives the drawn card");
  });

  test("acting resets the phase: a manual draw starts a fresh keep timer", async () => {
    const { id, socks: [a] } = await startedGame();
    await sleep(DRAW / 2);
    const keep = nextEvent(a, "game-state-update", { filter: (g) => g.turnTimer?.phase === "keep" });
    a.emit("draw-card", { roomId: id });
    const g = await keep;
    assert.notEqual(g.lastAction.auto, true);
    assert.ok(g.turnTimer.remainingMs > KEEP - 200, `keep timer starts full (${g.turnTimer.remainingMs})`);
  });

  test("an unrelated broadcast (opponent's elimination) does not reset my draw timer", async () => {
    const { id, socks: [a, b], trackers, t0 } = await startedGame();
    await sleep(DRAW / 2);
    // Nothing is on the discard pile yet, so this elimination fails: a penalty and a broadcast
    const card = trackers[1].state.players.find((p) => p.id === b.id).hand.find(Boolean);
    const upd = nextEvent(a, "game-state-update", { filter: (g) => g.lastAction?.type === "elimination" });
    b.emit("eliminate-card", { roomId: id, cardId: card.id });
    const g = await upd;
    assert.equal(g.turnTimer.phase, "draw");
    assert.equal(g.turnTimer.playerId, a.id);
    const sinceStart = Date.now() - t0;
    assert.ok(g.turnTimer.remainingMs <= DRAW - sinceStart + 100, `timer was not reset (${g.turnTimer.remainingMs}ms left after ${sinceStart}ms)`);
    // And the auto-draw still fires on the original schedule
    await nextEvent(a, "card-drawn", { ms: DRAW });
    assert.ok(Date.now() - t0 < DRAW + 400, "auto-draw on the original schedule");
  });

  test("a declare during the draw phase stops the timer", async () => {
    const { id, socks: [a, b] } = await startedGame();
    const ended = nextEvent(b, "game-state-update", { filter: (g) => g.gameStatus === "ended" });
    a.emit("declare", { roomId: id });
    const g = await ended;
    assert.equal(g.turnTimer, null);
    const later = await collect(b, "game-state-update", DRAW + KEEP + 200);
    assert.equal(later.length, 0, "no auto action after the game ended");
    const drew = await collect(a, "card-drawn", 50);
    assert.equal(drew.length, 0);
  });

  test("return to lobby stops the timer", async () => {
    const { id, socks: [a, b] } = await startedGame();
    const back = nextEvent(b, "game-state-update", { filter: (g) => g.gameStatus === "waiting" });
    a.emit("return-to-lobby", { roomId: id });
    assert.equal((await back).turnTimer, null);
    const later = await collect(b, "game-state-update", DRAW + 200);
    assert.equal(later.length, 0);
  });
});

describe("keep phase", () => {
  test("on expiry the drawn card is discarded and the turn proceeds", async () => {
    const { id, socks: [a, b] } = await startedGame();
    const drawn = nextEvent(a, "card-drawn");
    a.emit("draw-card", { roomId: id });
    const card = await drawn;
    const discarded = nextEvent(b, "game-state-update", {
      ms: KEEP + 1500,
      filter: (g) => g.lastAction?.type === "discard-drawn",
    });
    const g = await discarded;
    assert.equal(g.lastAction.auto, true);
    assert.equal(g.lastAction.playerId, a.id);
    assert.equal(g.lastAction.cardId, card.id);
    assert.equal(g.drawnCard ?? null, null);
    assert.equal(g.discardPile.at(-1).id, card.id);
    assert.equal(g.eliminationUsedThisRound, false);
    if (POWER_RANKS.includes(card.rank)) {
      // A power card enters the power phase for the same player
      assert.equal(current(g).id, a.id);
      assert.equal(g.players.find((p) => p.id === a.id).activePower, card.rank);
      assert.equal(g.turnTimer.phase, "power");
      assert.equal(g.turnTimer.durationMs, POWER);
    } else if (card.rank === "J") {
      // Jack: b is skipped, so with two players it is a's turn again
      assert.equal(current(g).id, a.id);
      assert.equal(g.turnTimer.phase, "draw");
    } else {
      assert.equal(current(g).id, b.id);
      assert.equal(g.turnTimer.phase, "draw");
      assert.equal(g.turnTimer.playerId, b.id);
    }
  });
});

describe("power phase", () => {
  test("a power discard starts the power phase; its expiry moves the turn exactly once", async () => {
    const { id, socks, trackers } = await startedGame();
    const { state, holder } = await reachPowerPhase(id, socks, trackers[0]);
    assert.equal(state.turnTimer.phase, "power");
    assert.equal(state.turnTimer.playerId, holder.id);
    assert.equal(state.turnTimer.durationMs, POWER);
    const fromIndex = state.currentPlayerIndex;
    const other = socks.find((s) => s !== holder);

    const skipped = nextEvent(other, "game-state-update", {
      ms: POWER + 1500,
      filter: (g) => g.lastAction?.type === "skip-power",
    });
    const g = await skipped;
    assert.equal(g.lastAction.auto, true);
    assert.equal(g.lastAction.playerId, holder.id);
    const h = g.players.find((p) => p.id === holder.id);
    assert.equal(h.activePower ?? null, null);
    assert.equal(!!h.usingPower, false);
    assert.equal(g.currentPlayerIndex, (fromIndex + 1) % g.players.length);
    assert.equal(g.turnTimer.phase, "draw");
    assert.equal(g.turnTimer.playerId, other.id);
    // No second advance follows (the old 30s power timeout is gone)
    const more = await collect(other, "game-state-update", DRAW - 200);
    assert.ok(more.every((x) => x.currentPlayerIndex === g.currentPlayerIndex), "turn advanced only once");
  });

  test("choosing to use the power does not restart the power timer", async () => {
    const { id, socks, trackers } = await startedGame();
    const { state, holder } = await reachPowerPhase(id, socks, trackers[0]);
    const t1 = Date.now();
    await sleep(POWER / 2);
    const activated = nextEvent(holder, "game-state-update", { filter: (g) => g.players.find((p) => p.id === holder.id).usingPower });
    holder.emit("activate-power", { roomId: id, powerType: state.players.find((p) => p.id === holder.id).activePower });
    const g = await activated;
    assert.equal(g.turnTimer.phase, "power");
    assert.ok(g.turnTimer.remainingMs <= POWER - (Date.now() - t1) + 100, `not restarted (${g.turnTimer.remainingMs})`);
    const skipped = await nextEvent(holder, "game-state-update", { ms: POWER, filter: (x) => x.lastAction?.type === "skip-power" });
    assert.equal(skipped.lastAction.auto, true);
  });

  test("using the power ends the phase without an auto action", async () => {
    const { id, socks, trackers } = await startedGame();
    const { state, holder, card } = await reachPowerPhase(id, socks, trackers[0]);
    const other = socks.find((s) => s !== holder);
    // Skip it by hand: the turn moves now, not at expiry
    const moved = nextEvent(other, "game-state-update", { filter: (g) => g.currentPlayerIndex !== state.currentPlayerIndex });
    holder.emit("skip-power", { roomId: id, powerType: card.rank });
    const g = await moved;
    assert.equal(g.turnTimer.phase, "draw");
    assert.notEqual(g.lastAction?.type, "skip-power");
    assert.ok(g.turnTimer.remainingMs > DRAW - 200);
  });
});

describe("King two-step flow", () => {
  test("the power timer keeps running through the King preview and its expiry cancels the swap", async () => {
    const { id, socks, trackers } = await startedGame();
    const { state, holder } = await reachPowerPhase(id, socks, trackers[0], ["K"]);
    const other = socks.find((s) => s !== holder);
    const t1 = Date.now();
    const using = nextEvent(holder, "game-state-update", { filter: (g) => g.players.find((p) => p.id === holder.id).usingPower });
    holder.emit("activate-power", { roomId: id, powerType: "K" });
    await using;
    const mine = state.players.find((p) => p.id === holder.id).hand.findIndex(Boolean);
    const theirs = state.players.find((p) => p.id === other.id).hand.findIndex(Boolean);
    const preview = nextEvent(holder, "king-power-preview");
    holder.emit("use-power-swap", { roomId: id, card1PlayerId: holder.id, card1Index: mine, card2PlayerId: other.id, card2Index: theirs });
    await preview;
    // Any re-broadcast during the preview still carries the same, unreset power timer
    const rb = nextEvent(holder, "game-state-update");
    other.emit("join-room", { roomId: id, playerName: "P?" });
    const g = await rb;
    assert.equal(g.turnTimer.phase, "power");
    assert.equal(g.turnTimer.playerId, holder.id);
    assert.ok(g.turnTimer.remainingMs <= POWER - (Date.now() - t1) + 100, `not reset (${g.turnTimer.remainingMs})`);
    const skipped = await nextEvent(holder, "game-state-update", { ms: POWER + 500, filter: (x) => x.lastAction?.type === "skip-power" });
    assert.equal(skipped.lastAction.auto, true);
    assert.equal(skipped.players.find((p) => p.id === holder.id).activePower ?? null, null);
    // The preview can no longer be confirmed
    const err = nextEvent(holder, "error");
    holder.emit("confirm-king-power-swap", { roomId: id, card1PlayerId: holder.id, card1Index: mine, card2PlayerId: other.id, card2Index: theirs });
    assert.match((await err).message, /no active king/i);
  });
});

describe("reconnects", () => {
  test("the timer keeps running across a reconnect and the auto-draw reaches the rebound seat", async () => {
    const { id, socks: [a, b], t0 } = await startedGame();
    const clientId = `${id}-c0`;
    a.close();
    await sleep(100);
    const a2 = await connected(srv.connect({ clientId }));
    const rejoined = nextEvent(a2, "game-state-update");
    a2.emit("join-room", { roomId: id, playerName: "P0" });
    const g = await rejoined;
    assert.equal(g.turnTimer.playerId, a2.id, "timer follows the rebound seat id");
    assert.equal(g.turnTimer.phase, "draw");
    const since = Date.now() - t0;
    assert.ok(g.turnTimer.remainingMs <= DRAW - since + 100, `not reset by the reconnect (${g.turnTimer.remainingMs})`);
    const bDrew = collect(b, "card-drawn", DRAW);
    const card = await nextEvent(a2, "card-drawn", { ms: DRAW + 500 });
    assert.ok(card.id !== undefined);
    assert.ok(Date.now() - t0 < DRAW + 500, "fired on the original schedule");
    assert.equal((await bDrew).length, 0);
  });

  test("a player who reconnects while holding a drawn card gets it back", async () => {
    const { id, socks: [a] } = await startedGame();
    const drawn = nextEvent(a, "card-drawn");
    a.emit("draw-card", { roomId: id });
    const card = await drawn;
    a.close();
    await sleep(50);
    const a2 = await connected(srv.connect({ clientId: `${id}-c0` }));
    const again = nextEvent(a2, "card-drawn");
    a2.emit("join-room", { roomId: id, playerName: "P0" });
    assert.equal((await again).id, card.id);
  });
});
