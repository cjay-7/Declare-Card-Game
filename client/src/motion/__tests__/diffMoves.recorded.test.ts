// diffMoves against a REAL server session (scripts/motion-check/record.mjs): one observer's
// game-state-update stream (3 players, local test server) replayed in order. Each recorded step
// carries the moves it should produce, derived from the server's own truth, not from diffMoves.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { diffMoves, type DiffState } from "../diffMoves";
import type { Move, MoveHints, PenaltyHint, SwapHint } from "../types";

interface Ev {
  type: string;
  payload?: any;
  name?: string;
  expect?: any[][] | null;
}
const fixture = JSON.parse(readFileSync(resolve(__dirname, "../../../../scripts/motion-check/fixtures/session.json"), "utf8")) as {
  meta: { observerId: string };
  events: Ev[];
};
const observer = fixture.meta.observerId;

interface Update {
  step: string;
  expect: any[] | undefined;
  moves: Move[];
  prev: DiffState;
  next: DiffState;
}

/** Replay exactly as GameContext does: hints = events received since the previous update. */
function replay(): { updates: Update[]; stepExpect: Map<string, any[][] | null> } {
  const updates: Update[] = [];
  const stepExpect = new Map<string, any[][] | null>();
  let prev: DiffState | null = null;
  let step = "(before)";
  let idx = 0;
  let hints: MoveHints = {};
  for (const e of fixture.events) {
    if (e.type === "mark") {
      step = e.name!;
      idx = 0;
      stepExpect.set(step, e.expect ?? null);
    } else if (e.type === "power-swap-completed") {
      const d = e.payload.swapDetails;
      const h: SwapHint = {
        powerUserId: e.payload.powerUserId,
        power: e.payload.power,
        card1PlayerId: d.card1PlayerId,
        card1Index: d.card1Index,
        card2PlayerId: d.card2PlayerId,
        card2Index: d.card2Index,
      };
      hints = { ...hints, swaps: [...(hints.swaps ?? []), h] };
    } else if (e.type === "penalty-card") {
      const h: PenaltyHint = { playerId: e.payload.playerId, cardId: e.payload.penaltyCard?.id };
      hints = { ...hints, penalties: [...(hints.penalties ?? []), h] };
    } else if (e.type === "state") {
      const next = e.payload as DiffState;
      const exp = stepExpect.get(step);
      const moves = diffMoves(prev, next, observer, hints);
      updates.push({ step, expect: exp ? exp[idx] : undefined, moves, prev: prev as DiffState, next });
      idx++;
      prev = next;
      hints = {};
    }
  }
  return { updates, stepExpect };
}

const { updates, stepExpect } = replay();
const stepNames = [...stepExpect.keys()];
/** Steps are numbered in the fixture ("03 A draws"): look one up by its text, with or without the number. */
const full = (name: string) => {
  const hit = stepNames.filter((n) => n === name || n.replace(/^\d+ /, "") === name);
  if (hit.length !== 1) throw new Error(`step "${name}" matched ${hit.length}`);
  return hit[0];
};
const byStep = (name: string) => updates.filter((u) => u.step === full(name));

describe("diffMoves on a recorded server session", () => {
  it("the recording covers every scripted step", () => {
    expect(updates.length).toBeGreaterThan(30);
    for (const n of [
      "start-game: deal",
      "A discards the drawn card",
      "B draws (observer never sees the card)",
      "B eliminates wrongly: penalty card (opponent)",
      "A eliminates wrongly: penalty card (observer)",
      "C confirms: A[1] <-> B swap",
      "A draws from an empty deck: pile reshuffles into it",
    ])
      expect(() => full(n)).not.toThrow();
    expect(stepNames.some((n) => n.includes("B drops and reconnects"))).toBe(true);
  });

  for (const name of stepNames) {
    const exp = stepExpect.get(name);
    it(`step: ${name}`, () => {
      const ups = byStep(name);
      if (exp === null) {
        // lobby joins, reconnect: nothing moves, however many updates arrive
        for (const u of ups) expect(u.moves).toEqual([]);
        return;
      }
      expect(ups.length).toBe(exp!.length);
      ups.forEach((u, i) => {
        expect(u.moves, `update ${i + 1}`).toHaveLength(exp![i].length);
        // the two legs of a swap have no defined order between them; everything else does
        const unordered = exp![i].length > 0 && exp![i].every((m: any) => m.kind === "swap");
        const byId = (a: any, b: any) => String(a.cardId).localeCompare(String(b.cardId));
        expect(unordered ? [...u.moves].sort(byId) : u.moves).toMatchObject(unordered ? [...exp![i]].sort(byId) : exp![i]);
      });
    });
  }

  it("deal on start: 12 deals, slot-major, no pile deal (the pile is empty at the start)", () => {
    const [u] = byStep("start-game: deal");
    expect(u.moves).toHaveLength(12);
    expect(u.moves.every((m) => m.kind === "deal" && m.from === "deck")).toBe(true);
    expect(u.moves.map((m) => (m as any).order)).toEqual([...Array(12).keys()]);
    expect(u.moves.slice(0, 3).map((m) => (m as any).to)).toEqual([
      { seat: 0, slot: 0 },
      { seat: 1, slot: 0 },
      { seat: 2, slot: 0 },
    ]);
  });

  it("the duplicate elimination emit produces nothing (both eliminations)", () => {
    for (const n of [
      "B eliminates its matching card (valid; the server emits twice)",
      "A eliminates B's matching card (valid, opponent's card; the server emits twice)",
    ]) {
      const ups = byStep(n);
      expect(ups.map((u) => u.moves.length)).toEqual([1, 0]);
      expect(ups[0].moves[0].kind).toBe("eliminate");
      expect(ups[1].next.lastAction?.type).toBe("elimination");
    }
  });

  it("the reconnect changed B's seat id and produced no moves, even while B held a hidden card", () => {
    const ups = updates.filter((u) => u.step === stepNames.find((n) => n.includes("B drops and reconnects"))!);
    expect(ups.length).toBeGreaterThan(0);
    const before = byStep("B draws (again, after the reshuffle)").at(-1)!.next;
    expect(before.drawnCardPlayer).toBe(before.players![1].id);
    const last = ups.at(-1)!.next;
    expect(last.players![1].id).not.toBe(before.players![1].id);
    expect(last.drawnCardPlayer).toBe(last.players![1].id);
    for (const u of ups) expect(u.moves).toEqual([]);
  });

  it("reshuffle: one reshuffle for the pile cards the observer saw, labelled before the draw", () => {
    const [u] = byStep("A draws from an empty deck: pile reshuffles into it");
    expect(u.moves.map((m) => m.kind)).toEqual(["reshuffle", "draw"]);
    const r = u.moves[0] as Extract<Move, { kind: "reshuffle" }>;
    expect(r.count).toBe(u.prev.discardPile!.length - 1);
    expect(r.cardId).toBeNull();
  });

  it("an unseen card is only ever labelled penalty for a real penalty, and pile-to-slot never invents a move", () => {
    const penalties = updates.flatMap((u) => u.moves.filter((m) => m.kind === "penalty").map((m) => ({ step: u.step, m })));
    expect(penalties.map((p) => p.step.replace(/^\d+ /, ""))).toEqual([
      "B eliminates wrongly: penalty card (opponent)",
      "A eliminates wrongly: penalty card (observer)",
    ]);
    // each penalty lands in a brand-new slot (the server appends), never an existing one
    for (const u of updates)
      for (const m of u.moves)
        if (m.kind === "penalty") {
          const to = m.to as { seat: number; slot: number };
          expect(to.slot).toBeGreaterThanOrEqual(u.prev.players![to.seat].hand!.length);
        }
  });

  it("swaps come in pairs, labelled with the power user, and the cards trade slots", () => {
    const swapUps = updates.filter((u) => u.moves.some((m) => m.kind === "swap"));
    expect(swapUps.map((u) => u.moves.length)).toEqual([2, 2, 2]);
    for (const u of swapUps) {
      const [a, b] = u.moves as Extract<Move, { kind: "swap" }>[];
      expect(a.to).toEqual(b.from);
      expect(b.to).toEqual(a.from);
      expect(a.actorSeat).toBe(b.actorSeat);
      expect(a.actorSeat).toBeDefined();
    }
  });

  it("faceUpForMe is false for everything the observer cannot see", () => {
    for (const u of updates)
      for (const m of u.moves) {
        if (m.faceUpForMe) {
          // the only face-up origin in this session is the observer's own drawn card
          expect(["discard", "replace"]).toContain(m.kind);
          expect(u.prev.drawnCard?.id).toBe(m.cardId);
        }
      }
    // every opponent move is face down
    for (const u of updates)
      for (const m of u.moves) if (m.actorSeat !== undefined && m.actorSeat !== 0) expect(m.faceUpForMe).toBe(false);
  });

  it("no Move carries a rank, suit or value", () => {
    for (const u of updates)
      for (const m of u.moves) {
        for (const k of ["rank", "suit", "value", "isRevealed"]) expect(m).not.toHaveProperty(k);
      }
    const json = JSON.stringify(updates.map((u) => u.moves));
    expect(json).not.toMatch(/"(rank|suit|value)"|hearts|diamonds|clubs|spades/);
  });

  it("every move has a card id except an opponent's draw and a reshuffle", () => {
    for (const u of updates)
      for (const m of u.moves)
        if (m.cardId === null) expect(["draw", "reshuffle"]).toContain(m.kind);
  });
});
