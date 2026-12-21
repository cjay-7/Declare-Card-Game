// Close-ups: when you must READ an opponent's card on a small table, it is also shown large.
// - a 9/10 peek: a non-modal callout near the centre of the table, never over a hand (on phones,
//   where there is no such room, the chip line names the card); the in-place card stays up
// - round over: each opponent's hand opens a dialog with the four cards large
// Neither shows anything the board does not already show face up.
import { render, screen, fireEvent, within, act } from "@testing-library/react";
import "@testing-library/jest-dom";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { ctx, setScenario, socketMock, card } from "./harness";
import { TAP } from "../../utils/tableLayout";
import { handCloseUpCardW } from "../../utils/closeUpSize";

vi.mock("../../contexts/GameContext", () => ({ useGameContext: () => ctx }));
vi.mock("../../socket", () => ({ default: socketMock }));
vi.mock("../../components/GameEndScreen", () => ({
  default: () => <div>GAME OVER PANEL</div>,
}));

import { GameBoard } from "../../components/GameBoard";

const mount = () => render(<GameBoard initialRoomId="ROOM42" initialPlayerName="Me" />);
const size = (w: number, h: number) => {
  Object.defineProperty(window, "innerWidth", { configurable: true, value: w });
  Object.defineProperty(window, "innerHeight", { configurable: true, value: h });
};
const cardW = (el: HTMLElement) => parseFloat(el.style.getPropertyValue("--card-w"));

beforeEach(() => {
  size(360, 640);
});
afterEach(() => vi.restoreAllMocks());

describe("peek close-up (9/10 on an opponent's card)", () => {
  // Where there is room beside the hands (the callout never covers a hand or its red crosses).
  beforeEach(() => size(1440, 900));
  const peek = () => {
    // the server answered the peek: the power is spent, the card is face up in its seat
    setScenario({ players: 6 });
    ctx.opponentRevealedCard = { playerId: "op2", cardIndex: 2, card: card("op2-3", "Q", "hearts") };
  };

  it("shows the peeked card large, named by owner and position, near the table centre", () => {
    peek();
    mount();
    const callout = screen.getByRole("status", { name: "Opp2's card 3" });
    expect(within(callout).getByRole("img", { name: "Queen of hearts" })).toBeInTheDocument();
    const box = callout.querySelector<HTMLElement>("[data-closeup-card]")!;
    expect(cardW(box)).toBeGreaterThanOrEqual(2 * TAP);
    // only the one card the board already shows face up
    expect(within(callout).getAllByRole("img")).toHaveLength(1);
    // the in-place card stays revealed in the seat
    const seat = screen.getByRole("group", { name: "Opp2's cards" });
    expect(within(seat).getByRole("img", { name: "Queen of hearts" })).toBeInTheDocument();
  });

  it("does not take focus (the peek is not a dialog)", () => {
    peek();
    const before = document.activeElement;
    mount();
    expect(screen.getByRole("status", { name: "Opp2's card 3" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(before);
  });

  it("Escape and the Close button dismiss it; the in-place card stays up", () => {
    peek();
    const { unmount } = mount();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("status", { name: "Opp2's card 3" })).toBeNull();
    const seat = screen.getByRole("group", { name: "Opp2's cards" });
    expect(within(seat).getByRole("img", { name: "Queen of hearts" })).toBeInTheDocument();
    unmount();

    peek();
    mount();
    const close = screen.getByRole("button", { name: "Close the large card" });
    close.focus();
    fireEvent.click(close);
    expect(screen.queryByRole("status", { name: "Opp2's card 3" })).toBeNull();
    expect(document.activeElement).not.toBe(close);
  });

  it("a new peek shows again after a dismissed one", () => {
    peek();
    const { rerender } = mount();
    fireEvent.keyDown(document, { key: "Escape" });
    ctx.opponentRevealedCard = { playerId: "op4", cardIndex: 0, card: card("op4-1", "7", "clubs") };
    rerender(<GameBoard initialRoomId="ROOM42" initialPlayerName="Me" />);
    const callout = screen.getByRole("status", { name: "Opp4's card 1" });
    expect(within(callout).getByRole("img", { name: "7 of clubs" })).toBeInTheDocument();
  });

  it("nothing to show: no peek, or the King dialog already shows the cards large", () => {
    setScenario({ players: 6 });
    mount();
    expect(screen.queryByRole("status", { name: /card \d$/ })).toBeNull();
    expect(document.querySelector("[data-closeup]")).toBeNull();
  });

  it("not while the King preview dialog is up", () => {
    peek();
    ctx.kingPowerReveal = { card1: {}, card2: {}, showConfirmation: true };
    mount();
    expect(document.querySelector("[data-closeup]")).toBeNull();
    ctx.kingPowerReveal = null;
  });

  it("on a small phone there is no room beside the hands: no callout, the chip line names the card", () => {
    size(360, 640);
    peek();
    mount();
    expect(document.querySelector("[data-closeup]")).toBeNull();
    expect(screen.getByText("Opp2's card 3: Queen of hearts")).toBeInTheDocument();
    // the card is still face up in its seat
    const seat = screen.getByRole("group", { name: "Opp2's cards" });
    expect(within(seat).getByRole("img", { name: "Queen of hearts" })).toBeInTheDocument();
  });
});

describe("round-over close-up (an opponent's revealed hand)", () => {
  const ended = () => setScenario({ players: 6, gameStatus: "ended" });

  it("each opponent hand has a button that opens it large; none while playing", () => {
    setScenario({ players: 6 });
    const { unmount } = mount();
    expect(screen.queryByRole("button", { name: /cards larger/ })).toBeNull();
    unmount();

    ended();
    mount();
    expect(screen.getAllByRole("button", { name: /^Show Opp\d's cards larger$/ })).toHaveLength(5);
  });

  it("opens a dialog with the same four face-up cards, large, focus inside", () => {
    ended();
    mount();
    const trigger = screen.getByRole("button", { name: "Show Opp3's cards larger" });
    expect(trigger).toHaveAttribute("aria-haspopup", "dialog");
    fireEvent.click(trigger);
    const dialog = screen.getByRole("dialog", { name: /Opp3's cards/ });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    const names = within(dialog).getAllByRole("img").map((c) => c.getAttribute("aria-label"));
    expect(names).toEqual(["2 of spades", "3 of spades", "4 of spades", "5 of spades"]);
    const grid = dialog.querySelector<HTMLElement>("[data-closeup-card]")!;
    expect(cardW(grid)).toBeGreaterThanOrEqual(2 * TAP);
    expect(dialog.contains(document.activeElement)).toBe(true);
  });

  it("Escape closes it and focus goes back to the hand's button", () => {
    ended();
    mount();
    const trigger = screen.getByRole("button", { name: "Show Opp3's cards larger" });
    trigger.focus();
    fireEvent.click(trigger);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("the Close button closes it; Tab stays inside the dialog", () => {
    ended();
    mount();
    const trigger = screen.getByRole("button", { name: "Show Opp1's cards larger" });
    trigger.focus();
    fireEvent.click(trigger);
    const dialog = screen.getByRole("dialog", { name: /Opp1's cards/ });
    const close = within(dialog).getByRole("button", { name: "Close" });
    expect(document.activeElement).toBe(close);
    fireEvent.keyDown(document, { key: "Tab" });
    expect(dialog.contains(document.activeElement)).toBe(true);
    fireEvent.click(close);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("an eliminated slot shows as Eliminated, not as a card", () => {
    ended();
    ctx.gameState.players[2].hand[1] = null;
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Show Opp2's cards larger" }));
    const dialog = screen.getByRole("dialog", { name: /Opp2's cards/ });
    expect(within(dialog).getAllByRole("img")).toHaveLength(3);
    expect(within(dialog).getByText("Eliminated")).toBeInTheDocument();
  });

  it("the plate total is in the dialog title", async () => {
    ended();
    mount();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Show Opp1's cards larger" }));
    });
    // the plate's total (harness cards are worth 1 point each)
    expect(screen.getByRole("dialog", { name: "Opp1's cards · 4" })).toBeInTheDocument();
  });
});

describe("close-up sizes", () => {
  it.each([
    [360, 640], [375, 667], [390, 844], [320, 480], [1024, 600], [1280, 720],
  ])("%ix%i: the round-over dialog's cards are 88..120px", (w, h) => {
    const c = handCloseUpCardW(w, h);
    expect(c).toBeGreaterThanOrEqual(2 * TAP);
    expect(c).toBeLessThanOrEqual(120);
    // two columns fit the viewport width with the dialog chrome
    expect(2 * c + 12 + 32 + 24).toBeLessThanOrEqual(w);
  });
});
