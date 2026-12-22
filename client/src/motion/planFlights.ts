// client/src/motion/planFlights.ts
// The pure flight planner: Moves + measured rects + a preset in, flight specs out. No DOM.
//
// A flight is a ghost card that travels from where the card was (fromRect, measured before
// the commit) to where it is now (toRect, measured after). Only Moves fly: a card that merely
// shifted with the layout is never in a Move, and a Move whose two ends measure the same gets
// no flight either.
import { anchorValue, isSlot } from "./types";
import type { Anchor, Move, PresetSpec } from "./types";

/** A viewport rect (getBoundingClientRect, in CSS px). */
export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export type When = "before" | "after";

/**
 * What the planner may ask about the page. Anchor keys are data-anchor values ("deck", "pile",
 * "seat:<i>", "hold:<i>") plus "slot:<seat>:<index>" for a hand slot (see slotKey).
 *
 * A card rect is the card box itself. An anchor rect is the anchor element's box; `card` is
 * the box of the first card drawn inside it, when there is one (the deck's back, the pile's
 * top card, a seat's first slot), and gives the ghost its size at that end.
 */
export interface RectLookup {
  card(id: string, when: When): Rect | undefined;
  anchor(key: string, when: When): AnchorRect | undefined;
}

export interface AnchorRect {
  rect: Rect;
  card?: Rect;
}

/** The anchor key of a hand slot. */
export const slotKey = (seat: number, slot: number) => `slot:${seat}:${slot}`;

export interface FlightSpec {
  /** Unique per flight: `<seq>:<index in batch>[:<copy>]`. */
  key: string;
  move: Move;
  /** The card being flown (null for an opponent's draw and reshuffle backs). */
  cardId: string | null;
  /** Ghost box at the start. The ghost is laid out at this size. */
  fromRect: Rect;
  /** Ghost box at landing. */
  toRect: Rect;
  /** End scale relative to fromRect (toRect size / fromRect size). */
  scale: { x: number; y: number };
  /** Height of the arc at the middle of the flight, px (upwards). */
  arc: number;
  /** Start delay, ms (deal and reshuffle stagger). */
  delay: number;
  /** Flight time, ms. */
  duration: number;
  /** "clone" copies the face the viewer saw at the origin; "back" flies a face-down card. */
  ghost: "clone" | "back";
  /** Peak tilt, degrees, signed by the direction of travel (0 = none). */
  rotate: number;
  /** Landing overshoot, as a fraction of the card's width (0 = none). */
  overshoot: number;
  /**
   * Set when a face-down ghost lands on the face-up pile: on landing the real top card turns
   * over (.motion-flip) for this long. The pile's top card is public, so nothing is revealed.
   */
  flipMs?: number;
}

export interface PlanOptions {
  /** seq of the batch, used in keys. */
  seq?: number;
  /** Delay between two dealt (or reshuffled) cards. Default: 12% of the preset's duration. */
  staggerMs?: number;
  /** How many synthetic backs a reshuffle flies at most. Default 5. */
  maxReshuffleBacks?: number;
  /** Ends closer than this (px, and size within this) count as "did not move". Default 2. */
  epsilon?: number;
}

/** Card-sized box centred in `outer`. */
function centred(outer: Rect, w: number, h: number): Rect {
  return { left: outer.left + (outer.width - w) / 2, top: outer.top + (outer.height - h) / 2, width: w, height: h };
}

/** Candidates for an end with no card element, most specific first. */
function anchorKeysOf(a: Anchor): string[] {
  return isSlot(a) ? [slotKey(a.seat, a.slot), anchorValue(a)] : [anchorValue(a)];
}

type End = { rect: Rect; exact: boolean };

/**
 * Locate one end of a move. `exact` is true when the rect is a card box (the card itself, a
 * slot, or the card drawn inside the anchor); false for a bare anchor box (a seat block, a name
 * plate), which the ghost is centred in at the other end's size.
 */
function locate(lookup: RectLookup, cardId: string | null, a: Anchor, when: When, useCard: boolean): End | undefined {
  if (useCard && cardId) {
    const r = lookup.card(cardId, when);
    if (r) return { rect: r, exact: true };
  }
  const keys = anchorKeysOf(a);
  for (const k of keys) {
    const ar = lookup.anchor(k, when) ?? lookup.anchor(k, when === "before" ? "after" : "before");
    if (!ar) continue;
    // A slot entry is a card box. The deck and the pile draw their card inside the anchor.
    if (k.startsWith("slot:")) return { rect: ar.card ?? ar.rect, exact: true };
    if ((a === "deck" || a === "pile") && ar.card) return { rect: ar.card, exact: true };
    // Seat or hold: centre at the size of a card drawn there, if any
    if (ar.card) return { rect: centred(ar.rect, ar.card.width, ar.card.height), exact: true };
    return { rect: ar.rect, exact: false };
  }
  return undefined;
}

function sameRect(a: Rect, b: Rect, eps: number): boolean {
  return (
    Math.abs(a.left - b.left) <= eps &&
    Math.abs(a.top - b.top) <= eps &&
    Math.abs(a.width - b.width) <= eps &&
    Math.abs(a.height - b.height) <= eps
  );
}

/**
 * The ghost shows a face only when the viewer saw that face at the origin (faceUpForMe) and has
 * a card id to clone. Every other flight between two different places flies face down.
 */
export function ghostKind(move: Move): "clone" | "back" {
  if (move.cardId === null) return "back";
  return move.faceUpForMe ? "clone" : "back";
}

/** Plan the flights of one batch. Moves whose ends cannot be located are skipped. */
export function planFlights(
  moves: readonly Move[],
  lookup: RectLookup,
  preset: PresetSpec,
  opts: PlanOptions = {},
): FlightSpec[] {
  const seq = opts.seq ?? 0;
  const eps = opts.epsilon ?? 2;
  const stagger = opts.staggerMs ?? Math.round(preset.durationMs * 0.12);
  const maxBacks = opts.maxReshuffleBacks ?? 5;
  const out: FlightSpec[] = [];

  moves.forEach((move, i) => {
    // The origin: where the card was before the commit. The pile's old top card is not the card
    // that leaves the pile on a reshuffle, and the deck holds no ids, so those use the anchor.
    const from = locate(lookup, move.cardId, move.from, "before", move.from !== "deck");
    // The destination: where the card is now.
    const to = locate(lookup, move.cardId, move.to, "after", move.to !== "deck");
    if (!from || !to) return;

    // A bare anchor end takes the other end's size, centred in the anchor.
    let fromRect = from.rect;
    let toRect = to.rect;
    if (!from.exact && to.exact) fromRect = centred(from.rect, to.rect.width, to.rect.height);
    if (!to.exact && from.exact) toRect = centred(to.rect, from.rect.width, from.rect.height);
    if (!from.exact && !to.exact) return; // no card size known at either end

    if (sameRect(fromRect, toRect, eps)) return; // nothing to see

    const dx = toRect.left + toRect.width / 2 - (fromRect.left + fromRect.width / 2);
    const base: Omit<FlightSpec, "key" | "delay"> = {
      move,
      cardId: move.cardId,
      fromRect,
      toRect,
      scale: {
        x: fromRect.width > 0 ? toRect.width / fromRect.width : 1,
        y: fromRect.height > 0 ? toRect.height / fromRect.height : 1,
      },
      arc: preset.arcPx,
      duration: preset.durationMs,
      ghost: ghostKind(move),
      rotate: preset.tiltDeg === 0 ? 0 : dx < 0 ? -preset.tiltDeg : preset.tiltDeg,
      overshoot: preset.overshoot,
      ...(move.to === "pile" && ghostKind(move) === "back" ? { flipMs: preset.flipMs } : {}),
    };

    if (move.kind === "reshuffle") {
      const n = Math.max(1, Math.min(maxBacks, move.count));
      for (let c = 0; c < n; c++) out.push({ ...base, key: `${seq}:${i}:${c}`, delay: c * stagger });
      return;
    }
    const delay = move.kind === "deal" ? move.order * stagger : 0;
    out.push({ ...base, key: `${seq}:${i}`, delay });
  });

  return out;
}

/** A type alias (not an interface) so it is assignable to the DOM's Keyframe. */
export type FlightKeyframe = {
  transform: string;
  opacity?: number;
  offset: number;
};

/**
 * Keyframes for one flight. The ghost is laid out at fromRect with its transform origin at its
 * centre; it translates to toRect while scaling to toRect's size, rising `arc` px at the middle (a sampled
 * parabola, so the path is smooth under any easing), tilting by `rotate` at the middle and,
 * with an overshoot, running a little past the target before settling.
 */
export function buildKeyframes(spec: FlightSpec, samples = 10): FlightKeyframe[] {
  const { fromRect: f, toRect: t, scale, arc, rotate, overshoot } = spec;
  const dx = t.left + t.width / 2 - (f.left + f.width / 2);
  const dy = t.top + t.height / 2 - (f.top + f.height / 2);
  const len = Math.hypot(dx, dy) || 1;
  const frames: FlightKeyframe[] = [];
  const settleAt = overshoot > 0 ? 0.86 : 1;
  for (let s = 0; s <= samples; s++) {
    const p = s / samples; // overall progress
    // Travel reaches the target at settleAt (plus the overshoot), then settles back.
    let k: number;
    if (p <= settleAt) k = (p / settleAt) * (1 + overshoot * (f.width / len));
    else k = 1 + overshoot * (f.width / len) * (1 - (p - settleAt) / (1 - settleAt));
    const kk = Math.min(1, p / settleAt);
    const lift = arc * 4 * kk * (1 - kk);
    const x = dx * k;
    const y = dy * k - lift;
    const sx = 1 + (scale.x - 1) * kk;
    const sy = 1 + (scale.y - 1) * kk;
    const r = rotate * Math.sin(Math.PI * kk);
    const rot = r === 0 ? "" : ` rotate(${r.toFixed(2)}deg)`;
    frames.push({
      offset: p,
      transform: `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})${rot}`,
    });
  }
  return frames;
}
