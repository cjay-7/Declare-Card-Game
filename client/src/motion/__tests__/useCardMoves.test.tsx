import { render } from "@testing-library/react";
import { StrictMode } from "react";
import { describe, it, expect, vi } from "vitest";
import { createMoveBus, MoveBusContext, useCardMoves, type MoveListener } from "../useCardMoves";
import type { Move } from "../types";

const draw: Move = { kind: "draw", cardId: null, from: "deck", to: { hold: 1 }, faceUpForMe: false };

describe("move bus", () => {
  it("publishes non-empty batches with increasing seq; empty batches emit nothing", () => {
    const bus = createMoveBus();
    const got: number[] = [];
    bus.subscribe((b) => got.push(b.seq));
    expect(bus.publish([])).toBeNull();
    expect(bus.publish([draw])?.seq).toBe(1);
    expect(bus.publish([])).toBeNull();
    expect(bus.publish([draw, draw])?.seq).toBe(2);
    expect(got).toEqual([1, 2]);
    expect(bus.lastSeq()).toBe(2);
  });

  it("unsubscribe stops delivery; a throwing listener does not stop the others", () => {
    const bus = createMoveBus();
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const a = vi.fn(() => {
      throw new Error("boom");
    });
    const b = vi.fn();
    const offA = bus.subscribe(a);
    bus.subscribe(b);
    bus.publish([draw]);
    offA();
    bus.publish([draw]);
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(2);
    err.mockRestore();
  });
});

function Listener({ fn }: { fn: MoveListener }) {
  useCardMoves(fn);
  return null;
}

describe("useCardMoves", () => {
  it("subscribes on mount (once under StrictMode), uses the latest listener, unsubscribes on unmount", () => {
    const bus = createMoveBus();
    const first = vi.fn();
    const second = vi.fn();
    const ui = (fn: MoveListener) => (
      <StrictMode>
        <MoveBusContext.Provider value={bus}>
          <Listener fn={fn} />
        </MoveBusContext.Provider>
      </StrictMode>
    );
    const { rerender, unmount } = render(ui(first));
    bus.publish([draw]);
    expect(first).toHaveBeenCalledTimes(1);
    expect(first.mock.calls[0][0]).toEqual({ seq: 1, moves: [draw] });
    rerender(ui(second));
    bus.publish([draw]);
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
    unmount();
    bus.publish([draw]);
    expect(second).toHaveBeenCalledTimes(1);
  });

  it("outside a provider it is a no-op", () => {
    expect(() => render(<Listener fn={() => {}} />)).not.toThrow();
  });
});
