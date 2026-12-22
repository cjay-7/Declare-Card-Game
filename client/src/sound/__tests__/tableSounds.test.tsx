// The table's sounds: your turn, the last-5-seconds tick, win/lose (each at most once per
// event, StrictMode included) and the move sounds (two-legged moves once, deal ticks spaced).
import { StrictMode } from "react";
import type { ReactNode } from "react";
import { renderHook } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("../sfx", async (orig) => ({ ...(await orig<typeof import("../sfx")>()), playSfx: vi.fn() }));

import { playSfx } from "../sfx";
import { DEAL_GAP_S, createMoveSoundPlayer, useTableSounds } from "../tableSounds";
import type { TableSoundsInput } from "../tableSounds";
import type { Move } from "../../motion/types";
import type { TurnTimerInfo } from "../../models/Game";

const strict = ({ children }: { children: ReactNode }) => <StrictMode>{children}</StrictMode>;
const calls = (name: string) => vi.mocked(playSfx).mock.calls.filter(([n]) => n === name).length;

const base: TableSoundsInput = { playing: true, isMyTurn: false, myId: "me", timer: null, iWon: null, ended: false };
const timer = (playerId: string, remainingMs: number): TurnTimerInfo => ({
  phase: "draw" as TurnTimerInfo["phase"],
  playerId,
  durationMs: 30000,
  remainingMs,
});

function mount(initial: TableSoundsInput) {
  return renderHook((p: TableSoundsInput) => useTableSounds(p), { initialProps: initial, wrapper: strict });
}

beforeEach(() => {
  vi.mocked(playSfx).mockClear();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("yourTurn", () => {
  it("plays once when the turn passes to me, never again on re-renders", () => {
    const h = mount(base);
    expect(calls("yourTurn")).toBe(0);
    h.rerender({ ...base, isMyTurn: true });
    expect(calls("yourTurn")).toBe(1);
    h.rerender({ ...base, isMyTurn: true, timer: timer("me", 29000) });
    h.rerender({ ...base, isMyTurn: true, timer: timer("me", 28000) });
    expect(calls("yourTurn")).toBe(1);
    h.rerender({ ...base, isMyTurn: false });
    h.rerender({ ...base, isMyTurn: true });
    expect(calls("yourTurn")).toBe(2);
  });

  it("is silent while the round is not being played", () => {
    const h = mount({ ...base, playing: false, isMyTurn: true });
    h.rerender({ ...base, playing: false, isMyTurn: true });
    expect(calls("yourTurn")).toBe(0);
  });
});

describe("tick", () => {
  it("ticks once a second in the last 5 seconds of my clock (5, 4, 3, 2, 1)", () => {
    vi.useFakeTimers();
    mount({ ...base, isMyTurn: true, timer: timer("me", 8000) });
    vi.advanceTimersByTime(2900);
    expect(calls("tick")).toBe(0);
    vi.advanceTimersByTime(300); // 4.8s left: second 5
    expect(calls("tick")).toBe(1);
    vi.advanceTimersByTime(5000);
    expect(calls("tick")).toBe(5);
    vi.advanceTimersByTime(3000);
    expect(calls("tick")).toBe(5);
  });

  it("a fresh timer object from the server does not repeat a second", () => {
    vi.useFakeTimers();
    const h = mount({ ...base, isMyTurn: true, timer: timer("me", 4500) });
    expect(calls("tick")).toBe(1); // 5
    vi.advanceTimersByTime(600); // 3.9s left: 4
    expect(calls("tick")).toBe(2);
    h.rerender({ ...base, isMyTurn: true, timer: timer("me", 3800) });
    expect(calls("tick")).toBe(2);
    vi.advanceTimersByTime(900); // 2.9s left: 3
    expect(calls("tick")).toBe(3);
  });

  it("never ticks on someone else's clock", () => {
    vi.useFakeTimers();
    mount({ ...base, isMyTurn: false, timer: timer("op1", 5000) });
    vi.advanceTimersByTime(6000);
    expect(calls("tick")).toBe(0);
  });
});

describe("win / lose", () => {
  it("plays win once, when the winners are known", () => {
    const h = mount(base);
    h.rerender({ ...base, playing: false, ended: true, iWon: null });
    expect(calls("win") + calls("lose")).toBe(0);
    h.rerender({ ...base, playing: false, ended: true, iWon: true });
    h.rerender({ ...base, playing: false, ended: true, iWon: true });
    expect(calls("win")).toBe(1);
    expect(calls("lose")).toBe(0);
  });

  it("plays lose once per round, and again after the next round", () => {
    const h = mount({ ...base, playing: false, ended: true, iWon: false });
    h.rerender({ ...base, playing: false, ended: true, iWon: false });
    expect(calls("lose")).toBe(1);
    h.rerender({ ...base, playing: true, ended: false });
    h.rerender({ ...base, playing: false, ended: true, iWon: false });
    expect(calls("lose")).toBe(2);
  });
});

describe("move sounds", () => {
  const swap = (cardId: string): Move => ({ kind: "swap", cardId, from: { seat: 0, slot: 0 }, to: { seat: 1, slot: 0 }, faceUpForMe: false });
  const deal = (i: number): Move => ({ kind: "deal", cardId: `c${i}`, from: "deck", to: { seat: 0, slot: i }, faceUpForMe: false, order: i });

  it("a swap's two legs sound once per batch", () => {
    const play = vi.fn();
    const onFlight = createMoveSoundPlayer(play, () => 0);
    onFlight(swap("a"), { key: "4:0" });
    onFlight(swap("b"), { key: "4:1" });
    expect(play).toHaveBeenCalledTimes(1);
    expect(play).toHaveBeenCalledWith("swap");
    onFlight(swap("a"), { key: "5:0" });
    expect(play).toHaveBeenCalledTimes(2);
  });

  it("deal ticks are spaced at least DEAL_GAP_S apart on the audio clock", () => {
    const play = vi.fn();
    const now = 1000;
    const onFlight = createMoveSoundPlayer(play, () => now);
    for (let i = 0; i < 4; i++) onFlight(deal(i), { key: `1:${i}` });
    const ats = play.mock.calls.map(([, o]) => (o as { at?: number } | undefined)?.at ?? 0);
    expect(play.mock.calls.every(([n]) => n === "deal")).toBe(true);
    for (let i = 1; i < ats.length; i++) expect(ats[i] - ats[i - 1]).toBeGreaterThanOrEqual(DEAL_GAP_S - 1e-9);
  });
});
