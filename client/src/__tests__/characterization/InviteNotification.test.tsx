import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";

const listeners: Record<string, Array<(...a: unknown[]) => void>> = {};
vi.mock("../../socket", () => ({
  default: {
    on: (ev: string, fn: (...a: unknown[]) => void) => { (listeners[ev] ??= []).push(fn); },
    off: (ev: string, fn: (...a: unknown[]) => void) => { listeners[ev] = (listeners[ev] ?? []).filter((f) => f !== fn); },
  },
}));

import InviteNotification from "../../components/InviteNotification";

const invite = { fromDisplayName: "Alice", fromUserId: "u9", roomId: "ROOM42" };
const fire = (ev: string, ...args: unknown[]) => act(() => { (listeners[ev] ?? []).forEach((f) => f(...args)); });

// happy-dom has no Web Animations API; Material Tailwind's button ripple calls element.animate
(Element.prototype as unknown as { animate: unknown }).animate = vi.fn(() => ({ finished: Promise.resolve(), cancel: vi.fn(), onfinish: null }));

beforeEach(() => {
  Object.keys(listeners).forEach((k) => delete listeners[k]);
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("InviteNotification (characterization)", () => {
  it("renders nothing until an invite arrives", () => {
    const { container } = render(<InviteNotification onJoin={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("shows who invited you and the room code when a game-invite arrives", () => {
    render(<InviteNotification onJoin={vi.fn()} />);
    fire("game-invite", invite);
    expect(screen.getAllByRole("alert").length).toBeGreaterThan(0);
    expect(screen.getByText("Alice invited you to a game!")).toBeInTheDocument();
    expect(screen.getByText("Room: ROOM42")).toBeInTheDocument();
  });

  it("Join Game calls onJoin with the room id and closes the notification", () => {
    const onJoin = vi.fn();
    render(<InviteNotification onJoin={onJoin} />);
    fire("game-invite", invite);
    fireEvent.click(screen.getByRole("button", { name: "Join Game" }));
    expect(onJoin).toHaveBeenCalledWith("ROOM42");
    expect(screen.queryByText("Alice invited you to a game!")).not.toBeInTheDocument();
  });

  it("Dismiss closes the notification without joining", () => {
    const onJoin = vi.fn();
    render(<InviteNotification onJoin={onJoin} />);
    fire("game-invite", invite);
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(onJoin).not.toHaveBeenCalled();
    expect(screen.queryByText("Alice invited you to a game!")).not.toBeInTheDocument();
  });

  it("has a dismiss-invitation control that closes it", () => {
    render(<InviteNotification onJoin={vi.fn()} />);
    fire("game-invite", invite);
    fireEvent.click(screen.getByRole("button", { name: "Dismiss invitation" }));
    expect(screen.queryByText("Alice invited you to a game!")).not.toBeInTheDocument();
  });

  it("disappears by itself after about 15 seconds", () => {
    render(<InviteNotification onJoin={vi.fn()} />);
    fire("game-invite", invite);
    act(() => { vi.advanceTimersByTime(16000); });
    expect(screen.queryByText("Alice invited you to a game!")).not.toBeInTheDocument();
  });
});
