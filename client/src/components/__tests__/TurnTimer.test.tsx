import { render, screen, act } from "@testing-library/react";
import "@testing-library/jest-dom";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import TurnTimer from "../TurnTimer";
import TurnBanner from "../TurnBanner";
import NamePlate from "../NamePlate";
import type { TurnTimerInfo } from "../../models/Game";
import { timeUpText, timerLabel } from "../../utils/turnTimerText";

const t = (over: Partial<TurnTimerInfo> = {}): TurnTimerInfo => ({
  phase: "draw",
  playerId: "me",
  durationMs: 30000,
  remainingMs: 12000,
  ...over,
});

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("TurnTimer", () => {
  it("renders nothing when there is no timer", () => {
    const { container } = render(<TurnTimer timer={null} mine />);
    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByRole("timer")).toBeNull();
  });

  it("shows the seconds left with a phase-specific accessible name", () => {
    render(<TurnTimer timer={t()} mine />);
    const timer = screen.getByRole("timer", { name: "12 seconds left to draw" });
    expect(timer).toHaveTextContent("12s");
  });

  it.each([
    ["draw", true, "to draw"],
    ["keep", true, "to keep or discard"],
    ["power", true, "to use your power"],
    ["power", false, "to use their power"],
  ] as const)("phase %s (mine=%s) reads '%s'", (phase, mine, words) => {
    render(<TurnTimer timer={t({ phase, remainingMs: 20000 })} mine={mine} />);
    expect(screen.getByRole("timer")).toHaveAccessibleName(`20 seconds left ${words}`);
  });

  it("counts down locally", () => {
    render(<TurnTimer timer={t({ remainingMs: 10000 })} mine />);
    expect(screen.getByRole("timer")).toHaveTextContent("10s");
    act(() => vi.advanceTimersByTime(3000));
    expect(screen.getByRole("timer")).toHaveTextContent("7s");
    expect(screen.getByRole("timer")).toHaveAccessibleName("7 seconds left to draw");
    act(() => vi.advanceTimersByTime(20000));
    expect(screen.getByRole("timer")).toHaveTextContent("0s");
  });

  it("re-syncs to each new timer from the server", () => {
    const { rerender } = render(<TurnTimer timer={t({ remainingMs: 10000 })} mine />);
    act(() => vi.advanceTimersByTime(4000));
    expect(screen.getByRole("timer")).toHaveTextContent("6s");
    // New state: the server says 15s are left in the keep phase
    rerender(<TurnTimer timer={t({ phase: "keep", durationMs: 20000, remainingMs: 15000 })} mine />);
    expect(screen.getByRole("timer")).toHaveAccessibleName("15 seconds left to keep or discard");
    // A re-broadcast of the same phase with less time left corrects the local count
    rerender(<TurnTimer timer={t({ phase: "keep", durationMs: 20000, remainingMs: 9000 })} mine />);
    expect(screen.getByRole("timer")).toHaveTextContent("9s");
  });

  it("switches to the urgent state below 6 seconds", () => {
    render(<TurnTimer timer={t({ remainingMs: 7000 })} mine />);
    expect(screen.getByRole("timer")).not.toHaveAttribute("data-urgent");
    act(() => vi.advanceTimersByTime(1500));
    expect(screen.getByRole("timer")).toHaveAttribute("data-urgent", "true");
    expect(screen.getByRole("timer")).toHaveTextContent("6s");
  });

  it("uses singular 'second'", () => {
    expect(timerLabel(1, "keep", true)).toBe("1 second left to keep or discard");
  });
});

describe("TurnBanner with the clock", () => {
  it("shows my clock beside YOUR TURN, outside the status element", () => {
    render(<TurnBanner isMyTurn timer={t()} myId="me" />);
    const timer = screen.getByRole("timer", { name: /left to draw/ });
    expect(screen.getByRole("status")).toHaveTextContent("YOUR TURN");
    expect(screen.getByRole("status")).not.toContainElement(timer);
  });

  it("shows no clock when it is not my turn or the clock is someone else's", () => {
    const { rerender } = render(<TurnBanner isMyTurn={false} timer={t()} myId="me" />);
    expect(screen.queryByRole("timer")).toBeNull();
    rerender(<TurnBanner isMyTurn timer={t({ playerId: "op1" })} myId="me" />);
    expect(screen.queryByRole("timer")).toBeNull();
  });
});

describe("NamePlate with the clock", () => {
  it("shows the clock only on the plate of the player it belongs to", () => {
    const timer = t({ playerId: "op1", phase: "power", remainingMs: 4000 });
    const { rerender } = render(<NamePlate name="Opp1" playerId="op1" isActive timer={timer} />);
    expect(screen.getByRole("timer")).toHaveAccessibleName("4 seconds left to use their power");
    expect(screen.getByRole("timer")).toHaveAttribute("data-urgent", "true");
    rerender(<NamePlate name="Opp2" playerId="op2" isActive={false} timer={timer} />);
    expect(screen.queryByRole("timer")).toBeNull();
  });
});

describe("time's up texts", () => {
  it("names the auto action without revealing more than the normal text", () => {
    expect(timeUpText("draw", "Opp2")).toBe("Time's up: Opp2 drew a card");
    expect(timeUpText("discard-drawn", "Opp2", "a Queen")).toBe("Time's up: Opp2 discarded a Queen");
    expect(timeUpText("discard-drawn", "You")).toBe("Time's up: card discarded");
    expect(timeUpText("skip-power", "Opp2")).toBe("Time's up: Opp2's power skipped");
    expect(timeUpText("skip-power", "You")).toBe("Time's up: your power skipped");
    expect(timeUpText("elimination", "Opp2")).toBeNull();
  });
});

describe("PowerPanel with the clock", () => {
  it("shows the power clock in the panel that covers my label", async () => {
    const { default: PowerPanel } = await import("../PowerPanel");
    render(
      <PowerPanel power="spy" rank="9" onUse={() => {}} onSkip={() => {}} timer={t({ phase: "power", remainingMs: 25000 })} />
    );
    expect(screen.getByRole("timer")).toHaveAccessibleName("25 seconds left to use your power");
  });
});

describe("phase change", () => {
  it("never shows the previous phase's count under the new phase", () => {
    const { rerender } = render(<TurnTimer timer={t({ phase: "keep", remainingMs: 1000 })} mine />);
    act(() => vi.advanceTimersByTime(900));
    rerender(<TurnTimer timer={t({ phase: "power", durationMs: 30000, remainingMs: 30000 })} mine />);
    expect(screen.getByRole("timer")).toHaveAccessibleName("30 seconds left to use your power");
    expect(screen.getByRole("timer")).not.toHaveAttribute("data-urgent");
  });
});
