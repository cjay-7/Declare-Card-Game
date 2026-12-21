// Secret cards: every socket receives only what its own seat may know.
// Also covers three turn-flow quirks fixed in the same handlers (double draw, eliminations
// clearing the current player's power, a discard racing the keep clock's auto-discard).
//
// The server runs with DECLARE_TEST_HOOKS=1, which (only under NODE_ENV=test) adds
// "test:room" (read the raw room), "test:place" (move a named card to a slot) and
// "test:drain-deck" (move deck cards to the discard pile) so the tests can be deterministic.
import { test, describe, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer, connected, nextEvent, collect, sleep } from "./helpers.js";

const KEEP = 600;
let srv; // long clocks: nothing expires during a test
let fast; // short keep clock, for the auto-discard race
before(async () => {
  [srv, fast] = await Promise.all([
    startServer({ env: { DECLARE_TEST_HOOKS: "1", TURN_DRAW_MS: "20000", TURN_KEEP_MS: "20000", TURN_POWER_MS: "20000" } }),
    startServer({ env: { DECLARE_TEST_HOOKS: "1", TURN_DRAW_MS: "20000", TURN_KEEP_MS: String(KEEP), TURN_POWER_MS: "20000" } }),
  ]);
});
after(async () => {
  await Promise.all([srv?.stop(), fast?.stop()]);
});

let seq = 0;
const roomId = () => `sc-${process.pid}-${++seq}`;
const FACE = ["rank", "suit", "value"];
const hasFace = (c) => !!c && FACE.some((k) => k in c);

/** Records every event a socket receives, in order. */
function record(s) {
  const log = [];
  s.onAny((event, payload) => log.push({ event, payload }));
  return log;
}
const ofType = (log, event) => log.filter((e) => e.event === event).map((e) => e.payload);
const lastState = (log) => ofType(log, "game-state-update").at(-1);

/** Calls a test hook and resolves with its answer (rejects if the hook is missing). */
function hook(s, event, payload) {
  return new Promise((resolve, reject) =>
    s.timeout(2000).emit(event, payload, (err, res) => (err ? reject(new Error(`${event}: no answer`)) : resolve(res)))
  );
}
/** The raw (unredacted) room. */
const raw = (s, id) => hook(s, "test:room", { roomId: id });
async function place(s, id, rank, to, suit) {
  const r = await hook(s, "test:place", { roomId: id, rank, suit, to });
  if (!r?.ok) throw new Error(`test:place ${rank}: ${JSON.stringify(r)}`);
  return r;
}

async function seated(server, n, id = roomId()) {
  const socks = [];
  const logs = [];
  for (let i = 0; i < n; i++) {
    const s = await connected(server.connect({ clientId: `${id}-c${i}` }));
    logs.push(record(s));
    s.emit("join-room", { roomId: id, playerName: `P${i}` });
    await nextEvent(s, "update-players", { filter: (ps) => ps.length === i + 1 });
    socks.push(s);
  }
  return { id, socks, logs };
}

async function startedGame(n = 2, server = srv) {
  const g = await seated(server, n);
  const started = Promise.all(g.socks.map((s) => nextEvent(s, "game-state-update", { filter: (x) => x.gameStatus === "playing" })));
  g.socks[0].emit("start-game", { roomId: g.id });
  g.states = await started;
  return g;
}

/**
 * Checks every game-state-update and update-players a socket received against what its seat
 * may see: own cards 3 and 4 before the first draw, everything once the round has ended,
 * nothing else. The deck is always empty and drawnCard reaches only the drawer.
 */
function assertNoLeaks(log, me) {
  let ended = false;
  let firstDrawn = false;
  for (const { event, payload } of log) {
    if (event === "game-state-update") {
      ended = payload.gameStatus === "ended";
      firstDrawn = !!payload.firstCardDrawn;
      assert.deepEqual(payload.deck, [], "deck is never sent");
      if (payload.gameStatus === "playing") assert.equal(typeof payload.deckCount, "number");
      if (payload.drawnCard) assert.equal(payload.drawnCardPlayer, me, "drawnCard reaches only the drawer");
      checkPlayers(payload.players);
    } else if (event === "update-players") {
      checkPlayers(payload);
    } else if (event === "penalty-card") {
      assert.equal(hasFace(payload.penaltyCard), false, "penalty card is face down");
    } else if (event === "power-swap-completed") {
      assert.equal(JSON.stringify(payload).match(/Rank"/), null, "swap broadcast names no ranks");
    }
  }
  function checkPlayers(players) {
    for (const p of players) {
      if (p.id !== me) assert.deepEqual(p.knownCards ?? [], [], "another seat's knownCards are not sent");
      (p.hand || []).forEach((c, i) => {
        if (!hasFace(c)) return;
        const allowed = ended || (p.id === me && !firstDrawn && (i === 2 || i === 3));
        assert.ok(allowed, `${me} saw ${p.id === me ? "own" : "opponent"} card ${i}: ${JSON.stringify(c)}`);
      });
    }
  }
}

const seat = (state, s) => state.players.find((p) => p.id === s.id);
const current = (state) => state.players[state.currentPlayerIndex];

/** Plays one draw and returns the drawn card plus the drawer's next state. */
async function draw(g, s) {
  const card = nextEvent(s, "card-drawn");
  const st = nextEvent(s, "game-state-update", { filter: (x) => x.lastAction?.type === "draw" });
  s.emit("draw-card", { roomId: g.id });
  return { card: await card, state: await st };
}

describe("game state is redacted per recipient", () => {
  test("an opponent's hand carries no rank, suit or value; ids are opaque", async () => {
    const g = await startedGame(3);
    const [a, b] = g.socks;
    const bView = g.states[1];
    const aHand = seat(bView, a).hand;
    assert.equal(aHand.length, 4);
    for (const c of aHand) {
      assert.equal(hasFace(c), false, JSON.stringify(c));
      assert.equal(typeof c.id, "string");
      assert.equal(c.isRevealed, false);
      assert.ok("position" in c);
    }
    // Ids are random, not 0..51 in deck order
    const ids = bView.players.flatMap((p) => p.hand.map((c) => c.id));
    assert.equal(new Set(ids).size, ids.length);
    for (const id of ids) assert.doesNotMatch(id, /^\d+$/, `sequential id ${id}`);
    for (const id of ids) assert.ok(id.length >= 12, `id too short to be opaque: ${id}`);
    g.logs.forEach((log, i) => assertNoLeaks(log, g.socks[i].id));
    void b;
  });

  test("own starting cards 3 and 4 are visible until the first draw, then hidden", async () => {
    const g = await startedGame(2);
    const [a, b] = g.socks;
    const mine = seat(g.states[0], a).hand;
    assert.equal(hasFace(mine[0]), false);
    assert.equal(hasFace(mine[1]), false);
    assert.ok(mine[2].rank && mine[2].suit && "value" in mine[2], "own card 3 visible");
    assert.ok(mine[3].rank && mine[3].suit && "value" in mine[3], "own card 4 visible");
    const r = await raw(a, g.id);
    assert.equal(mine[2].rank, r.players[0].hand[2].rank);
    // b sees its own 3 and 4, not a's
    const bMine = seat(g.states[1], b).hand;
    assert.ok(bMine[2].rank && bMine[3].rank);
    assert.equal(hasFace(seat(g.states[1], a).hand[2]), false);

    await draw(g, a);
    await sleep(100);
    for (const [i, s] of g.socks.entries()) {
      const st = lastState(g.logs[i]);
      assert.equal(st.firstCardDrawn, true);
      for (const p of st.players) for (const c of p.hand) assert.equal(hasFace(c), false, `${s.id} still sees ${JSON.stringify(c)}`);
    }
    g.logs.forEach((log, i) => assertNoLeaks(log, g.socks[i].id));
  });

  test("deck is sent empty with a correct deckCount", async () => {
    const g = await startedGame(2);
    const [a] = g.socks;
    for (const st of g.states) {
      assert.deepEqual(st.deck, []);
      assert.equal(st.deckCount, 52 - 8);
    }
    await draw(g, a);
    await sleep(100);
    const r = await raw(a, g.id);
    for (const log of g.logs) assert.equal(lastState(log).deckCount, r.deck.length);
    assert.equal(r.deck.length, 52 - 9);
  });

  test("the drawn card reaches only the drawer", async () => {
    const g = await startedGame(3);
    const [a, b, c] = g.socks;
    const others = [b, c].map((s) => collect(s, "card-drawn", 500));
    const { card, state } = await draw(g, a);
    assert.ok(card.rank && card.suit);
    assert.equal(state.drawnCard.id, card.id, "drawer's own state carries the drawn card");
    await sleep(100);
    for (const i of [1, 2]) {
      const st = lastState(g.logs[i]);
      assert.equal(st.drawnCard ?? null, null, "others get no drawnCard");
      assert.equal(st.drawnCardPlayer, a.id, "others may know that a card is held");
    }
    for (const got of await Promise.all(others)) assert.equal(got.length, 0);
    g.logs.forEach((log, i) => assertNoLeaks(log, g.socks[i].id));
  });

  test("update-players carries no card faces", async () => {
    const g = await startedGame(2);
    const [a, b] = g.socks;
    // A reconnect re-broadcasts update-players mid-game
    const list = nextEvent(b, "update-players");
    a.emit("join-room", { roomId: g.id, playerName: "P0" });
    const players = await list;
    for (const p of players) {
      p.hand.forEach((c, i) => {
        if (p.id === b.id && (i === 2 || i === 3)) return; // b's own starting cards
        assert.equal(hasFace(c), false, JSON.stringify(c));
      });
    }
    await sleep(100);
    g.logs.forEach((log, i) => assertNoLeaks(log, g.socks[i].id));
  });

  test("all hands are revealed once the round has ended", async () => {
    const g = await startedGame(3);
    const [a] = g.socks;
    await draw(g, a);
    const ends = g.socks.map((s) => nextEvent(s, "game-state-update", { filter: (x) => x.gameStatus === "ended" }));
    const r = await raw(a, g.id);
    a.emit("declare", { roomId: g.id, declaredRanks: [] });
    for (const st of await Promise.all(ends)) {
      st.players.forEach((p, pi) => {
        p.hand.forEach((card, ci) => {
          assert.ok(card.rank && card.suit && "value" in card, "ended: every card face up");
          assert.equal(card.id, r.players[pi].hand[ci].id);
          assert.equal(card.rank, r.players[pi].hand[ci].rank);
        });
      });
    }
    g.logs.forEach((log, i) => assertNoLeaks(log, g.socks[i].id));
  });
});

describe("ids change when the discard pile is reshuffled", () => {
  test("every card put back into the deck gets a new id", async () => {
    const g = await startedGame(2);
    const [a, b] = g.socks;
    // A plain 3 on top, then everything below it goes under the discard pile (face up, ids public)
    await place(a, g.id, "3", { deckTop: true });
    await hook(a, "test:drain-deck", { roomId: g.id, keep: 1 });
    const before = await raw(a, g.id);
    assert.equal(before.deck.length, 1);
    const discardIds = new Set(before.discardPile.map((c) => c.id));
    assert.ok(discardIds.size > 30);

    // a draws the last card (the 3) and discards it; the turn passes and b's draw reshuffles
    const { card } = await draw(g, a);
    assert.equal(card.rank, "3");
    const turnPassed = nextEvent(b, "game-state-update", { filter: (x) => x.lastAction?.type === "discard-drawn" });
    a.emit("discard-drawn-card", { roomId: g.id, cardId: card.id });
    const st = await turnPassed;
    assert.equal(current(st).id, b.id);
    const seenIds = new Set([...discardIds, ...st.discardPile.map((c) => c.id)]);
    const { card: bCard } = await draw(g, b);
    const after = await raw(a, g.id);
    assert.ok(after.deck.length > 30, "the discard pile became the deck");
    assert.equal(seenIds.has(bCard.id), false, "the reshuffled card drawn has a fresh id");
    for (const c of after.deck) assert.equal(seenIds.has(c.id), false, `card ${c.rank}${c.suit} kept its public id`);
    const deckIds = after.deck.map((c) => c.id);
    assert.equal(new Set(deckIds).size, deckIds.length);
    // The top discard stays where it was, with its id
    assert.equal(after.discardPile.length, 1);
    g.logs.forEach((log, i) => assertNoLeaks(log, g.socks[i].id));
  });
});

describe("peeks travel only to the peeker", () => {
  test("7/8 own peek: only the holder gets the card; the shared state stays hidden", async () => {
    const g = await startedGame(2);
    const [a, b] = g.socks;
    await place(a, g.id, "7", { deckTop: true });
    const { card } = await draw(g, a);
    assert.equal(card.rank, "7");
    const powered = nextEvent(a, "game-state-update", { filter: (x) => seat(x, a).activePower === "7" });
    a.emit("discard-drawn-card", { roomId: g.id, cardId: card.id });
    await powered;
    const using = nextEvent(a, "game-state-update", { filter: (x) => seat(x, a).usingPower });
    a.emit("activate-power", { roomId: g.id, powerType: "7" });
    await using;

    const bPeeks = collect(b, "power-peek-result", 600);
    const peek = nextEvent(a, "power-peek-result");
    const after = nextEvent(a, "game-state-update", { filter: (x) => current(x).id === b.id });
    a.emit("use-power-on-own-card", { roomId: g.id, cardIndex: 0 });
    const result = await peek;
    const r = await raw(a, g.id);
    assert.equal(result.cardIndex, 0);
    assert.equal(result.card.rank, r.players[0].hand[0].rank);
    assert.equal(result.card.id, r.players[0].hand[0].id);
    const st = await after;
    assert.equal(hasFace(seat(st, a).hand[0]), false, "the peeked card stays hidden in the shared state");
    assert.equal((await bPeeks).length, 0);
    g.logs.forEach((log, i) => assertNoLeaks(log, g.socks[i].id));
  });

  test("9/10 opponent peek: only the peeker gets the card", async () => {
    const g = await startedGame(3);
    const [a, b, c] = g.socks;
    await place(a, g.id, "9", { deckTop: true });
    const { card } = await draw(g, a);
    const powered = nextEvent(a, "game-state-update", { filter: (x) => seat(x, a).activePower === "9" });
    a.emit("discard-drawn-card", { roomId: g.id, cardId: card.id });
    await powered;
    const using = nextEvent(a, "game-state-update", { filter: (x) => seat(x, a).usingPower });
    a.emit("activate-power", { roomId: g.id, powerType: "9" });
    await using;
    const others = [b, c].map((s) => collect(s, "power-peek-result", 600));
    const peek = nextEvent(a, "power-peek-result");
    a.emit("use-power-on-opponent-card", { roomId: g.id, targetPlayerId: b.id, cardIndex: 1 });
    const result = await peek;
    const r = await raw(a, g.id);
    assert.equal(result.targetPlayerId, b.id);
    assert.equal(result.card.rank, r.players[1].hand[1].rank);
    for (const got of await Promise.all(others)) assert.equal(got.length, 0);
    await sleep(100);
    g.logs.forEach((log, i) => assertNoLeaks(log, g.socks[i].id));
  });

  test("King preview reaches only the holder; Q and K swap broadcasts name no ranks", async () => {
    const g = await startedGame(3);
    const [a, b, c] = g.socks;
    await place(a, g.id, "K", { deckTop: true }, "spades");
    const { card } = await draw(g, a);
    const powered = nextEvent(a, "game-state-update", { filter: (x) => seat(x, a).activePower === "K" });
    a.emit("discard-drawn-card", { roomId: g.id, cardId: card.id });
    await powered;
    const using = nextEvent(a, "game-state-update", { filter: (x) => seat(x, a).usingPower });
    a.emit("activate-power", { roomId: g.id, powerType: "K" });
    await using;
    const others = [b, c].map((s) => collect(s, "king-power-preview", 600));
    const preview = nextEvent(a, "king-power-preview");
    const swap = { card1PlayerId: b.id, card1Index: 0, card2PlayerId: c.id, card2Index: 1 };
    a.emit("use-power-swap", { roomId: g.id, ...swap });
    const pv = await preview;
    const r = await raw(a, g.id);
    assert.equal(pv.card1.card.rank, r.players[1].hand[0].rank);
    assert.equal(pv.card2.card.rank, r.players[2].hand[1].rank);
    for (const got of await Promise.all(others)) assert.equal(got.length, 0);

    const done = nextEvent(b, "power-swap-completed");
    // The pair nested under swapData (what older clients send) is accepted too
    a.emit("confirm-king-power-swap", { roomId: g.id, swapData: swap });
    const msg = await done;
    assert.equal(msg.power, "K");
    // Everyone learns which two slots moved (for the swap animation), never what is on them
    assert.deepEqual(
      { p1: msg.swapDetails.card1PlayerId, i1: msg.swapDetails.card1Index, p2: msg.swapDetails.card2PlayerId, i2: msg.swapDetails.card2Index },
      { p1: b.id, i1: 0, p2: c.id, i2: 1 }
    );
    assert.doesNotMatch(JSON.stringify(msg), /"(rank|suit)"/);
    await sleep(150);
    const after = await raw(a, g.id);
    assert.equal(after.players[1].hand[0].id, pv.card2.card.id, "the swap happened");
    g.logs.forEach((log, i) => assertNoLeaks(log, g.socks[i].id));
  });
});

describe("quirk: a second draw is refused", () => {
  test("drawing again while holding a drawn card errors and changes nothing", async () => {
    const g = await startedGame(2);
    const [a] = g.socks;
    const { card } = await draw(g, a);
    const before = await raw(a, g.id);
    const extra = collect(a, "card-drawn", 400);
    const updates = collect(a, "game-state-update", 400);
    const err = nextEvent(a, "error");
    a.emit("draw-card", { roomId: g.id });
    assert.match((await err).message, /already drew/i);
    assert.equal((await extra).length, 0);
    assert.equal((await updates).length, 0);
    const after = await raw(a, g.id);
    assert.equal(after.drawnCard.id, card.id);
    assert.equal(after.deck.length, before.deck.length);
    // The held card can still be discarded normally
    const st = nextEvent(a, "game-state-update", { filter: (x) => x.lastAction?.type === "discard-drawn" });
    a.emit("discard-drawn-card", { roomId: g.id, cardId: card.id });
    assert.equal((await st).discardPile.at(-1).id, card.id);
  });
});

describe("play again after a declare", () => {
  test("a card held at the declare does not carry into the next round", async () => {
    const g = await startedGame(2);
    const [a, b] = g.socks;
    await draw(g, a);
    const ended = nextEvent(b, "game-state-update", { filter: (x) => x.gameStatus === "ended" });
    a.emit("declare", { roomId: g.id, declaredRanks: [] });
    await ended;
    const again = nextEvent(a, "game-state-update", { filter: (x) => x.gameStatus === "playing" });
    a.emit("start-game", { roomId: g.id });
    const st = await again;
    assert.equal(st.drawnCard ?? null, null);
    assert.equal(st.drawnCardPlayer ?? null, null);
    assert.equal(st.turnTimer.phase, "draw");
    assert.equal(st.deckCount, 52 - 8);
    const r = await raw(a, g.id);
    assert.equal(r.drawnCard, null);
  });
});

describe("quirk: eliminations never touch the current player's pending power", () => {
  /** a draws and discards a 7 and is left with the 7 power pending; a's card 0 is also a 7. */
  async function sevenPending() {
    const g = await startedGame(2);
    const [a] = g.socks;
    await place(a, g.id, "7", { deckTop: true }, "hearts");
    await place(a, g.id, "7", { player: 0, index: 0 }, "spades");
    const { card } = await draw(g, a);
    const powered = nextEvent(a, "game-state-update", { filter: (x) => seat(x, a).activePower === "7" });
    a.emit("discard-drawn-card", { roomId: g.id, cardId: card.id });
    g.powered = await powered;
    return g;
  }

  test("an opponent's valid elimination of my card plus the card give keep my power and my turn", async () => {
    const g = await sevenPending();
    const [a, b] = g.socks;
    const target = seat(g.powered, a).hand[0];
    const sel = nextEvent(b, "elimination-card-selection-required");
    b.emit("eliminate-card", { roomId: g.id, cardId: target.id });
    const req = await sel;
    assert.equal(req.eliminatedCard.rank, "7", "the eliminated card is public once played");
    let st = lastState(g.logs[0]);
    await sleep(100);
    st = lastState(g.logs[0]);
    assert.equal(seat(st, a).activePower, "7");

    const given = nextEvent(a, "game-state-update", { filter: (x) => x.lastAction?.type === "elimination-completed" });
    b.emit("complete-elimination-card-give", { roomId: g.id, selectedCardIndex: 1 });
    st = await given;
    assert.equal(seat(st, a).activePower, "7", "power still pending after the give");
    assert.equal(current(st).id, a.id, "still a's turn");
    assert.equal(st.turnTimer.phase, "power", "the clock stays in the power phase");
    assert.equal(st.turnTimer.playerId, a.id);
    // and a can still use it
    const using = nextEvent(a, "game-state-update", { filter: (x) => seat(x, a).usingPower });
    a.emit("activate-power", { roomId: g.id, powerType: "7" });
    await using;
    g.logs.forEach((log, i) => assertNoLeaks(log, g.socks[i].id));
  });

  test("an invalid elimination (penalty) by anyone leaves the pending power alone", async () => {
    const g = await sevenPending();
    const [a, b] = g.socks;
    const r = await raw(a, g.id);
    const wrongB = r.players[1].hand.find((c) => c && c.rank !== "7");
    const pen = nextEvent(a, "penalty-card");
    const st = nextEvent(a, "game-state-update", { filter: (x) => x.lastAction?.message === "Invalid elimination attempt" });
    b.emit("eliminate-card", { roomId: g.id, cardId: wrongB.id });
    const p = await pen;
    assert.equal(hasFace(p.penaltyCard), false, "penalty card is face down for everyone");
    const s = await st;
    assert.equal(seat(s, b).hand.length, 5, "the penalty card shows in the hand count");
    assert.equal(seat(s, a).activePower, "7");
    assert.equal(s.turnTimer.phase, "power");
  });

  test("my own valid elimination during my power phase keeps my power", async () => {
    const g = await sevenPending();
    const [a] = g.socks;
    const target = seat(g.powered, a).hand[0]; // the 7 of spades, matches the top discard
    const st = nextEvent(a, "game-state-update", { filter: (x) => x.lastAction?.type === "elimination" });
    a.emit("eliminate-card", { roomId: g.id, cardId: target.id });
    const s = await st;
    assert.equal(s.players.find((p) => p.id === a.id).hand[0], null);
    assert.equal(seat(s, a).activePower, "7");
    assert.equal(s.turnTimer.phase, "power");
  });
});

describe("quirk: a discard racing the keep clock's auto-discard", () => {
  test("naming the card just auto-discarded for me is ignored quietly; other mismatches still error", async () => {
    const g = await startedGame(2, fast);
    const [a] = g.socks;
    const { card } = await draw(g, a);
    await nextEvent(a, "game-state-update", { ms: KEEP + 1500, filter: (x) => x.lastAction?.type === "discard-drawn" && x.lastAction.auto });
    const errs = collect(a, "error", 500);
    const updates = collect(a, "game-state-update", 500);
    const before = await raw(a, g.id);
    a.emit("discard-drawn-card", { roomId: g.id, cardId: card.id });
    assert.equal((await errs).length, 0, "no error for the late click");
    assert.equal((await updates).length, 0, "no state change");
    const after = await raw(a, g.id);
    assert.deepEqual(after.discardPile.map((c) => c.id), before.discardPile.map((c) => c.id));

    const err = nextEvent(a, "error");
    a.emit("discard-drawn-card", { roomId: g.id, cardId: "not-a-card" });
    assert.ok((await err).message);
  });

  test("a replace naming the card just auto-discarded for me is ignored quietly; other mismatches still error", async () => {
    const g = await startedGame(2, fast);
    const [a] = g.socks;
    const { card, state } = await draw(g, a);
    const handCardId = seat(state, a).hand[0].id;
    await nextEvent(a, "game-state-update", { ms: KEEP + 1500, filter: (x) => x.lastAction?.type === "discard-drawn" && x.lastAction.auto });
    const errs = collect(a, "error", 500);
    const updates = collect(a, "game-state-update", 500);
    const before = await raw(a, g.id);
    a.emit("replace-with-drawn", { roomId: g.id, drawnCardId: card.id, handCardId });
    assert.equal((await errs).length, 0, "no error for the late click");
    assert.equal((await updates).length, 0, "no state change");
    const after = await raw(a, g.id);
    assert.deepEqual(after.discardPile.map((c) => c.id), before.discardPile.map((c) => c.id));
    assert.deepEqual(after.players[0].hand.map((c) => c?.id), before.players[0].hand.map((c) => c?.id));

    const err = nextEvent(a, "error");
    a.emit("replace-with-drawn", { roomId: g.id, drawnCardId: "not-a-card", handCardId });
    assert.ok((await err).message);
  });
});
