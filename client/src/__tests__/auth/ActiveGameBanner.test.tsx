import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";

const listeners: Record<string, Array<(...a: unknown[]) => void>> = {};
const emit = vi.fn();
let mode = "real";
vi.mock("../../socket", () => ({
  default: {
    getMode: () => mode,
    emit: (...a: unknown[]) => emit(...a),
    on: (ev: string, fn: (...a: unknown[]) => void) => ((listeners[ev] ??= []).push(fn), undefined),
    off: (ev: string, fn: (...a: unknown[]) => void) => {
      listeners[ev] = (listeners[ev] ?? []).filter((f) => f !== fn);
    },
  },
}));

import ActiveGameBanner from "../../components/ActiveGameBanner";

const fire = (ev: string, ...args: unknown[]) => act(() => (listeners[ev] ?? []).forEach((f) => f(...args)));

beforeEach(() => {
  Object.keys(listeners).forEach((k) => delete listeners[k]);
  emit.mockReset();
  mode = "real";
  (Element.prototype as unknown as { animate: unknown }).animate = vi.fn(() => ({ finished: Promise.resolve(), cancel: vi.fn(), onfinish: null }));
});

describe("ActiveGameBanner", () => {
  it("asks the server for this browser's running game on mount and shows nothing until told", () => {
    const { container } = render(<ActiveGameBanner onRejoin={vi.fn()} />);
    expect(emit).toHaveBeenCalledWith("get-active-game");
    expect(container).toBeEmptyDOMElement();
  });

  it("shows the room and rejoins with the seat's name", () => {
    const onRejoin = vi.fn();
    render(<ActiveGameBanner onRejoin={onRejoin} />);
    fire("active-game", { roomId: "ABC123", playerName: "Ann", playerCount: 3 });
    expect(screen.getByText("Your game is still running")).toBeInTheDocument();
    expect(screen.getByText("ABC123")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Rejoin game" }));
    expect(onRejoin).toHaveBeenCalledWith("ABC123", "Ann");
  });

  it("goes away when the server says there is no game", () => {
    render(<ActiveGameBanner onRejoin={vi.fn()} />);
    fire("active-game", { roomId: "ABC123", playerName: "Ann", playerCount: 2 });
    expect(screen.getByText("Your game is still running")).toBeInTheDocument();
    fire("active-game", null);
    expect(screen.queryByText("Your game is still running")).not.toBeInTheDocument();
  });

  it("asks again after a reconnect and stops listening on unmount", () => {
    const { unmount } = render(<ActiveGameBanner onRejoin={vi.fn()} />);
    emit.mockClear();
    fire("connect");
    expect(emit).toHaveBeenCalledWith("get-active-game");
    unmount();
    expect(listeners["active-game"]).toHaveLength(0);
    expect(listeners["connect"]).toHaveLength(0);
  });

  it("does nothing in mock mode", () => {
    mode = "mock";
    const { container } = render(<ActiveGameBanner onRejoin={vi.fn()} />);
    expect(emit).not.toHaveBeenCalled();
    expect(container).toBeEmptyDOMElement();
  });
});
