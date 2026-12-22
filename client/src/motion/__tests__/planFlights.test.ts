import { describe, it, expect } from "vitest";
import { buildKeyframes, ghostKind, planFlights, slotKey } from "../planFlights";
import type { AnchorRect, Rect, RectLookup, When } from "../planFlights";
import { PRESETS } from "../presets";
import type { Move } from "../types";

const r = (left: number, top: number, width = 60, height = 87): Rect => ({ left, top, width, height });

/** Fake page: card and anchor rects before and after the commit. */
function lookup(
  cards: { before?: Record<string, Rect>; after?: Record<string, Rect> },
  anchors: Record<string, AnchorRect> = {},
): RectLookup {
  return {
    card: (id: string, when: When) => (when === "before" ? cards.before : cards.after)?.[id],
    anchor: (key: string) => anchors[key],
  };
}

const ANCHORS: Record<string, AnchorRect> = {
  deck: { rect: r(400, 300, 70, 120), card: r(405, 300, 70, 101) },
  pile: { rect: r(500, 300, 70, 120), card: r(500, 300, 70, 101) },
  "seat:1": { rect: r(100, 20, 300, 200), card: r(110, 30, 40, 58) },
  "hold:1": { rect: r(150, 200, 120, 24) },
  "hold:0": { rect: r(450, 600, 120, 24) },
};

describe("planFlights", () => {
  const quick = PRESETS.quick;

  it("a face-down card landing on the pile turns over (flipMs); a seen face or a slot landing does not", () => {
    const L = lookup(
      { before: { c1: r(110, 30, 40, 58), c2: r(405, 300, 70, 101) }, after: { c1: r(500, 300, 70, 101), c2: r(500, 300, 70, 101) } },
      ANCHORS,
    );
    const back: Move = { kind: "eliminate", cardId: "c1", from: { seat: 1, slot: 0 }, to: "pile", faceUpForMe: false };
    const seen: Move = { kind: "discard", cardId: "c2", from: { hold: 0 }, to: "pile", faceUpForMe: true };
    const [fb, fs] = planFlights([back, seen], L, quick);
    expect(fb.flipMs).toBe(quick.flipMs);
    expect(fs.flipMs).toBeUndefined();
  });

  it("flies a card from its old rect to its new rect and scales between the sizes", () => {
    const moves: Move[] = [
      { kind: "replace", leg: "out", cardId: "c1", from: { seat: 1, slot: 0 }, to: "pile", faceUpForMe: false },
    ];
    const [f] = planFlights(moves, lookup({ before: { c1: r(110, 30, 40, 58) }, after: { c1: r(500, 300, 70, 101) } }, ANCHORS), quick, { seq: 7 });
    expect(f.key).toBe("7:0");
    expect(f.fromRect).toEqual(r(110, 30, 40, 58));
    expect(f.toRect).toEqual(r(500, 300, 70, 101));
    expect(f.scale.x).toBeCloseTo(70 / 40);
    expect(f.scale.y).toBeCloseTo(101 / 58);
    expect(f.duration).toBe(quick.durationMs);
    expect(f.arc).toBe(quick.arcPx);
    expect(f.delay).toBe(0);
  });

  describe("face-down rule", () => {
    it("flies face down whenever origin and destination differ and the viewer did not see the face", () => {
      const moves: Move[] = [
        { kind: "eliminate", cardId: "e", from: { seat: 1, slot: 2 }, to: "pile", faceUpForMe: false },
        { kind: "swap", cardId: "s1", from: { seat: 1, slot: 0 }, to: { seat: 2, slot: 1 }, faceUpForMe: false },
        { kind: "penalty", cardId: "p", from: "deck", to: { seat: 1, slot: 4 }, faceUpForMe: false },
      ];
      const fl = planFlights(
        moves,
        lookup({ before: { e: r(0, 0), s1: r(100, 0) }, after: { e: r(500, 300), s1: r(300, 300), p: r(200, 200) } }, ANCHORS),
        quick,
      );
      expect(fl).toHaveLength(3);
      for (const f of fl) expect(f.ghost).toBe("back");
    });

    it("clones the face only when faceUpForMe", () => {
      const discard: Move = { kind: "discard", cardId: "d", from: { hold: 0 }, to: "pile", faceUpForMe: true };
      const [f] = planFlights([discard], lookup({ before: { d: r(405, 300) }, after: { d: r(500, 300) } }, ANCHORS), quick);
      expect(f.ghost).toBe("clone");
      expect(ghostKind({ ...discard, faceUpForMe: false })).toBe("back");
    });

    it("an opponent's draw (no card id) flies a back from the deck to their hold, at the deck card's size", () => {
      const draw: Move = { kind: "draw", cardId: null, from: "deck", to: { hold: 1 }, faceUpForMe: false };
      const [f] = planFlights([draw], lookup({}, ANCHORS), quick);
      expect(f.ghost).toBe("back");
      expect(f.fromRect).toEqual(ANCHORS.deck.card);
      // centred in the name plate, at the deck card's size
      expect(f.toRect.width).toBe(70);
      expect(f.toRect.left + f.toRect.width / 2).toBe(150 + 60);
      expect(f.toRect.top + f.toRect.height / 2).toBe(200 + 12);
    });
  });

  it("staggers a deal by order", () => {
    const moves: Move[] = [0, 1, 2].map((order) => ({
      kind: "deal" as const,
      cardId: `d${order}`,
      from: "deck" as const,
      to: { seat: 1, slot: order },
      faceUpForMe: false,
      order,
    }));
    const fl = planFlights(
      moves,
      lookup({ after: { d0: r(110, 30, 40, 58), d1: r(160, 30, 40, 58), d2: r(110, 100, 40, 58) } }, ANCHORS),
      quick,
      { staggerMs: 50 },
    );
    expect(fl.map((f) => f.delay)).toEqual([0, 50, 100]);
    // a deal always starts at the deck, never at the card's own (new) rect
    for (const f of fl) expect(f.fromRect).toEqual(ANCHORS.deck.card);
  });

  it("a reshuffle flies a few staggered synthetic backs from the pile to the deck", () => {
    const move: Move = { kind: "reshuffle", cardId: null, from: "pile", to: "deck", faceUpForMe: false, count: 12 };
    const fl = planFlights([move], lookup({}, ANCHORS), PRESETS.showy, { seq: 3, maxReshuffleBacks: 4, staggerMs: 30 });
    expect(fl).toHaveLength(4);
    expect(fl.map((f) => f.delay)).toEqual([0, 30, 60, 90]);
    expect(new Set(fl.map((f) => f.key)).size).toBe(4);
    for (const f of fl) {
      expect(f.ghost).toBe("back");
      expect(f.cardId).toBeNull();
      expect(f.fromRect).toEqual(ANCHORS.pile.card);
      expect(f.toRect).toEqual(ANCHORS.deck.card);
    }
  });

  it("gives no flight to cards that only shifted with the layout", () => {
    // c2 moved on screen (layout shift) but is in no Move; c1's Move measures the same at both ends
    const moves: Move[] = [
      { kind: "transfer", cardId: "c1", from: { seat: 1, slot: 0 }, to: { seat: 1, slot: 0 }, faceUpForMe: false },
    ];
    const fl = planFlights(
      moves,
      lookup({ before: { c1: r(10, 10), c2: r(0, 0) }, after: { c1: r(11, 10), c2: r(300, 300) } }, ANCHORS),
      quick,
    );
    expect(fl).toEqual([]);
  });

  it("skips a move whose ends cannot be found", () => {
    const moves: Move[] = [{ kind: "swap", cardId: "x", from: { seat: 5, slot: 0 }, to: { seat: 6, slot: 0 }, faceUpForMe: false }];
    expect(planFlights(moves, lookup({}, {}), quick)).toEqual([]);
  });

  it("falls back to the slot, then the seat, when the card id is not on screen before", () => {
    const moves: Move[] = [{ kind: "eliminate", cardId: "q", from: { seat: 1, slot: 3 }, to: "pile", faceUpForMe: false }];
    const anchors = { ...ANCHORS, [slotKey(1, 3)]: { rect: r(160, 100, 40, 58), card: r(160, 100, 40, 58) } };
    const [f] = planFlights(moves, lookup({ after: { q: r(500, 300, 70, 101) } }, anchors), quick);
    expect(f.fromRect).toEqual(r(160, 100, 40, 58));
    const [g] = planFlights(moves, lookup({ after: { q: r(500, 300, 70, 101) } }, ANCHORS), quick);
    expect(g.fromRect.width).toBe(40); // centred in the seat at its card size
  });

  it("showy tilts towards the direction of travel and overshoots; quick does neither", () => {
    const m: Move = { kind: "eliminate", cardId: "e", from: { seat: 1, slot: 0 }, to: "pile", faceUpForMe: false };
    const lk = lookup({ before: { e: r(600, 0) }, after: { e: r(100, 300) } }, ANCHORS);
    const [s] = planFlights([m], lk, PRESETS.showy);
    expect(s.rotate).toBe(-PRESETS.showy.tiltDeg);
    expect(s.overshoot).toBe(PRESETS.showy.overshoot);
    const [q] = planFlights([m], lk, quick);
    expect(q.rotate).toBe(0);
    expect(q.overshoot).toBe(0);
  });
});

describe("buildKeyframes", () => {
  it("animates only transform, starts at identity and lands on the target box", () => {
    const [f] = planFlights(
      [{ kind: "eliminate", cardId: "e", from: { seat: 1, slot: 0 }, to: "pile", faceUpForMe: false }],
      lookup({ before: { e: r(0, 0, 40, 58) }, after: { e: r(200, 100, 80, 116) } }),
      PRESETS.quick,
    );
    const kf = buildKeyframes(f);
    for (const k of kf) expect(Object.keys(k).sort()).toEqual(["offset", "transform"]);
    expect(kf[0].transform).toBe("translate(0.00px, 0.00px) scale(1.0000, 1.0000)");
    // centre to centre: (240, 158) - (20, 29)
    expect(kf[kf.length - 1].transform).toBe("translate(220.00px, 129.00px) scale(2.0000, 2.0000)");
    // the arc lifts the middle above the straight line
    const mid = kf[5].transform.match(/translate\(([-\d.]+)px, ([-\d.]+)px\)/)!;
    expect(Number(mid[2])).toBeLessThan(129 / 2);
  });
});
