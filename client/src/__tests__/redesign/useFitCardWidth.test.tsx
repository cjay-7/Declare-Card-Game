import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { useRef } from "react";
import { useFitCardWidth, type FitParams } from "../../layout/useFitCardWidth";
import { CARD_FLOOR } from "../../layout/fitCardWidth";

// --- controllable ResizeObserver -------------------------------------------
class FakeResizeObserver {
  static instances: FakeResizeObserver[] = [];
  observed: Element[] = [];
  disconnected = false;
  constructor(private cb: ResizeObserverCallback) {
    FakeResizeObserver.instances.push(this);
  }
  observe(el: Element) {
    this.observed.push(el);
  }
  unobserve() {}
  disconnect() {
    this.disconnected = true;
  }
  fire() {
    this.cb([], this as unknown as ResizeObserver);
  }
}

// --- manual animation frames -----------------------------------------------
let frames: Array<FrameRequestCallback | null> = [];
function flushFrames() {
  act(() => {
    const queued = frames;
    frames = [];
    queued.forEach((cb) => cb?.(0));
  });
}

// --- element size (no layout engine in happy-dom) ---------------------------
let size = { w: 0, h: 0 };
const proto = HTMLElement.prototype;
const origW = Object.getOwnPropertyDescriptor(proto, "clientWidth");
const origH = Object.getOwnPropertyDescriptor(proto, "clientHeight");

const PARAMS: FitParams = {
  cols: 4,
  rows: 1,
  gapRatio: 0.1,
  fixedW: 0,
  fixedH: 0,
  aspect: 26 / 18,
};

let renders = 0;
function Probe({ padding = 0 }: { padding?: number }) {
  renders += 1;
  const ref = useRef<HTMLDivElement>(null);
  const { width, belowFloor, box } = useFitCardWidth(ref, PARAMS);
  return (
    <div ref={ref} style={{ padding: `${padding}px` }}>
      <span data-testid="width">{width}</span>
      <span data-testid="below">{String(belowFloor)}</span>
      <span data-testid="box">{box ? `${box.w}x${box.h}` : "null"}</span>
    </div>
  );
}
const text = (id: string) => screen.getByTestId(id).textContent;

beforeEach(() => {
  FakeResizeObserver.instances = [];
  frames = [];
  renders = 0;
  size = { w: 0, h: 0 };
  vi.stubGlobal("ResizeObserver", FakeResizeObserver);
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    frames.push(cb);
    return frames.length;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => {
    frames[id - 1] = null;
  });
  Object.defineProperty(proto, "clientWidth", {
    configurable: true,
    get: () => size.w,
  });
  Object.defineProperty(proto, "clientHeight", {
    configurable: true,
    get: () => size.h,
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  if (origW) Object.defineProperty(proto, "clientWidth", origW);
  if (origH) Object.defineProperty(proto, "clientHeight", origH);
});

describe("useFitCardWidth", () => {
  it("returns the floor and a null box before the first measurement", () => {
    size = { w: 300, h: 400 };
    render(<Probe />);
    expect(text("width")).toBe(String(CARD_FLOOR));
    expect(text("box")).toBe("null");
    expect(FakeResizeObserver.instances).toHaveLength(1);
    expect(FakeResizeObserver.instances[0].observed).toHaveLength(1);
  });

  it("measures on the next frame and grows when the box grows", () => {
    size = { w: 100, h: 400 };
    render(<Probe />);
    flushFrames();
    expect(text("width")).toBe("23"); // 100 / 4.3
    expect(text("box")).toBe("100x400");

    size = { w: 300, h: 400 };
    act(() => FakeResizeObserver.instances[0].fire());
    flushFrames();
    expect(text("width")).toBe("69"); // 300 / 4.3
  });

  it("subtracts computed padding from the client box", () => {
    size = { w: 320, h: 420 };
    render(<Probe padding={10} />);
    flushFrames();
    expect(text("box")).toBe("300x400");
    expect(text("width")).toBe("69");
  });

  it("flags belowFloor for a box too small for a floor card", () => {
    size = { w: 40, h: 400 };
    render(<Probe />);
    flushFrames();
    expect(text("width")).toBe(String(CARD_FLOOR));
    expect(text("below")).toBe("true");
  });

  it("coalesces several resize callbacks into one frame", () => {
    size = { w: 300, h: 400 };
    render(<Probe />);
    flushFrames();
    const ro = FakeResizeObserver.instances[0];
    act(() => {
      ro.fire();
      ro.fire();
      ro.fire();
    });
    expect(frames.filter(Boolean)).toHaveLength(1);
  });

  it("does not re-render when the integer width is unchanged", () => {
    size = { w: 301, h: 400 };
    render(<Probe />);
    flushFrames();
    expect(text("width")).toBe("70"); // 301 / 4.3 = 70.0
    const before = renders;

    size = { w: 303, h: 400 }; // 70.46 -> still 70
    act(() => FakeResizeObserver.instances[0].fire());
    flushFrames();
    expect(renders).toBe(before);
    expect(text("width")).toBe("70");

    size = { w: 320, h: 400 }; // 74.4 -> 74
    act(() => FakeResizeObserver.instances[0].fire());
    flushFrames();
    expect(renders).toBeGreaterThan(before);
    expect(text("width")).toBe("74");
  });

  it("disconnects the observer and cancels a pending frame on unmount", () => {
    size = { w: 300, h: 400 };
    const { unmount } = render(<Probe />);
    expect(frames.filter(Boolean)).toHaveLength(1);
    unmount();
    expect(FakeResizeObserver.instances[0].disconnected).toBe(true);
    expect(frames.filter(Boolean)).toHaveLength(0);
  });

  it("falls back to window resize when ResizeObserver is missing", () => {
    vi.stubGlobal("ResizeObserver", undefined);
    size = { w: 100, h: 400 };
    const { unmount } = render(<Probe />);
    flushFrames();
    expect(text("width")).toBe("23");

    size = { w: 300, h: 400 };
    act(() => {
      window.dispatchEvent(new Event("resize"));
    });
    flushFrames();
    expect(text("width")).toBe("69");

    const remove = vi.spyOn(window, "removeEventListener");
    unmount();
    expect(remove).toHaveBeenCalledWith("resize", expect.any(Function));
  });

  it("uses getBoundingClientRect when the client size is zero", () => {
    size = { w: 0, h: 0 };
    const rect = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockReturnValue({ width: 300, height: 400 } as DOMRect);
    render(<Probe />);
    flushFrames();
    expect(text("box")).toBe("300x400");
    expect(text("width")).toBe("69");
    rect.mockRestore();
  });
});
