// client/src/motion/animator.ts
// Runs planned flights with the Web Animations API in a fixed overlay (the flight layer).
//
// Rules:
// - prefers-reduced-motion: reduce -> no ghosts at all (onFlightStart still fires, for sound).
// - document.hidden -> the queue is dropped and everything jumps to its end state.
// - Each batch seq runs once (StrictMode runs effects twice).
// - Ghosts are inert copies: no ids, no anchors, no buttons, aria-hidden.
// - The real destination card gets data-flight-hidden (opacity 0, still clickable) until its
//   ghost lands or is cancelled.
// - A second flight of a card already in the air starts from where its ghost is now.
// - Only transform and opacity are animated.
import { buildKeyframes } from "./planFlights";
import type { FlightSpec, Rect } from "./planFlights";
import { CARD_BOX_SELECTOR, cardBox } from "./rectCache";
import { DATA_ANCHOR, DATA_CARD_ID, DATA_PENDING } from "./types";
import type { Move } from "./types";

export const DATA_FLIGHT_HIDDEN = "data-flight-hidden";

export type FlightStartListener = (move: Move, flight: FlightSpec) => void;

export interface AnimatorOptions {
  /** Called once per flight when it takes off (after its delay); the place to play a sound. */
  onFlightStart?: FlightStartListener;
  /** Where destination cards and the deck live (default: document). Scope it when a page holds two tables. */
  root?: () => ParentNode | null;
  /** Easing of a flight (default: --motion-ease-out, else ease-out). */
  easing?: string;
}

/** True when the user asked for reduced motion. */
export function prefersReducedMotion(win: Window | undefined = typeof window === "undefined" ? undefined : window): boolean {
  try {
    return !!win?.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

const STRIP_ATTRS = ["id", DATA_CARD_ID, DATA_ANCHOR, DATA_PENDING, DATA_FLIGHT_HIDDEN, "tabindex", "role", "aria-label", "aria-pressed", "aria-describedby", "aria-disabled", "for", "name"];
const REMOVE_SELECTOR = "button, input, select, textarea, label, a[href], [contenteditable]";

/**
 * Make an element safe to fly: strip ids, card ids, anchors, data-slot-* and interactive
 * attributes from it and every descendant, remove form controls and buttons, and mark it
 * inert and aria-hidden. Returns the same element.
 */
export function sanitizeGhost<T extends Element>(el: T): T {
  el.querySelectorAll(REMOVE_SELECTOR).forEach((n) => n.remove());
  for (const node of [el, ...Array.from(el.querySelectorAll("*"))]) {
    for (const a of STRIP_ATTRS) node.removeAttribute(a);
    for (const attr of Array.from(node.attributes)) {
      if (attr.name.startsWith("data-slot-") || attr.name.startsWith("on")) node.removeAttribute(attr.name);
    }
  }
  el.setAttribute("inert", "");
  el.setAttribute("aria-hidden", "true");
  (el as unknown as { inert?: boolean }).inert = true;
  return el;
}

/** A deep, sanitised copy of the card box of `source`, ready to fly. */
export function cloneForGhost(source: Element): HTMLElement {
  const copy = cardBox(source).cloneNode(true) as HTMLElement;
  if (copy.style) {
    copy.style.transform = "";
    copy.style.margin = "0";
  }
  return sanitizeGhost(copy);
}

export const FLIP_CLASS = "motion-flip";

/** Turn a card over in place (.motion-flip, rotateY); the class goes again when it is done. */
export function flipIn(el: Element, ms: number): void {
  const h = el as HTMLElement;
  if (!h.style) return;
  h.classList.remove(FLIP_CLASS);
  h.style.setProperty("--flip-ms", `${ms}ms`);
  void h.offsetWidth; // restart the animation when it is already running
  h.classList.add(FLIP_CLASS);
  const done = () => {
    h.classList.remove(FLIP_CLASS);
    h.removeEventListener("animationend", done);
  };
  h.addEventListener("animationend", done);
  setTimeout(done, ms + 100);
}

function attrEscape(v: string): string {
  return v.replace(/["\\]/g, "\\$&");
}

type Active = {
  spec: FlightSpec;
  ghost: HTMLElement;
  anim: Animation | null;
  dest: Element | null;
  timer: ReturnType<typeof setTimeout> | null;
  done: boolean;
};

export class FlightAnimator {
  private readonly layer: HTMLElement;
  private readonly opts: AnimatorOptions;
  private readonly seen = new Set<number>();
  private readonly active = new Map<string, Active>();
  private readonly byCard = new Map<string, Active>();
  private readonly hiddenCount = new Map<Element, number>();
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();
  private detach: (() => void) | null = null;

  constructor(layer: HTMLElement, opts: AnimatorOptions = {}) {
    this.layer = layer;
    this.opts = opts;
    const doc = layer.ownerDocument;
    const onVis = () => {
      if (doc.hidden) this.finishAll();
    };
    doc.addEventListener("visibilitychange", onVis);
    this.detach = () => doc.removeEventListener("visibilitychange", onVis);
  }

  setOnFlightStart(fn: FlightStartListener | undefined) {
    this.opts.onFlightStart = fn;
  }

  /** Flights in the air. */
  get activeCount(): number {
    return this.active.size;
  }

  /** True once `seq` has been run (or skipped). */
  hasRun(seq: number): boolean {
    return this.seen.has(seq);
  }

  /**
   * Run one batch's flights. `sources` holds copies of the cards as the viewer saw them before
   * the commit, by card id (for "clone" ghosts). Returns false when the batch was skipped
   * (already run, hidden tab, reduced motion).
   */
  run(seq: number, flights: readonly FlightSpec[], sources?: ReadonlyMap<string, Element>): boolean {
    if (this.seen.has(seq)) return false;
    this.seen.add(seq);
    if (this.seen.size > 200) this.seen.delete(this.seen.values().next().value as number);

    const doc = this.layer.ownerDocument;
    if (doc.hidden) {
      this.finishAll();
      return false;
    }
    const win = doc.defaultView ?? undefined;
    if (prefersReducedMotion(win)) {
      for (const f of flights) this.notify(f);
      return false;
    }
    for (const f of flights) this.launch(f, sources);
    return true;
  }

  /** Jump every flight to its end state now. */
  finishAll(): void {
    for (const a of [...this.active.values()]) this.end(a);
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
  }

  destroy(): void {
    this.finishAll();
    this.detach?.();
    this.detach = null;
  }

  private notify(f: FlightSpec) {
    const fn = this.opts.onFlightStart;
    if (!fn) return;
    const call = () => {
      try {
        fn(f.move, f);
      } catch (err) {
        console.error("onFlightStart failed", err);
      }
    };
    if (f.delay <= 0) call();
    else {
      const t = setTimeout(() => {
        this.timers.delete(t);
        call();
      }, f.delay);
      this.timers.add(t);
    }
  }

  private root(): ParentNode {
    return this.opts.root?.() ?? this.layer.ownerDocument;
  }

  private findDest(f: FlightSpec): Element | null {
    if (!f.cardId) return null;
    return this.root().querySelector(`[${DATA_CARD_ID}="${attrEscape(f.cardId)}"]`);
  }

  private makeBack(): HTMLElement {
    const doc = this.layer.ownerDocument;
    const deckCard = this.root().querySelector(`[${DATA_ANCHOR}="deck"] ${CARD_BOX_SELECTOR.split(",")[0]}`);
    if (deckCard) return cloneForGhost(deckCard);
    const back = doc.createElement("div");
    back.className = "flight-ghost__back";
    return sanitizeGhost(back);
  }

  private easing(): string {
    if (this.opts.easing) return this.opts.easing;
    try {
      const win = this.layer.ownerDocument.defaultView;
      const v = win?.getComputedStyle(this.layer.ownerDocument.documentElement).getPropertyValue("--motion-ease-out").trim();
      if (v) return v;
    } catch {
      /* ignore */
    }
    return "ease-out";
  }

  private launch(input: FlightSpec, sources?: ReadonlyMap<string, Element>) {
    let f = input;
    // Retarget: a card already in the air starts again from where its ghost is now
    const prev = f.cardId ? this.byCard.get(f.cardId) : undefined;
    if (prev) {
      const r = prev.ghost.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        const from: Rect = { left: r.left, top: r.top, width: r.width, height: r.height };
        f = { ...f, fromRect: from, scale: { x: f.toRect.width / from.width, y: f.toRect.height / from.height } };
      }
      this.end(prev);
    }

    const doc = this.layer.ownerDocument;
    const ghost = doc.createElement("div");
    ghost.className = "flight-ghost";
    ghost.setAttribute("aria-hidden", "true");
    ghost.setAttribute("inert", "");
    const { left, top, width, height } = f.fromRect;
    ghost.style.left = `${left}px`;
    ghost.style.top = `${top}px`;
    ghost.style.width = `${width}px`;
    ghost.style.height = `${height}px`;
    ghost.style.setProperty("--card-w", `${width}px`);

    const src = f.ghost === "clone" && f.cardId ? sources?.get(f.cardId) : undefined;
    const face = src ? cloneForGhost(src) : this.makeBack();
    ghost.dataset.ghost = src ? "clone" : "back";
    ghost.appendChild(face);

    if (typeof ghost.animate !== "function") {
      this.notify(f);
      return; // no Web Animations: the card simply appears
    }

    const dest = this.findDest(f);
    if (dest) this.hide(dest);
    this.layer.appendChild(ghost);

    const a: Active = { spec: f, ghost, anim: null, dest, timer: null, done: false };
    this.active.set(f.key, a);
    if (f.cardId) this.byCard.set(f.cardId, a);

    try {
      const anim = ghost.animate(buildKeyframes(f), {
        duration: f.duration,
        delay: f.delay,
        easing: this.easing(),
        fill: "both",
      });
      a.anim = anim;
      anim.onfinish = () => this.end(a, true);
      anim.oncancel = () => this.end(a);
    } catch {
      this.end(a);
      return;
    }
    this.notify(f);
  }

  private hide(el: Element) {
    this.hiddenCount.set(el, (this.hiddenCount.get(el) ?? 0) + 1);
    el.setAttribute(DATA_FLIGHT_HIDDEN, "");
  }

  private unhide(el: Element) {
    const n = (this.hiddenCount.get(el) ?? 1) - 1;
    if (n > 0) {
      this.hiddenCount.set(el, n);
      return;
    }
    this.hiddenCount.delete(el);
    el.removeAttribute(DATA_FLIGHT_HIDDEN);
  }

  /**
   * Land (or cancel) a flight: remove the ghost and show the real card. Idempotent. A face-down
   * ghost that lands on the pile hands over to the real (face-up) top card turning over.
   */
  private end(a: Active, landed = false) {
    if (a.done) return;
    a.done = true;
    if (a.timer) clearTimeout(a.timer);
    if (a.anim) {
      a.anim.onfinish = null;
      a.anim.oncancel = null;
      try {
        a.anim.cancel();
      } catch {
        /* ignore */
      }
    }
    a.ghost.remove();
    if (a.dest) {
      this.unhide(a.dest);
      if (landed && a.spec.flipMs && !this.hiddenCount.has(a.dest)) flipIn(a.dest, a.spec.flipMs);
    }
    this.active.delete(a.spec.key);
    if (a.spec.cardId && this.byCard.get(a.spec.cardId) === a) this.byCard.delete(a.spec.cardId);
  }
}
