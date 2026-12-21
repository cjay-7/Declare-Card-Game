import { describe, it, expect, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { coachHint, hintsDefaultOn, useCoachHints, AUTO_HINT_ROUNDS, type CoachInput } from "../coachHint";

const base: CoachInput = {
  isMyTurn: false,
  firstCardDrawn: true,
  hasDrawnCard: false,
  activePower: null,
  usingPower: false,
  topDiscardRank: null,
  eliminationOpen: false,
  canDeclare: false,
  turnPlayerName: "Maya",
};

describe("coachHint", () => {
  it("asks everyone to remember their face-up cards before the first draw", () => {
    expect(coachHint({ ...base, firstCardDrawn: false })?.text).toMatch(/Remember your 2 face-up cards: they hide/);
    expect(coachHint({ ...base, firstCardDrawn: false, isMyTurn: true })?.text).toMatch(/then tap the deck/);
  });

  it("tells me to draw (and when Declare is allowed) at the start of my turn", () => {
    expect(coachHint({ ...base, isMyTurn: true })?.text).toBe("Your turn: tap the deck to draw a card");
    expect(coachHint({ ...base, isMyTurn: true, canDeclare: true })?.text).toMatch(/or Declare if you're lowest/);
  });

  it("stays out of the way mid-turn, where the step hint already speaks", () => {
    expect(coachHint({ ...base, isMyTurn: true, hasDrawnCard: true })).toBeNull();
    expect(coachHint({ ...base, isMyTurn: true, activePower: "9", usingPower: true })).toBeNull();
  });

  it("explains Use / Skip when my discard has a power", () => {
    expect(coachHint({ ...base, isMyTurn: true, activePower: "Q" })?.text).toBe("Your Queen has a power: tap Use, or Skip");
  });

  it("explains the red cross with the top card's rank while an elimination is open", () => {
    const h = coachHint({ ...base, eliminationOpen: true, topDiscardRank: "7" });
    expect(h?.text).toBe("Have a 7? Tap the red cross on it. Wrong card = penalty");
    expect(h?.icon).toBe("cross");
  });

  it("never depends on what is in my hand (the input has no hand at all)", () => {
    // Same input, same text: a hint can't reveal whether the player holds a match.
    const a = coachHint({ ...base, eliminationOpen: true, topDiscardRank: "K" });
    const b = coachHint({ ...base, eliminationOpen: true, topDiscardRank: "K" });
    expect(a).toEqual(b);
  });

  it("on my turn, drawing wins over the open elimination", () => {
    expect(coachHint({ ...base, isMyTurn: true, eliminationOpen: true, topDiscardRank: "7" })?.text).toMatch(/^Your turn/);
  });

  it("names whose turn it is otherwise", () => {
    expect(coachHint(base)?.text).toBe("Maya's turn (gold glow). Lowest total wins");
    expect(coachHint({ ...base, turnPlayerName: null })).toBeNull();
  });
});

describe("hint on/off", () => {
  beforeEach(() => localStorage.clear());

  it("is on for new players and off after the first few rounds", () => {
    expect(hintsDefaultOn()).toBe(true);
    localStorage.setItem("declare.roundsPlayed", String(AUTO_HINT_ROUNDS));
    expect(hintsDefaultOn()).toBe(false);
  });

  it("an explicit menu choice wins over the round count", () => {
    localStorage.setItem("declare.roundsPlayed", "10");
    localStorage.setItem("declare.hints", "on");
    expect(hintsDefaultOn()).toBe(true);
  });

  it("counts finished rounds and fades out at the next round", () => {
    localStorage.setItem("declare.roundsPlayed", String(AUTO_HINT_ROUNDS - 1));
    const { result, rerender } = renderHook(({ ended }) => useCoachHints(ended), { initialProps: { ended: false } });
    expect(result.current[0]).toBe(true);
    rerender({ ended: true });
    expect(localStorage.getItem("declare.roundsPlayed")).toBe(String(AUTO_HINT_ROUNDS));
    rerender({ ended: false });
    expect(result.current[0]).toBe(false);
  });

  it("the switch saves the choice", () => {
    const { result } = renderHook(() => useCoachHints(false));
    act(() => result.current[1](false));
    expect(result.current[0]).toBe(false);
    expect(localStorage.getItem("declare.hints")).toBe("off");
  });
});
