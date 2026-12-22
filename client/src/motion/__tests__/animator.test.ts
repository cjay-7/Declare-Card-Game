import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DATA_FLIGHT_HIDDEN, FlightAnimator, cloneForGhost, sanitizeGhost } from "../animator";
import type { FlightSpec } from "../planFlights";
import type { Move } from "../types";

type FakeAnim = { onfinish: (() => void) | null; oncancel: (() => void) | null; cancel: () => void };

let animate: ReturnType<typeof vi.fn>;
let anims: FakeAnim[];
const originalAnimate = (Element.prototype as { animate?: unknown }).animate;

function setReducedMotion(on: boolean) {
  (window.matchMedia as unknown as ReturnType<typeof vi.fn>).mockImplementation((q: string) => ({
    matches: on && q.includes("reduce"),
    media: q,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
  }));
}

function setHidden(hidden: boolean) {
  Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
}

const move: Move = { kind: "eliminate", cardId: "c1", from: { seat: 1, slot: 0 }, to: "pile", faceUpForMe: false };

function spec(over: Partial<FlightSpec> = {}): FlightSpec {
  return {
    key: "1:0",
    move,
    cardId: "c1",
    fromRect: { left: 0, top: 0, width: 40, height: 58 },
    toRect: { left: 200, top: 100, width: 40, height: 58 },
    scale: { x: 1, y: 1 },
    arc: 24,
    delay: 0,
    duration: 350,
    ghost: "back",
    rotate: 0,
    overshoot: 0,
    ...over,
  };
}

let layer: HTMLDivElement;
let table: HTMLDivElement;

beforeEach(() => {
  anims = [];
  animate = vi.fn(() => {
    const a: FakeAnim = { onfinish: null, oncancel: null, cancel: vi.fn() };
    anims.push(a);
    return a;
  });
  (Element.prototype as { animate?: unknown }).animate = animate;
  setReducedMotion(false);
  setHidden(false);
  table = document.createElement("div");
  table.innerHTML = `
    <div data-anchor="deck"><div class="uniform-card" id="deck-back"><img alt=""></div></div>
    <div class="pile" data-anchor="pile" data-card-id="c1"><div class="uniform-card"></div></div>`;
  document.body.appendChild(table);
  layer = document.createElement("div");
  document.body.appendChild(layer);
});

afterEach(() => {
  (Element.prototype as { animate?: unknown }).animate = originalAnimate;
  setReducedMotion(false);
  setHidden(false);
  document.body.innerHTML = "";
});

describe("FlightAnimator guards", () => {
  it("animates nothing under prefers-reduced-motion, but still reports the flight (for sound)", () => {
    setReducedMotion(true);
    const onFlightStart = vi.fn();
    const a = new FlightAnimator(layer, { onFlightStart });
    expect(a.run(1, [spec()])).toBe(false);
    expect(animate).not.toHaveBeenCalled();
    expect(layer.children).toHaveLength(0);
    expect(table.querySelector(`[${DATA_FLIGHT_HIDDEN}]`)).toBeNull();
    expect(onFlightStart).toHaveBeenCalledTimes(1);
  });

  it("animates nothing in a hidden tab and drops what was flying", () => {
    const onFlightStart = vi.fn();
    const a = new FlightAnimator(layer, { onFlightStart });
    a.run(1, [spec()]);
    expect(a.activeCount).toBe(1);
    setHidden(true);
    expect(a.run(2, [spec({ key: "2:0" })])).toBe(false);
    expect(animate).toHaveBeenCalledTimes(1);
    expect(a.activeCount).toBe(0);
    expect(layer.children).toHaveLength(0);
    expect(table.querySelector(`[${DATA_FLIGHT_HIDDEN}]`)).toBeNull();
    expect(onFlightStart).toHaveBeenCalledTimes(1);
  });

  it("jumps to the end when the tab becomes hidden mid-flight", () => {
    const a = new FlightAnimator(layer);
    a.run(1, [spec()]);
    setHidden(true);
    document.dispatchEvent(new Event("visibilitychange"));
    expect(a.activeCount).toBe(0);
    expect(table.querySelector(`[${DATA_FLIGHT_HIDDEN}]`)).toBeNull();
  });

  it("runs a batch seq only once (StrictMode double effects)", () => {
    const a = new FlightAnimator(layer);
    expect(a.run(5, [spec()])).toBe(true);
    expect(a.run(5, [spec()])).toBe(false);
    expect(animate).toHaveBeenCalledTimes(1);
  });
});

describe("FlightAnimator flights", () => {
  it("hides the real destination until the ghost lands, without removing it", () => {
    const a = new FlightAnimator(layer);
    a.run(1, [spec()]);
    const dest = table.querySelector('[data-card-id="c1"]')!;
    expect(dest.hasAttribute(DATA_FLIGHT_HIDDEN)).toBe(true);
    expect(layer.querySelectorAll(".flight-ghost")).toHaveLength(1);
    anims[0].onfinish?.();
    expect(dest.hasAttribute(DATA_FLIGHT_HIDDEN)).toBe(false);
    expect(layer.children).toHaveLength(0);
  });

  it("a face-down ghost landing on the pile hands over to the top card turning face up", () => {
    const a = new FlightAnimator(layer);
    a.run(1, [spec({ flipMs: 240 })]);
    const dest = table.querySelector<HTMLElement>('[data-card-id="c1"]')!;
    expect(dest.classList.contains("motion-flip")).toBe(false);
    anims[0].onfinish?.();
    expect(dest.classList.contains("motion-flip")).toBe(true);
    expect(dest.style.getPropertyValue("--flip-ms")).toBe("240ms");
    dest.dispatchEvent(new Event("animationend"));
    expect(dest.classList.contains("motion-flip")).toBe(false);
  });

  it("a cancelled flight does not flip", () => {
    const a = new FlightAnimator(layer);
    a.run(1, [spec({ flipMs: 240 })]);
    anims[0].oncancel?.();
    expect(table.querySelector(".motion-flip")).toBeNull();
  });

  it("clears the hidden flag on cancel", () => {
    const a = new FlightAnimator(layer);
    a.run(1, [spec()]);
    anims[0].oncancel?.();
    expect(table.querySelector(`[${DATA_FLIGHT_HIDDEN}]`)).toBeNull();
  });

  it("passes only transform keyframes with the spec's timing", () => {
    const a = new FlightAnimator(layer, { easing: "linear" });
    a.run(1, [spec({ delay: 40, duration: 700 })]);
    const [keyframes, timing] = animate.mock.calls[0] as [Array<Record<string, unknown>>, Record<string, unknown>];
    for (const k of keyframes) for (const p of Object.keys(k)) expect(["transform", "opacity", "offset"]).toContain(p);
    expect(timing).toMatchObject({ duration: 700, delay: 40, easing: "linear", fill: "both" });
  });

  it("retargets a card already in the air from its ghost's position", () => {
    const a = new FlightAnimator(layer);
    a.run(1, [spec()]);
    const firstGhost = layer.querySelector(".flight-ghost") as HTMLElement;
    firstGhost.getBoundingClientRect = () => ({ left: 90, top: 40, width: 40, height: 58 }) as DOMRect;
    a.run(2, [spec({ key: "2:0", toRect: { left: 300, top: 300, width: 40, height: 58 } })]);
    expect(firstGhost.isConnected).toBe(false);
    const ghosts = layer.querySelectorAll<HTMLElement>(".flight-ghost");
    expect(ghosts).toHaveLength(1);
    expect(ghosts[0].style.left).toBe("90px");
    expect(ghosts[0].style.top).toBe("40px");
    // still hidden by the second flight only
    const dest = table.querySelector('[data-card-id="c1"]')!;
    expect(dest.hasAttribute(DATA_FLIGHT_HIDDEN)).toBe(true);
    anims[1].onfinish?.();
    expect(dest.hasAttribute(DATA_FLIGHT_HIDDEN)).toBe(false);
  });

  it("calls onFlightStart after the flight's delay", () => {
    vi.useFakeTimers();
    try {
      const onFlightStart = vi.fn();
      const a = new FlightAnimator(layer, { onFlightStart });
      a.run(1, [spec({ delay: 100 })]);
      expect(onFlightStart).not.toHaveBeenCalled();
      vi.advanceTimersByTime(100);
      expect(onFlightStart).toHaveBeenCalledWith(move, expect.objectContaining({ key: "1:0" }));
    } finally {
      vi.useRealTimers();
    }
  });

  it("flies a copy of the deck back for a face-down ghost, and the pre-commit copy for a clone", () => {
    const a = new FlightAnimator(layer);
    a.run(1, [spec()]);
    const back = layer.querySelector(".flight-ghost") as HTMLElement;
    expect(back.dataset.ghost).toBe("back");
    expect(back.querySelector("#deck-back")).toBeNull(); // id stripped
    expect(back.querySelector(".uniform-card")).not.toBeNull();

    const src = document.createElement("div");
    src.innerHTML = `<div class="revealed-card-size face-7h"></div>`;
    a.run(2, [spec({ key: "2:0", cardId: "c9", ghost: "clone" })], new Map([["c9", src]]));
    const clone = layer.querySelectorAll<HTMLElement>(".flight-ghost")[1];
    expect(clone.dataset.ghost).toBe("clone");
    expect(clone.querySelector(".face-7h")).not.toBeNull();
  });
});

describe("ghost hygiene", () => {
  it("strips ids, card ids, anchors, data-slot-* and controls; marks inert and aria-hidden", () => {
    const el = document.createElement("div");
    el.innerHTML = `
      <div id="slot-a" class="hand-slot" data-card-id="c1" data-slot-player="p1" data-slot-index="2" data-anchor="seat:1">
        <div class="uniform-card" role="button" tabindex="0" aria-label="7 of hearts" aria-pressed="false" data-pending="true">
          <button type="button">Use</button><input value="x"><img id="art" alt="">
        </div>
      </div>`;
    const g = cloneForGhost(el.firstElementChild!);
    const all = [g, ...Array.from(g.querySelectorAll("*"))];
    for (const n of all) {
      expect(n.hasAttribute("id")).toBe(false);
      expect(n.hasAttribute("data-card-id")).toBe(false);
      expect(n.hasAttribute("data-anchor")).toBe(false);
      expect(n.hasAttribute("data-pending")).toBe(false);
      expect(n.hasAttribute("tabindex")).toBe(false);
      expect(n.hasAttribute("role")).toBe(false);
      expect([...n.attributes].some((a) => a.name.startsWith("data-slot-"))).toBe(false);
    }
    expect(g.querySelector("button, input")).toBeNull();
    expect(g.getAttribute("aria-hidden")).toBe("true");
    expect(g.hasAttribute("inert")).toBe(true);
    // the copy is the card box, not the slot wrapper
    expect(g.classList.contains("uniform-card")).toBe(true);
    // the source is untouched
    expect(el.querySelector("[data-card-id]")).not.toBeNull();
  });

  it("sanitizeGhost works on a bare element", () => {
    const d = document.createElement("div");
    d.id = "x";
    d.setAttribute("data-slot-index", "0");
    sanitizeGhost(d);
    expect(d.id).toBe("");
    expect(d.hasAttribute("data-slot-index")).toBe(false);
    expect(d.getAttribute("aria-hidden")).toBe("true");
  });
});
