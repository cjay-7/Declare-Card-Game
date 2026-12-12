import { describe, it, expect } from "vitest";
import {
  layoutTable,
  layoutTableAnyCount,
  handoffLayout,
  blockSize,
  deckBlockSize,
  cardH,
  overlaps,
  viewParams,
  ownCardWidth,
  MIN_CARD,
  TAP,
  type Rect,
  type TableLayout,
} from "../../utils/tableLayout";

// Reference outputs from the handoff (code/tableLayout.ts comments + DESIGN.md), opponent card
// width for n = 2..6 and your own card width. Tolerance 2px as in the acceptance checklist.
// These pin the handoff search itself (handoffLayout); what layoutTable returns on phones may be
// larger (D5 / D6), see PHONE_REFERENCE below.
const REFERENCE: Array<[number, number, number[], number]> = [
  [390, 844, [70, 70, 54, 54, 54], 70],
  [360, 740, [65, 65, 47, 47, 43], 65],
  [820, 1180, [96, 96, 96, 96, 90], 96],
  [1180, 820, [76, 90, 76, 90, 76], 90],
  [1280, 720, [59, 79, 59, 79, 59], 79],
  [1440, 900, [88, 99, 88, 99, 88], 99],
  [1920, 1080, [117, 119, 117, 119, 117], 119],
];

describe("tableLayout reference outputs (handoff v2)", () => {
  for (const [W, H, widths, you] of REFERENCE) {
    widths.forEach((expected, i) => {
      const n = i + 2;
      it(`${W}x${H} n=${n} -> opponent ${expected}px, you ${you}px (handoff search)`, () => {
        const r = handoffLayout(W, H, n);
        expect(r).not.toBeNull();
        expect(Math.abs(r!.cardW - expected)).toBeLessThanOrEqual(2);
        expect(r!.youCardW).toBe(you);
        expect(r!.fit).toBe("strict");
      });
      it(`${W}x${H} n=${n}: layoutTable never gives smaller opponent cards than the handoff`, () => {
        const r = layoutTable(W, H, n);
        expect(r.cardW).toBeGreaterThanOrEqual(expected - 2);
        expect(r.fit).not.toBe("overflow");
      });
    });
  }

  it("the DESIGN.md table: phone / tablet / desktop", () => {
    const pick = (W: number, H: number) => [2, 3, 4, 5, 6].map((n) => layoutTable(W, H, n).cardW);
    expect(pick(390, 844)).toEqual([70, 70, 54, 54, 54]);
    // 360x740: D5 lifts n=4 from 47 to 49 and n=6 from 43 to 47 (the piles leave the centre line)
    expect(pick(360, 740)).toEqual([65, 65, 49, 47, 47]);
    // 360x640: D5 lifts n=4 from 47 to 49; D6 lifts n=5 and n=6 from 41 to the 44px tap size
    expect(pick(360, 640)).toEqual([51, 51, 49, 44, 44]);
    expect(pick(1180, 820)).toEqual([76, 90, 76, 90, 76]);
    expect(pick(1440, 900)).toEqual([88, 99, 88, 99, 88]);
  });

  it("card aspect is 18:26", () => {
    expect(cardH(18)).toBe(26);
    expect(cardH(90)).toBeCloseTo(130, 10);
  });

  it("rejects player counts outside 2..6; layoutTableAnyCount takes 7-8", () => {
    expect(() => layoutTable(390, 844, 1)).toThrow();
    expect(() => layoutTable(390, 844, 7)).toThrow();
    const seven = layoutTableAnyCount(390, 844, 7);
    expect(seven.seats).toHaveLength(6);
    expect(layoutTableAnyCount(390, 844, 8).seats).toHaveLength(7);
  });

  it("seats are in turn order: seats[0] is on your left (clockwise), last on your right", () => {
    for (const n of [3, 4, 5, 6]) {
      const r = layoutTable(1440, 900, n);
      expect(r.seats[0].cx).toBeLessThan(720);
      expect(r.seats[n - 2].cx).toBeGreaterThan(720);
    }
  });

  it("landscape tablets and desktops flank; portrait does not", () => {
    expect(layoutTable(1440, 900, 4).flank).toBe(true);
    expect(layoutTable(390, 844, 4).flank).toBe(false);
    expect(layoutTable(820, 1180, 4).flank).toBe(false);
  });
});

// ---- Invariants over a grid of sizes ---------------------------------------------------

const VIEWPORTS: Array<[number, number]> = [
  [360, 740], [390, 844], [820, 1180], [1180, 820], [1280, 720], [1440, 900], [1920, 1080],
  // hard short cases
  [1024, 600], [800, 480], [360, 640], [390, 700],
  // extra grid points
  [375, 667], [412, 915], [768, 1024], [1024, 768], [1366, 768], [1536, 864], [2560, 1440],
];

function rectsOf(r: TableLayout) {
  const b = blockSize(r.cardW);
  const seats: Rect[] = r.seats.map((s) => ({ x: s.cx - b.w / 2, y: s.cy - b.h / 2, w: b.w, h: b.h }));
  const d = deckBlockSize(r.deck.cardW);
  const deck: Rect = { x: r.deck.cx - d.w / 2, y: r.deck.cy - d.h / 2, w: d.w, h: d.h };
  return { seats, deck, zone: r.zone };
}

describe("tableLayout invariants, n = 2..6", () => {
  for (const [W, H] of VIEWPORTS) {
    for (let n = 2; n <= 6; n++) {
      it(`${W}x${H} n=${n}: fits, no overlap, inside the viewport, cards >= ${MIN_CARD}px`, () => {
        const r = layoutTable(W, H, n);
        const { seats, deck, zone } = rectsOf(r);
        const all = [...seats, deck, zone];
        const top = viewParams(W, H).top;
        expect(r.fit).not.toBe("overflow");
        for (const rect of all) {
          expect(rect.x).toBeGreaterThanOrEqual(0);
          expect(rect.y).toBeGreaterThanOrEqual(top - 1);
          expect(rect.x + rect.w).toBeLessThanOrEqual(W);
          expect(rect.y + rect.h).toBeLessThanOrEqual(H - 15);
        }
        for (let i = 0; i < all.length; i++)
          for (let j = i + 1; j < all.length; j++) expect(overlaps(all[i], all[j])).toBe(false);
        expect(seats).toHaveLength(n - 1);
        expect(r.cardW).toBeGreaterThanOrEqual(MIN_CARD);
        // every opponent card is a tap target (Q / K / 9 / 10 / eliminate): >= 44px on every grid size
        expect(r.cardW).toBeGreaterThanOrEqual(TAP);
        expect(r.deck.cardW).toBeGreaterThanOrEqual(MIN_CARD);
        expect(r.youCardW).toBeGreaterThanOrEqual(r.cardW);
        expect(r.youCardW).toBeGreaterThanOrEqual(MIN_CARD);
      });
    }
  }
});

// Phones (portrait, < 768px wide): D5 and D6 change the result only where they help, and never
// shrink the piles below what the handoff search gave them.
const PHONE_REFERENCE: Array<[number, number, number, number, TableLayout["fit"]]> = [
  // W, H, n, opponent card, fit
  [360, 740, 4, 49, "phone"], // handoff 47: the piles move beside the top seat
  [360, 740, 6, 47, "phone"], // handoff 43
  [360, 640, 4, 49, "phone"], // handoff 47
  [375, 667, 4, 52, "phone"], // handoff 50
  [360, 640, 5, 44, "relaxed"], // was 41 (handoff: none): your hand gives 6px so theirs reach TAP
  [360, 640, 6, 44, "relaxed"], // was 41
  [390, 844, 6, 54, "strict"], // width-bound: three 2-card columns already fill 390px
];

describe("phone passes (D5 piles off the centre line, D6 tap-size opponents)", () => {
  it.each(PHONE_REFERENCE)("%ix%i n=%i -> opponent %ipx (%s)", (W, H, n, w, fit) => {
    const r = layoutTable(W, H, n);
    expect(r.cardW).toBe(w);
    expect(r.fit).toBe(fit);
  });

  it("D5 never shrinks the pile card below the handoff's pile card", () => {
    for (const [W, H] of VIEWPORTS) {
      for (let n = 2; n <= 6; n++) {
        const r = layoutTable(W, H, n);
        if (r.fit !== "phone") continue;
        const h = handoffLayout(W, H, n)!;
        expect(r.cardW).toBeGreaterThan(h.cardW);
        expect(r.deck.cardW).toBeGreaterThanOrEqual(h.deck.cardW);
        expect(r.youCardW).toBe(h.youCardW);
      }
    }
  });

  it("D5 is phones only: landscape tablets and desktops keep the handoff result", () => {
    for (const [W, H] of [[1180, 820], [1280, 720], [1440, 900], [820, 1180]] as const)
      for (let n = 2; n <= 6; n++) expect(layoutTable(W, H, n).fit).not.toBe("phone");
  });

  it("D6 keeps your own cards at least as big as theirs and the pile at TAP or more", () => {
    const r = layoutTable(360, 640, 6);
    expect(r.youCardW).toBeGreaterThanOrEqual(r.cardW);
    expect(r.youCardW).toBeLessThan(viewParams(360, 640).youW);
    expect(r.deck.cardW).toBeGreaterThanOrEqual(TAP);
  });
});

describe("local deviations only apply where the handoff formula does not fit", () => {
  it.each([
    [1024, 600, 2], [1024, 600, 4], [1024, 600, 6],
    [800, 480, 2], [800, 480, 4], [800, 480, 6],
    [390, 700, 6], [360, 640, 6],
  ])("%ix%i n=%i uses the relaxed pass and still keeps cards >= 40px", (W, H, n) => {
    const r = layoutTable(W, H, n);
    expect(r.fit).toBe("relaxed");
    expect(r.cardW).toBeGreaterThanOrEqual(MIN_CARD);
  });

  it("1024x600 n=4: the piles leave the centre line instead of shrinking everything to 40px", () => {
    const r = layoutTable(1024, 600, 4);
    expect(r.cardW).toBe(66);
    expect(r.deck.cx).not.toBe(512);
  });

  it("a lower floor (round over: cards are not tapped) still fits a short phone above a results sheet", () => {
    expect(layoutTable(360, 425, 6).fit).toBe("overflow");
    const r = layoutTable(360, 425, 6, { minCard: 20 });
    expect(r.fit).not.toBe("overflow");
    expect(r.cardW).toBeGreaterThanOrEqual(20);
  });

  it("an impossible size reports overflow instead of throwing", () => {
    const r = layoutTableAnyCount(200, 200, 8);
    expect(r.fit).toBe("overflow");
    expect(r.seats).toHaveLength(7);
  });
});

// Penalty cards: your hand stays two rows and opens columns on the right. Your panel grows
// to fit them at full size where it can (landscape); on phones it is already full width, so
// the cards shrink just enough to fit between the label and Declare.
describe("your panel grows with penalty columns (ownCols)", () => {
  for (const [W, H] of VIEWPORTS) {
    for (let n = 2; n <= 6; n++) {
      for (const cols of [3, 4]) {
        it(`${W}x${H} n=${n} cols=${cols}: still fits with no overlap`, () => {
          const r = layoutTable(W, H, n, { ownCols: cols });
          const { seats, deck, zone } = rectsOf(r);
          const all = [...seats, deck, zone];
          expect(r.fit).not.toBe("overflow");
          for (const rect of all) {
            expect(rect.x).toBeGreaterThanOrEqual(0);
            expect(rect.x + rect.w).toBeLessThanOrEqual(W);
            expect(rect.y + rect.h).toBeLessThanOrEqual(H - 15);
          }
          for (let i = 0; i < all.length; i++)
            for (let j = i + 1; j < all.length; j++) expect(overlaps(all[i], all[j])).toBe(false);
          // the hand fits inside the panel, with room for the label and Declare
          const { w, gap } = ownCardWidth(r, cols);
          expect(w).toBeGreaterThanOrEqual(MIN_CARD);
          expect(w).toBeLessThanOrEqual(r.youCardW);
          expect(cols * w + (cols - 1) * gap + 40 + 2 * 56 + 4).toBeLessThanOrEqual(zone.w + 0.5);
        });
      }
    }
  }

  it("landscape: the panel widens by one card + gap per extra column, cards keep full size", () => {
    const two = layoutTable(1440, 900, 4);
    const three = layoutTable(1440, 900, 4, { ownCols: 3 });
    expect(three.zone.w).toBeCloseTo(two.zone.w + three.youCardW + 8, 0);
    expect(ownCardWidth(three, 3)).toEqual({ w: three.youCardW, gap: 8 });
  });

  it("phone: the panel cannot widen, so the cards shrink to fit", () => {
    const r = layoutTable(390, 844, 2, { ownCols: 3 });
    expect(r.zone.w).toBe(layoutTable(390, 844, 2).zone.w);
    expect(ownCardWidth(r, 3).w).toBeLessThan(r.youCardW);
  });

  it("two columns: nothing changes", () => {
    expect(layoutTable(1280, 720, 4, { ownCols: 2 })).toEqual(layoutTable(1280, 720, 4));
    const r = layoutTable(390, 844, 3);
    expect(ownCardWidth(r, 2)).toEqual({ w: r.youCardW, gap: 8 });
  });
});
