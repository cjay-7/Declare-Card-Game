// Records one observer's view of a scripted 3-player game against a LOCAL test server
// (NODE_ENV=test DECLARE_TEST_HOOKS=1, default http://localhost:4000) into fixtures/session.json.
// The fixture is the real payload stream (game-state-update, update-players, power-swap-completed,
// penalty-card, ...) plus a `mark` before each scripted step carrying the moves that step should
// produce, worked out from the server's own truth (test:room), not from diffMoves.
// Used by client/src/motion/__tests__/diffMoves.recorded.test.ts.
//
//   node scripts/motion-check/record.mjs            (retries with a fresh room if the deal is unlucky)
import { createRequire } from "module";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.join(here, "../../client/package.json"));
const { io } = require("socket.io-client");

const URL_ = process.env.DECLARE_URL || "http://localhost:4000";
if (!/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(URL_)) {
  console.error("record.mjs only talks to a local test server; refusing", URL_);
  process.exit(1);
}
const OUT = path.join(here, "fixtures", "session.json");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const NON_POWER = new Set(["A", "2", "3", "4", "5", "6"]);

class Unlucky extends Error {}

async function run(attempt) {
  const roomId = `mc-${Date.now().toString(36)}-${attempt}`;
  const log = [];
  let lastEv = Date.now();
  const touch = () => (lastEv = Date.now());
  const quiet = async (ms = 450) => {
    await sleep(100);
    while (Date.now() - lastEv < ms) await sleep(40);
  };

  // ---- clients ----
  const clients = {};
  const mkClient = (name, observe) => {
    const s = io(URL_, { forceNew: true, auth: { clientId: `mc-${roomId}-${name}` } });
    const c = { name, s, g: null, get id() { return s.id; } };
    s.on("game-state-update", (g) => {
      c.g = g;
      if (observe) { log.push({ type: "state", payload: g }); touch(); }
    });
    if (observe) {
      for (const ev of ["update-players", "power-swap-completed", "penalty-card", "elimination-card-selection-required"]) {
        s.on(ev, (payload) => { log.push({ type: ev, payload }); touch(); });
      }
    }
    return c;
  };
  const connect = (c) => new Promise((r) => (c.s.connected ? r() : c.s.once("connect", r)));
  clients.A = mkClient("A", true);
  clients.B = mkClient("B", false);
  clients.C = mkClient("C", false);
  const { A, B, C } = clients;
  const SEAT = { A: 0, B: 1, C: 2 };
  await Promise.all([A, B, C].map(connect));

  // ---- helpers ----
  const truth = () => new Promise((r) => A.s.emit("test:room", { roomId }, r));
  const place = async (rank) => {
    const r = await new Promise((res) => A.s.emit("test:place", { roomId, rank, to: { deckTop: true } }, res));
    if (!r?.ok) throw new Unlucky(`test:place ${rank}: ${JSON.stringify(r)}`);
  };
  const turnOf = (c) => {
    if (A.g.players[A.g.currentPlayerIndex].id !== c.id) throw new Error(`not ${c.name}'s turn`);
  };
  const draw = async (c) => {
    const p = new Promise((r) => c.s.once("card-drawn", r));
    c.s.emit("draw-card", { roomId });
    const card = await p;
    return card.card || card;
  };
  const emit = (c, ev, payload) => c.s.emit(ev, { roomId, ...payload });
  const nonNull = (hand) => hand.map((c, i) => (c ? i : -1)).filter((i) => i >= 0);
  const pileLen = () => (A.g.discardPile || []).length;

  let stepNo = 0;
  async function step(label, fn, expectFn) {
    const name = `${String(++stepNo).padStart(2, "0")} ${label}`;
    const mark = { type: "mark", name, expect: null };
    log.push(mark);
    await fn();
    await quiet();
    mark.expect = expectFn ? expectFn() : null;
    const n = log.slice(log.indexOf(mark) + 1).filter((e) => e.type === "state").length;
    if (mark.expect && mark.expect.length !== n)
      throw new Error(`step "${name}": ${n} state updates recorded, expected ${mark.expect.length}`);
    console.log(`  ok  ${name} (${n} updates)`);
  }

  const mv = {
    draw: (cardId, seat) => ({ kind: "draw", cardId, from: "deck", to: { hold: seat }, faceUpForMe: false, actorSeat: seat }),
    discard: (cardId, seat, mine) => ({ kind: "discard", cardId, from: { hold: seat }, to: "pile", faceUpForMe: mine, actorSeat: seat }),
    out: (cardId, seat, slot) => ({ kind: "replace", leg: "out", cardId, from: { seat, slot }, to: "pile", faceUpForMe: false, actorSeat: seat }),
    in: (cardId, seat, slot, mine) => ({ kind: "replace", leg: "in", cardId, from: { hold: seat }, to: { seat, slot }, faceUpForMe: mine, actorSeat: seat }),
    elim: (cardId, seat, slot) => ({ kind: "eliminate", cardId, from: { seat, slot }, to: "pile", faceUpForMe: false }),
    pen: (cardId, seat, slot) => ({ kind: "penalty", cardId, from: "deck", to: { seat, slot }, faceUpForMe: false, actorSeat: seat }),
    swap: (cardId, from, to, actor) => ({ kind: "swap", cardId, from, to, faceUpForMe: false, actorSeat: actor }),
  };

  // ---- 1. lobby + deal ----
  const join = async (c) => {
    c.s.emit("join-room", { roomId, playerName: `Player ${c.name}` });
    await quiet(250);
  };
  await step("join A, B, C", async () => { await join(A); await join(B); await join(C); }, () => null);

  let T;
  await step("start-game: deal", async () => { A.s.emit("start-game", { roomId }); }, () => {
    const moves = [];
    let order = 0;
    for (let slot = 0; slot < 4; slot++)
      for (let seat = 0; seat < 3; seat++)
        moves.push({ kind: "deal", cardId: A.g.players[seat].hand[slot].id, from: "deck", to: { seat, slot }, faceUpForMe: false, order: order++ });
    return [moves];
  });

  // ---- 2. A: draw + discard-drawn (observer's own draw) ----
  let drawn;
  await place("2");
  await step("A draws", async () => { turnOf(A); drawn = await draw(A); }, () => [[mv.draw(drawn.id, 0)]]);
  await step("A discards the drawn card", async () => emit(A, "discard-drawn-card", { cardId: drawn.id }), () => [[mv.discard(drawn.id, 0, true)]]);

  // ---- 3. B: opponent draw + replace-with-drawn ----
  await place("3");
  await step("B draws (observer never sees the card)", async () => { turnOf(B); drawn = await draw(B); }, () => [[mv.draw(null, 1)]]);
  T = await truth();
  const bOut = T.players[1].hand[1].id;
  await step("B replaces its slot 1 with the drawn card", async () => emit(B, "replace-with-drawn", { drawnCardId: drawn.id, handCardId: bOut }), () => [
    [mv.out(bOut, 1, 1), mv.in(drawn.id, 1, 1, false)],
  ]);

  // ---- 4. C discards a non-power rank that B holds; B eliminates it (valid, own card) ----
  T = await truth();
  const bHand = T.players[1].hand;
  const bTarget = nonNull(bHand).find((i) => NON_POWER.has(bHand[i].rank));
  if (bTarget === undefined) throw new Unlucky("B holds no non-power card");
  const R = bHand[bTarget].rank;
  const bTargetId = bHand[bTarget].id;
  await place(R);
  await step("C draws a matching rank", async () => { turnOf(C); drawn = await draw(C); }, () => [[mv.draw(null, 2)]]);
  await step("C discards it (pile top matches B's card)", async () => emit(C, "discard-drawn-card", { cardId: drawn.id }), () => [[mv.discard(drawn.id, 2, false)]]);
  T = await truth();
  if (T.discardPile.at(-1).rank !== R) throw new Unlucky("pile top is not R");
  await step("B eliminates its matching card (valid; the server emits twice)", async () => emit(B, "eliminate-card", { cardId: bTargetId }), () => [
    [mv.elim(bTargetId, 1, bTarget)],
    [],
  ]);

  // ---- 5. A discards a 4; B then A eliminate wrongly -> penalty cards ----
  await place("4");
  await step("A draws", async () => { turnOf(A); drawn = await draw(A); }, () => [[mv.draw(drawn.id, 0)]]);
  await step("A discards a 4", async () => emit(A, "discard-drawn-card", { cardId: drawn.id }), () => [[mv.discard(drawn.id, 0, true)]]);

  const wrongElim = async (c, label) => {
    const seat = SEAT[c.name];
    const t = await truth();
    const hand = t.players[seat].hand;
    const wrongSlot = nonNull(hand).find((i) => hand[i].rank !== "4");
    if (wrongSlot === undefined) throw new Unlucky("no wrong card");
    const newSlot = hand.length; // the server appends the penalty card
    await step(label, async () => emit(c, "eliminate-card", { cardId: hand[wrongSlot].id }), () => {
      const pen = log.filter((e) => e.type === "penalty-card").at(-1).payload;
      return [[mv.pen(pen.penaltyCard.id, seat, newSlot)]];
    });
  };
  await wrongElim(B, "B eliminates wrongly: penalty card (opponent)");
  await wrongElim(A, "A eliminates wrongly: penalty card (observer)");

  // ---- 6. B: Queen blind swap between A's slot 0 and C's slot 1 ----
  await place("Q");
  await step("B draws a Queen", async () => { turnOf(B); drawn = await draw(B); }, () => [[mv.draw(null, 1)]]);
  await step("B discards the Queen", async () => emit(B, "discard-drawn-card", { cardId: drawn.id }), () => [[mv.discard(drawn.id, 1, false)]]);
  await step("B activates Q", async () => emit(B, "activate-power", { powerType: "Q" }), () => [[]]);
  T = await truth();
  const qa = T.players[0].hand[0].id, qc = T.players[2].hand[1].id;
  await step("B swaps A[0] <-> C[1] (Queen, unseen)", async () =>
    emit(B, "use-power-swap", { card1PlayerId: A.id, card1Index: 0, card2PlayerId: C.id, card2Index: 1 }), () => [
    [mv.swap(qa, { seat: 0, slot: 0 }, { seat: 2, slot: 1 }, 1), mv.swap(qc, { seat: 2, slot: 1 }, { seat: 0, slot: 0 }, 1)],
  ]);

  // ---- 7. C: King seen swap between A's slot 1 and B's first live slot ----
  await place("K");
  await step("C draws a King", async () => { turnOf(C); drawn = await draw(C); }, () => [[mv.draw(null, 2)]]);
  await step("C discards the King", async () => emit(C, "discard-drawn-card", { cardId: drawn.id }), () => [[mv.discard(drawn.id, 2, false)]]);
  await step("C activates K", async () => emit(C, "activate-power", { powerType: "K" }), () => [[]]);
  T = await truth();
  const bk = nonNull(T.players[1].hand)[0];
  const ka = T.players[0].hand[1].id, kb = T.players[1].hand[bk].id;
  const kingPair = { card1PlayerId: A.id, card1Index: 1, card2PlayerId: B.id, card2Index: bk };
  await step("C previews the King swap (only C is told)", async () => emit(C, "use-power-swap", kingPair), () => []);
  await step("C confirms: A[1] <-> B swap", async () => emit(C, "confirm-king-power-swap", kingPair), () => [
    [mv.swap(ka, { seat: 0, slot: 1 }, { seat: 1, slot: bk }, 2), mv.swap(kb, { seat: 1, slot: bk }, { seat: 0, slot: 1 }, 2)],
  ]);

  // ---- 8. A (observer): Queen swap B <-> C ----
  await place("Q");
  await step("A draws a Queen", async () => { turnOf(A); drawn = await draw(A); }, () => [[mv.draw(drawn.id, 0)]]);
  await step("A discards the Queen", async () => emit(A, "discard-drawn-card", { cardId: drawn.id }), () => [[mv.discard(drawn.id, 0, true)]]);
  await step("A activates Q", async () => emit(A, "activate-power", { powerType: "Q" }), () => [[]]);
  T = await truth();
  const bq = nonNull(T.players[1].hand)[1];
  const q1 = T.players[1].hand[bq].id, q2 = T.players[2].hand[0].id;
  await step("A swaps B <-> C[0] (observer is the actor)", async () =>
    emit(A, "use-power-swap", { card1PlayerId: B.id, card1Index: bq, card2PlayerId: C.id, card2Index: 0 }), () => [
    [mv.swap(q1, { seat: 1, slot: bq }, { seat: 2, slot: 0 }, 0), mv.swap(q2, { seat: 2, slot: 0 }, { seat: 1, slot: bq }, 0)],
  ]);

  // ---- 9. B discards a non-power rank; A eliminates B's card and gives one of its own (transfer) ----
  T = await truth();
  const bh = T.players[1].hand;
  const bt = nonNull(bh).find((i) => NON_POWER.has(bh[i].rank));
  if (bt === undefined) throw new Unlucky("B holds no non-power card (2)");
  const bt2Id = bh[bt].id;
  await place(bh[bt].rank);
  await step("B draws", async () => { turnOf(B); drawn = await draw(B); }, () => [[mv.draw(null, 1)]]);
  await step("B discards it", async () => emit(B, "discard-drawn-card", { cardId: drawn.id }), () => [[mv.discard(drawn.id, 1, false)]]);
  T = await truth();
  if (T.discardPile.at(-1).rank !== bh[bt].rank) throw new Unlucky("pile top mismatch (2)");
  const giveSlot = nonNull(T.players[0].hand)[0];
  const giveId = T.players[0].hand[giveSlot].id;
  await step("A eliminates B's matching card (valid, opponent's card; the server emits twice)", async () =>
    emit(A, "eliminate-card", { cardId: bt2Id }), () => [[mv.elim(bt2Id, 1, bt)], []]);
  await step("A gives one of its own cards into the emptied slot (transfer)", async () =>
    emit(A, "complete-elimination-card-give", { selectedCardIndex: giveSlot }), () => [
    [{ kind: "transfer", cardId: giveId, from: { seat: 0, slot: giveSlot }, to: { seat: 1, slot: bt }, faceUpForMe: false }],
  ]);

  // ---- 10. Reshuffle: empty the deck under the pile (test hook), then A's draw reshuffles ----
  await place("2");
  await step("C draws", async () => { turnOf(C); drawn = await draw(C); }, () => [[mv.draw(null, 2)]]);
  await step("C discards it", async () => emit(C, "discard-drawn-card", { cardId: drawn.id }), () => [[mv.discard(drawn.id, 2, false)]]);
  // test:drain-deck moves the whole deck under the pile; no state is emitted for it, so the observer
  // never sees those cards sit in the pile: the next update is A's draw, which reshuffles them away.
  await new Promise((r) => A.s.emit("test:drain-deck", { roomId, keep: 0 }, r));
  const pileBefore = pileLen();
  await step("A draws from an empty deck: pile reshuffles into it", async () => { turnOf(A); drawn = await draw(A); }, () => [
    [{ kind: "reshuffle", cardId: null, from: "pile", to: "deck", count: pileBefore - 1, faceUpForMe: false }, mv.draw(drawn.id, 0)],
  ]);
  T = await truth();
  const aOut = T.players[0].hand[nonNull(T.players[0].hand)[0]];
  const aOutSlot = nonNull(T.players[0].hand)[0];
  await step("A replaces a slot with the reshuffled card", async () =>
    emit(A, "replace-with-drawn", { drawnCardId: drawn.id, handCardId: aOut.id }), () => [
    [mv.out(aOut.id, 0, aOutSlot), mv.in(drawn.id, 0, aOutSlot, true)],
  ]);

  // ---- 11. B draws, drops and reconnects with the same clientId (new socket id), then replaces ----
  await place("5");
  await step("B draws (again, after the reshuffle)", async () => { turnOf(B); drawn = await draw(B); }, () => [[mv.draw(null, 1)]]);
  const oldBId = B.id;
  await step("B drops and reconnects holding the card (same clientId, new socket id): no moves", async () => {
    B.s.disconnect();
    await sleep(600);
    B.s = io(URL_, { forceNew: true, auth: { clientId: `mc-${roomId}-B` } });
    B.s.on("game-state-update", (g) => (B.g = g));
    await connect(B);
    const again = new Promise((r) => B.s.once("card-drawn", r));
    B.s.emit("join-room", { roomId, playerName: "Player B" });
    const card = await again;
    drawn = card.card || card;
  }, () => {
    if (A.g.players[1].id === oldBId) throw new Error("B's seat id did not change");
    return null; // any number of updates, all must be []
  });
  T = await truth();
  const b2 = nonNull(T.players[1].hand)[0];
  const b2Id = T.players[1].hand[b2].id;
  await step("B replaces a slot after the reconnect", async () => emit(B, "replace-with-drawn", { drawnCardId: drawn.id, handCardId: b2Id }), () => [
    [mv.out(b2Id, 1, b2), mv.in(drawn.id, 1, b2, false)],
  ]);

  const observerId = A.id;
  for (const c of [A, B, C]) c.s.disconnect();
  return { roomId, observerId, log };
}

for (let attempt = 1; attempt <= 6; attempt++) {
  try {
    console.log(`attempt ${attempt}`);
    const { roomId, observerId, log } = await run(attempt);
    const json = JSON.stringify({ meta: { room: roomId, observerId, observerSeat: 0, recordedAt: new Date().toISOString(), server: URL_ }, events: log }, null, 1);
    if (/eyJ[A-Za-z0-9_-]{10,}|"token"|jwt/i.test(json)) throw new Error("fixture looks like it holds a token; refusing to write");
    fs.writeFileSync(OUT, json + "\n");
    console.log(`wrote ${OUT} (${log.length} events)`);
    process.exit(0);
  } catch (e) {
    if (!(e instanceof Unlucky)) { console.error(e); process.exit(1); }
    console.log("unlucky deal, retrying:", e.message);
  }
}
console.error("gave up after 6 unlucky deals");
process.exit(1);
