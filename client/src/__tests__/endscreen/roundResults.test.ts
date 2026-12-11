/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect } from "vitest";
import { computeRoundResults, cardPoints } from "../../utils/roundResults";

const c = (rank: string, suit: string, value: number) =>
  ({ id: rank + suit, rank, suit, value, isRevealed: false }) as any;

describe("cardPoints", () => {
  it("scores red kings 0, black kings 13, eliminated 0", () => {
    expect(cardPoints(c("K", "hearts", 13))).toBe(0);
    expect(cardPoints(c("K", "diamonds", 13))).toBe(0);
    expect(cardPoints(c("K", "spades", 13))).toBe(13);
    expect(cardPoints(c("K", "clubs", 13))).toBe(13);
    expect(cardPoints(null)).toBe(0);
    expect(cardPoints(c("Q", "clubs", 12))).toBe(12);
  });
});

describe("computeRoundResults", () => {
  const players = [
    { id: "a", name: "A", hand: [c("2", "hearts", 2), null, c("K", "hearts", 13), c("A", "spades", 1)], roundScore: 3, roundPoints: 9, cumulativeScore: 9, isWinner: true },
    { id: "b", name: "B", hand: [c("K", "spades", 13), c("4", "clubs", 4)], roundScore: 17, roundPoints: -17, cumulativeScore: -5 },
    { id: "c", name: "C", hand: [c("5", "clubs", 5)], roundScore: 5, roundPoints: -5, cumulativeScore: 2 },
  ];

  it("sums hands, derives previous totals and sorts by cumulative score", () => {
    const r = computeRoundResults(players as any, "a", ["a"]);
    expect(r.players.map((p) => p.id)).toEqual(["a", "c", "b"]);
    const a = r.players[0];
    expect(a.handTotal).toBe(3);
    expect(a.previousScore).toBe(0);
    expect(a.cards.map((x) => x.points)).toEqual([2, 0, 0, 1]);
    expect(a.cards[1].eliminated).toBe(true);
    expect(r.lowestRoundScore).toBe(3);
  });

  it("flags a valid declaration (no penalty)", () => {
    const r = computeRoundResults(players as any, "a", ["a"]);
    expect(r.declarerId).toBe("a");
    expect(r.declarationValid).toBe(true);
  });

  it("detects the +20 penalty for a wrong declaration", () => {
    const wrong = players.map((p) => (p.id === "c" ? { ...p, roundScore: 25 } : p));
    const r = computeRoundResults(wrong as any, "c", ["a"]);
    const cRes = r.players.find((p) => p.id === "c")!;
    expect(cRes.handTotal).toBe(5);
    expect(cRes.penalty).toBe(20);
    expect(r.declarationValid).toBe(false);
  });

  it("falls back to isWinner flags when the event has not arrived", () => {
    const r = computeRoundResults(players as any, "a", []);
    expect(r.winnerIds).toEqual(["a"]);
  });

  it("handles no winner and no declarer", () => {
    const none = players.map((p) => ({ ...p, isWinner: false }));
    const r = computeRoundResults(none as any, null, []);
    expect(r.winnerIds).toEqual([]);
    expect(r.declarerId).toBeNull();
    expect(r.declarationValid).toBeNull();
  });
});
