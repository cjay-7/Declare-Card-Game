/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { SRC_DIR } from "../design/scan";
const read = (rel: string) => readFileSync(join(SRC_DIR, rel), "utf8");

const confirmSwap = vi.fn();
const cancelSwap = vi.fn();
const ctx: any = { kingPowerReveal: null, handleConfirmKingPowerSwap: confirmSwap, handleCancelKingPowerSwap: cancelSwap };
vi.mock("../../contexts/GameContext", () => ({ useGameContext: () => ctx }));
vi.mock("../../components/Card", () => ({ default: () => <span data-testid="card" /> }));

import KingPowerNotification from "../../components/KingPowerNotification";

const reveal = (showConfirmation = true) => ({
  powerUserId: "me",
  powerUserName: "Alice",
  card1: { card: { id: "a", rank: "2", suit: "hearts", value: 2, isRevealed: true }, playerId: "me", playerName: "Alice", cardIndex: 0 },
  card2: { card: { id: "b", rank: "9", suit: "spades", value: 9, isRevealed: true }, playerId: "op", playerName: "Bob", cardIndex: 1 },
  showConfirmation,
  message: "Swap these two cards?",
});

function Harness() {
  return (
    <>
      <button>before</button>
      <KingPowerNotification />
      <button>after</button>
    </>
  );
}

beforeEach(() => {
  vi.useFakeTimers();
  confirmSwap.mockClear();
  cancelSwap.mockClear();
  ctx.kingPowerReveal = reveal();
});
afterEach(() => vi.useRealTimers());

describe("KingPowerNotification dialog", () => {
  it("is a modal dialog labelled by its title", () => {
    render(<Harness />);
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveAttribute("aria-modal", "true");
    const labelId = dialog.getAttribute("aria-labelledby");
    expect(labelId).toBeTruthy();
    expect(document.getElementById(labelId!)?.textContent).toMatch(/King power/i);
    expect(screen.getByRole("dialog", { name: /King power/i })).toBe(dialog);
  });

  it("moves initial focus to Confirm", () => {
    render(<Harness />);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: /Confirm Swap/ }));
  });

  it("traps Tab and Shift+Tab inside the dialog", () => {
    render(<Harness />);
    const confirm = screen.getByRole("button", { name: /Confirm Swap/ });
    const cancel = screen.getByRole("button", { name: /Cancel/ });
    expect(document.activeElement).toBe(confirm);
    cancel.focus();
    fireEvent.keyDown(document, { key: "Tab" });
    expect(document.activeElement).toBe(confirm);
    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(cancel);
  });

  it("Escape cancels with the same handler as the Cancel button", () => {
    render(<Harness />);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(cancelSwap).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: /Cancel/ }));
    expect(cancelSwap).toHaveBeenCalledTimes(2);
  });

  it("returns focus to the previously focused element on close", () => {
    ctx.kingPowerReveal = null;
    const { rerender } = render(<Harness />);
    const before = screen.getByRole("button", { name: "before" });
    before.focus();
    ctx.kingPowerReveal = reveal();
    rerender(<Harness />);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: /Confirm Swap/ }));
    ctx.kingPowerReveal = null;
    rerender(<Harness />);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(before);
  });

  it("shows real seconds, not milliseconds, and counts down", () => {
    render(<Harness />);
    const text = () => screen.getByText(/Auto-cancels in/).textContent ?? "";
    const n0 = Number(/(\d+)/.exec(text())![1]);
    expect(n0).toBeLessThanOrEqual(60);
    expect(n0).toBeGreaterThan(0);
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(Number(/(\d+)/.exec(text())![1])).toBe(n0 - 2);
  });

  it("auto-cancels when the countdown ends", () => {
    render(<Harness />);
    const n0 = Number(/(\d+)/.exec(screen.getByText(/Auto-cancels in/).textContent ?? "")![1]);
    act(() => {
      vi.advanceTimersByTime(n0 * 1000 + 1000);
    });
    expect(cancelSwap).toHaveBeenCalled();
  });

  it("counts down from the server's power clock, not a fresh 30 s", () => {
    ctx.gameState = { turnTimer: { phase: "power", playerId: "me", durationMs: 30000, remainingMs: 12400 } };
    render(<Harness />);
    const text = () => screen.getByText(/Auto-cancels in/).textContent ?? "";
    expect(text()).toMatch(/13 seconds/);
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(text()).toMatch(/10 seconds/);
    // The server ends the power (and closes the dialog); the client does not race it with a cancel
    act(() => {
      vi.advanceTimersByTime(15000);
    });
    expect(cancelSwap).not.toHaveBeenCalled();
    ctx.gameState = undefined;
  });

  it("has no raw rgba/hex colours in its source", () => {
    const src = read("components/KingPowerNotification.tsx");
    expect(src).not.toMatch(/rgba?\(/);
    expect(src).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });
});
