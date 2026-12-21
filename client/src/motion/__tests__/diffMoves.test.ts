// diffMoves: card moves from two redacted payloads, by card id alone.
import { describe, it, expect } from "vitest";
import { diffMoves, type DiffState, type DiffCard } from "../diffMoves";
import type { Move } from "../types";

const down = (id: string): DiffCard => ({ id });
const face = (id: string, rank = "5", suit = "clubs"): DiffCard => ({ id, rank, suit });

type Hand = (DiffCard | null)[];
interface S {
  status?: string;
  me?: Hand;
  op?: Hand;
  pile?: DiffCard[];
  drawn?: DiffCard | null;
  drawnBy?: string | null;
  ids?: [string, string];
  lastAction?: { type: string; playerId: string } | null;
}

/** A 2-seat state as one viewer receives it: seat 0 is "me", seat 1 is "op". */
const st = ({ status = "playing", me, op, pile, drawn = null, drawnBy = null, ids = ["me", "op"], lastAction = null }: S = {}): DiffState => ({
  gameStatus: status,
  players: [
    { id: ids[0], hand: me ?? ["m0", "m1", "m2", "m3"].map(down) },
    { id: ids[1], hand: op ?? ["o0", "o1", "o2", "o3"].map(down) },
  ],
  discardPile: pile ?? [face("p0", "9", "hearts")],
  drawnCard: drawn,
  drawnCardPlayer: drawnBy,
  lastAction,
});

const kinds = (ms: Move[]) => ms.map((m) => m.kind);
const noFaces = (ms: Move[]) => {
  const json = JSON.stringify(ms);
  for (const k of ["rank", "suit", "value", "hearts", "clubs", "spades", "diamonds"]) expect(json).not.toContain(k);
};

describe("diffMoves: nothing moved", () => {
  it("returns [] for identical payloads, missing prev, or a lobby state", () => {
    expect(diffMoves(st(), st(), "me")).toEqual([]);
    expect(diffMoves(null, st(), "me")).toEqual([]);
    expect(diffMoves(st(), st({ status: "waiting", me: [], op: [], pile: [] }), "me")).toEqual([]);
  });

  it("the valid elimination's second (unchanged) emit is a no-op", () => {
    const before = st();
    const first = st({ me: [down("m0"), null, down("m2"), down("m3")], pile: [face("p0", "9"), face("m1", "9")] });
    const second = { ...first, lastAction: { type: "elimination", playerId: "me" } };
    expect(kinds(diffMoves(before, first, "me"))).toEqual(["eliminate"]);
    expect(diffMoves(first, second, "me")).toEqual([]);
  });

  it("a reconnect that rebinds player ids, cards in the same slots, is a no-op", () => {
    const before = st({ drawn: face("d1"), drawnBy: "me" });
    const after = st({ ids: ["me-2", "op-2"], drawn: face("d1"), drawnBy: "me-2" });
    expect(diffMoves(before, after, "me-2")).toEqual([]);
    // an opponent holding a hidden card while ids change: no fake draw either
    expect(diffMoves(st({ drawnBy: "op" }), st({ ids: ["me", "op-2"], drawnBy: "op-2" }), "me")).toEqual([]);
  });

  it("the round ending (hands turned face up, same ids) is a no-op", () => {
    const ended = st({ status: "ended", me: ["m0", "m1", "m2", "m3"].map((id) => face(id)), op: ["o0", "o1", "o2", "o3"].map((id) => face(id)) });
    expect(diffMoves(st(), ended, "me")).toEqual([]);
  });
});

describe("diffMoves: deal", () => {
  const lobby = st({ status: "waiting", me: [], op: [], pile: [] });
  it("waiting -> playing deals every slot from the deck, in round-robin order", () => {
    const ms = diffMoves(lobby, st({ pile: [] }), "me");
    expect(ms).toHaveLength(8);
    expect(ms.every((m) => m.kind === "deal" && m.from === "deck" && !m.faceUpForMe)).toBe(true);
    expect(ms.slice(0, 2).map((m) => m.to)).toEqual([{ seat: 0, slot: 0 }, { seat: 1, slot: 0 }]);
    expect(ms.map((m) => (m.kind === "deal" ? m.order : -1))).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  });

  it("a fresh deal after the round ended (new ids) deals, it does not vanish", () => {
    const ended = st({ status: "ended" });
    const next = st({ me: ["n0", "n1", "n2", "n3"].map(down), op: ["q0", "q1", "q2", "q3"].map(down), pile: [] });
    expect(kinds(diffMoves(ended, next, "me"))).toEqual(Array(8).fill("deal"));
    // and with the lobby in between
    expect(kinds(diffMoves(lobby, next, "me"))).toEqual(Array(8).fill("deal"));
  });

  it("every hand id new without a status change is a deal too", () => {
    const next = st({ me: ["n0", "n1", "n2", "n3"].map(down), op: ["q0", "q1", "q2", "q3"].map(down), pile: [] });
    expect(kinds(diffMoves(st(), next, "me"))).toEqual(Array(8).fill("deal"));
  });
});

describe("diffMoves: draw, discard, replace", () => {
  it("my draw: deck to my hold, face down at the origin", () => {
    const ms = diffMoves(st(), st({ drawn: face("d1", "K", "spades"), drawnBy: "me" }), "me");
    expect(ms).toEqual([{ kind: "draw", cardId: "d1", from: "deck", to: { hold: 0 }, faceUpForMe: false, actorSeat: 0 }]);
    noFaces(ms);
  });

  it("an opponent's draw, seen by me: no card id, face down", () => {
    const ms = diffMoves(st(), st({ drawnBy: "op" }), "me");
    expect(ms).toEqual([{ kind: "draw", cardId: null, from: "deck", to: { hold: 1 }, faceUpForMe: false, actorSeat: 1 }]);
  });

  it("my discard of the drawn card: hold to pile, face up for me", () => {
    const before = st({ drawn: face("d1"), drawnBy: "me" });
    const after = st({ pile: [face("p0"), face("d1")] });
    expect(diffMoves(before, after, "me")).toEqual([
      { kind: "discard", cardId: "d1", from: { hold: 0 }, to: "pile", faceUpForMe: true, actorSeat: 0 },
    ]);
  });

  it("an opponent's discard: their hidden hold to the pile, face down for me", () => {
    const after = st({ pile: [face("p0"), face("d1")] });
    expect(diffMoves(st({ drawnBy: "op" }), after, "me")).toEqual([
      { kind: "discard", cardId: "d1", from: { hold: 1 }, to: "pile", faceUpForMe: false, actorSeat: 1 },
    ]);
  });

  it("my replace: two legs, out (slot to pile) then in (hold to slot)", () => {
    const before = st({ drawn: face("d1"), drawnBy: "me" });
    const after = st({ me: [down("m0"), down("d1"), down("m2"), down("m3")], pile: [face("p0"), face("m1")] });
    const ms = diffMoves(before, after, "me");
    expect(ms).toEqual([
      { kind: "replace", leg: "out", cardId: "m1", from: { seat: 0, slot: 1 }, to: "pile", faceUpForMe: false, actorSeat: 0 },
      { kind: "replace", leg: "in", cardId: "d1", from: { hold: 0 }, to: { seat: 0, slot: 1 }, faceUpForMe: true, actorSeat: 0 },
    ]);
  });

  it("my replace of a face-up starting card shows its face in flight", () => {
    const before = st({ me: [down("m0"), down("m1"), face("m2", "4", "hearts"), down("m3")], drawn: face("d1"), drawnBy: "me" });
    const after = st({ me: [down("m0"), down("m1"), down("d1"), down("m3")], pile: [face("p0"), face("m2", "4", "hearts")] });
    const out = diffMoves(before, after, "me").find((m) => m.kind === "replace" && m.leg === "out");
    expect(out?.faceUpForMe).toBe(true);
  });

  it("an opponent's replace, seen by me: both legs, both face down", () => {
    const after = st({ op: [down("o0"), down("o1"), down("x9"), down("o3")], pile: [face("p0"), face("o2")] });
    const ms = diffMoves(st({ drawnBy: "op" }), after, "me");
    expect(ms).toEqual([
      { kind: "replace", leg: "out", cardId: "o2", from: { seat: 1, slot: 2 }, to: "pile", faceUpForMe: false, actorSeat: 1 },
      { kind: "replace", leg: "in", cardId: "x9", from: { hold: 1 }, to: { seat: 1, slot: 2 }, faceUpForMe: false, actorSeat: 1 },
    ]);
  });
});

describe("diffMoves: eliminate, transfer, penalty, swap", () => {
  it("eliminating an opponent's card: slot to pile, face down for me", () => {
    const after = st({
      op: [down("o0"), null, down("o2"), down("o3")],
      pile: [face("p0", "9"), face("o1", "9")],
      lastAction: { type: "elimination", playerId: "me" },
    });
    expect(diffMoves(st(), after, "me")).toEqual([
      { kind: "eliminate", cardId: "o1", from: { seat: 1, slot: 1 }, to: "pile", faceUpForMe: false, actorSeat: 0 },
    ]);
  });

  it("the eliminator's give: one card to the emptied slot is a transfer", () => {
    const before = st({ op: [down("o0"), null, down("o2"), down("o3")] });
    const after = st({ me: [down("m0"), down("m1"), null, down("m3")], op: [down("o0"), down("m2"), down("o2"), down("o3")] });
    expect(diffMoves(before, after, "me")).toEqual([
      { kind: "transfer", cardId: "m2", from: { seat: 0, slot: 2 }, to: { seat: 1, slot: 1 }, faceUpForMe: false, actorSeat: 0 },
    ]);
  });

  it("a penalty: deck to a new slot past the old hand, labelled from the hint", () => {
    const after = st({ op: ["o0", "o1", "o2", "o3", "pen"].map(down) });
    const ms = diffMoves(st(), after, "me", { penalties: [{ playerId: "op", cardId: "pen" }] });
    expect(ms).toEqual([{ kind: "penalty", cardId: "pen", from: "deck", to: { seat: 1, slot: 4 }, faceUpForMe: false, actorSeat: 1 }]);
    // without the hint the diff alone still finds it
    expect(kinds(diffMoves(st(), after, "me"))).toEqual(["penalty"]);
  });

  it("a penalty to a player holding a hidden drawn card is still a penalty, not a replace", () => {
    const after = st({ op: ["o0", "o1", "o2", "o3", "pen"].map(down), drawnBy: "op" });
    expect(kinds(diffMoves(st({ drawnBy: "op" }), after, "me"))).toEqual(["penalty"]);
  });

  it("a Queen swap: two legs, actor from the hint", () => {
    const after = st({ me: [down("o3"), down("m1"), down("m2"), down("m3")], op: [down("o0"), down("o1"), down("o2"), down("m0")] });
    const hint = { powerUserId: "op", power: "Q", card1PlayerId: "me", card1Index: 0, card2PlayerId: "op", card2Index: 3 };
    const ms = diffMoves(st(), after, "me", { swaps: [hint] });
    expect(ms).toEqual([
      { kind: "swap", cardId: "o3", from: { seat: 1, slot: 3 }, to: { seat: 0, slot: 0 }, faceUpForMe: false, actorSeat: 1 },
      { kind: "swap", cardId: "m0", from: { seat: 0, slot: 0 }, to: { seat: 1, slot: 3 }, faceUpForMe: false, actorSeat: 1 },
    ]);
    // without the hint: same moves, no actor
    expect(diffMoves(st(), after, "me").map((m) => [m.kind, m.cardId, m.actorSeat])).toEqual([
      ["swap", "o3", undefined],
      ["swap", "m0", undefined],
    ]);
  });

  it("a swap within one hand", () => {
    const after = st({ op: [down("o2"), down("o1"), down("o0"), down("o3")] });
    expect(kinds(diffMoves(st(), after, "me"))).toEqual(["swap", "swap"]);
  });
});

describe("diffMoves: reshuffle", () => {
  it("the pile shrinking to its top card with a draw is a reshuffle then a draw", () => {
    const before = st({ pile: [face("p0"), face("p1"), face("p2")] });
    const after = st({ pile: [face("p2")], drawn: face("fresh"), drawnBy: "me" });
    const ms = diffMoves(before, after, "me");
    expect(ms[0]).toEqual({ kind: "reshuffle", cardId: null, from: "pile", to: "deck", count: 2, faceUpForMe: false });
    expect(ms[1]).toMatchObject({ kind: "draw", cardId: "fresh", to: { hold: 0 } });
    expect(ms).toHaveLength(2);
  });

  it("seen by an opponent: reshuffle then a hidden draw", () => {
    const before = st({ pile: [face("p0"), face("p1")] });
    const after = st({ pile: [face("p1")], drawnBy: "op" });
    expect(diffMoves(before, after, "me").map((m) => [m.kind, m.cardId])).toEqual([
      ["reshuffle", null],
      ["draw", null],
    ]);
  });
});

describe("diffMoves: hidden information", () => {
  it("no move ever carries a rank, suit or value", () => {
    const before = st({
      me: [face("m0", "K", "hearts"), face("m1", "Q", "spades"), face("m2", "4", "diamonds"), face("m3", "7", "clubs")],
      drawn: face("d1", "J", "hearts"),
      drawnBy: "me",
      pile: [face("p0", "9", "hearts"), face("p1", "2", "spades")],
    });
    const after = st({
      me: [down("m0"), down("d1"), down("m2"), down("m3")],
      op: ["o1", "o0", "o2", "o3", "pen"].map(down),
      pile: [face("p1", "2", "spades"), face("m1", "Q", "spades")],
    });
    const ms = diffMoves(before, after, "me");
    expect(ms.length).toBeGreaterThan(0);
    noFaces(ms);
  });

  it("opponents' cards always fly face down; only my face-up cards show a face", () => {
    const before = st({ me: [face("m0", "3", "hearts"), down("m1"), down("m2"), down("m3")] });
    const after = st({ me: [down("o0"), down("m1"), down("m2"), down("m3")], op: [down("m0"), down("o1"), down("o2"), down("o3")] });
    const ms = diffMoves(before, after, "me");
    expect(ms.find((m) => m.cardId === "m0")?.faceUpForMe).toBe(true);
    expect(ms.find((m) => m.cardId === "o0")?.faceUpForMe).toBe(false);
  });
});
