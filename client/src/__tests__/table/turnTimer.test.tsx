// The turn clock on the table: my banner, an opponent's plate, and the "Time's up" chips.
import { render, screen, within } from "@testing-library/react";
import "@testing-library/jest-dom";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { ctx, setScenario, socketMock, card } from "./harness";

vi.mock("../../contexts/GameContext", () => ({ useGameContext: () => ctx }));
vi.mock("../../socket", () => ({ default: socketMock }));
vi.mock("../../components/GameEndScreen", () => ({
  default: () => <div>GAME OVER PANEL</div>,
}));

import { GameBoard } from "../../components/GameBoard";

const mount = () => render(<GameBoard initialRoomId="ROOM42" initialPlayerName="Me" />);
const withTimer = (timer: unknown) => Object.assign(ctx.gameState, { turnTimer: timer });

beforeEach(() => {
  setScenario();
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 });
  Object.defineProperty(window, "innerHeight", { configurable: true, value: 844 });
});
afterEach(() => vi.restoreAllMocks());

describe("turn clock on the table", () => {
  it("my turn: one timer, in my panel", () => {
    withTimer({ phase: "draw", playerId: "me", durationMs: 30000, remainingMs: 21000 });
    mount();
    const timers = screen.getAllByRole("timer");
    expect(timers).toHaveLength(1);
    expect(timers[0]).toHaveAccessibleName("21 seconds left to draw");
    expect(timers[0].closest("[data-own-panel]")).not.toBeNull();
  });

  it("an opponent's turn: the timer sits on their name plate", () => {
    setScenario({ players: 4, isPlayerTurn: false });
    withTimer({ phase: "keep", playerId: "op1", durationMs: 20000, remainingMs: 8000 });
    mount();
    const timer = screen.getByRole("timer", { name: "8 seconds left to keep or discard" });
    const plate = screen.getByText("Opp1").closest(".name-plate") as HTMLElement;
    expect(within(plate).getByRole("timer")).toBe(timer);
  });

  it("no timer when the server sends none, or once the round is over", () => {
    withTimer(null);
    const { unmount } = mount();
    expect(screen.queryByRole("timer")).toBeNull();
    unmount();
    setScenario({ gameStatus: "ended" });
    withTimer({ phase: "draw", playerId: "me", durationMs: 30000, remainingMs: 21000 });
    mount();
    expect(screen.queryByRole("timer")).toBeNull();
  });
});

describe("Time's up event chips", () => {
  it("an opponent's auto-draw shows instead of '{name} is choosing'", () => {
    setScenario({ players: 3, isPlayerTurn: false, lastAction: { type: "draw", playerId: "op1", auto: true, timestamp: 1 } });
    mount();
    expect(screen.getByText("Time's up: Opp1 drew a card").closest("[data-event-chip]")).not.toBeNull();
    expect(screen.queryByText(/is choosing/)).toBeNull();
  });

  it("an auto-discard names only the card now on top of the pile", () => {
    setScenario({
      players: 3,
      isPlayerTurn: true,
      topDiscard: card("t", "Q", "clubs"),
      lastAction: { type: "discard-drawn", playerId: "op2", auto: true, timestamp: 1 },
    });
    mount();
    const chip = screen.getByText("Time's up: Opp2 discarded a Queen").closest("[data-event-chip]");
    expect(chip).toHaveAttribute("data-power", "blind");
  });

  it("an auto power skip", () => {
    setScenario({ players: 3, isPlayerTurn: true, lastAction: { type: "skip-power", playerId: "op2", auto: true, timestamp: 1 } });
    mount();
    expect(screen.getByText("Time's up: Opp2's power skipped")).toBeInTheDocument();
  });

  it("a normal draw by the active opponent still reads '{name} is choosing'", () => {
    setScenario({ players: 3, isPlayerTurn: false, lastAction: { type: "draw", playerId: "op1", timestamp: 1 } });
    mount();
    expect(screen.getByText(/Opp1 is choosing/)).toBeInTheDocument();
  });
});

describe("power decision", () => {
  it("the clock stays under YOUR TURN beside the compact Use / Skip slot (one timer)", () => {
    setScenario({ activePower: "9" });
    withTimer({ phase: "power", playerId: "me", durationMs: 30000, remainingMs: 27000 });
    mount();
    const timers = screen.getAllByRole("timer");
    expect(timers).toHaveLength(1);
    expect(timers[0]).toHaveAccessibleName("27 seconds left to use your power");
    expect(timers[0].closest(".power-panel")).toBeNull();
    expect(timers[0].closest(".own-panel__label")).not.toBeNull();
  });
});
