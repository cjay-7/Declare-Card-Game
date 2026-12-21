// client/src/motion/rectCache.ts
// Where every card and anchor is on screen. Measured only when told to: after a commit that
// carries a new game state, on resize and when the tab becomes visible again. A card that
// vanished keeps its last rect for 3 seconds, so a move that names it can still start there.
import { DATA_ANCHOR, DATA_CARD_ID } from "./types";
import { slotKey } from "./planFlights";
import type { AnchorRect, Rect, RectLookup, When } from "./planFlights";

/** The box of a drawn card (both card sizes, plus a hook for mock cards). */
export const CARD_BOX_SELECTOR = ".uniform-card, .revealed-card-size, [data-motion-card]";

export interface Snapshot {
  cards: Map<string, Rect>;
  anchors: Map<string, AnchorRect>;
}

export const emptySnapshot = (): Snapshot => ({ cards: new Map(), anchors: new Map() });

function toRect(el: Element): Rect | undefined {
  const r = el.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0) return undefined;
  return { left: r.left, top: r.top, width: r.width, height: r.height };
}

/** The card box of an element carrying data-card-id (itself, or the card drawn inside it). */
export function cardBox(el: Element): Element {
  if (el.matches(CARD_BOX_SELECTOR)) return el;
  return el.querySelector(CARD_BOX_SELECTOR) ?? el;
}

/** Measure every [data-card-id], [data-anchor] and hand slot under `root`. */
export function measure(root: ParentNode | null): Snapshot {
  const snap = emptySnapshot();
  if (!root) return snap;
  root.querySelectorAll(`[${DATA_CARD_ID}]`).forEach((el) => {
    const id = el.getAttribute(DATA_CARD_ID);
    if (!id || snap.cards.has(id)) return;
    const r = toRect(cardBox(el));
    if (r) snap.cards.set(id, r);
  });
  root.querySelectorAll(`[${DATA_ANCHOR}]`).forEach((el) => {
    const key = el.getAttribute(DATA_ANCHOR);
    if (!key || snap.anchors.has(key)) return;
    const rect = toRect(el);
    if (!rect) return;
    const inner = el.querySelector(CARD_BOX_SELECTOR);
    const card = inner ? toRect(inner) : undefined;
    snap.anchors.set(key, card ? { rect, card } : { rect });
    // Hand slots of a seat, by index (an empty slot has no card id)
    const m = /^seat:(\d+)$/.exec(key);
    if (!m) return;
    el.querySelectorAll("[data-slot-index]").forEach((slot) => {
      const idx = Number(slot.getAttribute("data-slot-index"));
      if (!Number.isInteger(idx)) return;
      const k = slotKey(Number(m[1]), idx);
      if (snap.anchors.has(k)) return;
      const r = toRect(cardBox(slot));
      if (r) snap.anchors.set(k, { rect: r, card: r });
    });
  });
  return snap;
}

export interface RectCacheOptions {
  /** How long a vanished card keeps its last rect. Default 3000ms. */
  ttlMs?: number;
  now?: () => number;
}

export class RectCache {
  private current: Snapshot = emptySnapshot();
  private vanished = new Map<string, { rect: Rect; at: number }>();
  private readonly ttl: number;
  private readonly now: () => number;
  private readonly getRoot: () => ParentNode | null;

  constructor(root: () => ParentNode | null, opts: RectCacheOptions = {}) {
    this.getRoot = root;
    this.ttl = opts.ttlMs ?? 3000;
    this.now = opts.now ?? (() => Date.now());
  }

  /**
   * Measure now (or take a snapshot just measured). Cards that are gone keep their last rect
   * for the TTL.
   */
  update(measured?: Snapshot): Snapshot {
    const next = measured ?? measure(this.getRoot());
    const t = this.now();
    for (const [id, rect] of this.current.cards) {
      if (!next.cards.has(id)) this.vanished.set(id, { rect, at: t });
    }
    for (const id of next.cards.keys()) this.vanished.delete(id);
    this.prune(t);
    this.current = next;
    return next;
  }

  snapshot(): Snapshot {
    return this.current;
  }

  /** A card's last known rect: on screen now, or vanished less than the TTL ago. */
  card(id: string): Rect | undefined {
    const r = this.current.cards.get(id);
    if (r) return r;
    const v = this.vanished.get(id);
    if (v && this.now() - v.at <= this.ttl) return v.rect;
    return undefined;
  }

  anchor(key: string): AnchorRect | undefined {
    return this.current.anchors.get(key);
  }

  private prune(t: number) {
    for (const [id, v] of this.vanished) if (t - v.at > this.ttl) this.vanished.delete(id);
  }

  /** Re-measure on resize and when the tab becomes visible. Returns the detach function. */
  attach(win: Window = window): () => void {
    const onResize = () => this.update();
    const onVis = () => {
      if (!win.document.hidden) this.update();
    };
    win.addEventListener("resize", onResize);
    win.document.addEventListener("visibilitychange", onVis);
    return () => {
      win.removeEventListener("resize", onResize);
      win.document.removeEventListener("visibilitychange", onVis);
    };
  }
}

/**
 * The planner's view of one batch: `before` is the layout the move started from (measured when
 * the batch was published, before React committed it), `after` the layout it ends in. Missing
 * "before" cards fall back to the cache (including cards that vanished in the last 3 seconds).
 */
export function makeLookup(before: Snapshot, after: Snapshot, cache?: RectCache): RectLookup {
  return {
    card(id: string, when: When) {
      if (when === "after") return after.cards.get(id);
      return before.cards.get(id) ?? cache?.card(id);
    },
    anchor(key: string, when: When) {
      if (when === "after") return after.anchors.get(key);
      return before.anchors.get(key) ?? cache?.anchor(key);
    },
  };
}
