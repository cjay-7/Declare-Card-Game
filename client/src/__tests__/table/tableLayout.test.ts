import { describe, it, expect } from "vitest";
import {
  layoutTable,
  layoutTableAnyCount,
  blockSize,
  deckBlockSize,
  cardH,
  overlaps,
  viewParams,
  MIN_CARD,
  type Rect,
  type TableLayout,
} from "../../utils/tableLayout";

// Reference outputs from the handoff (code/tableLayout.ts comments + DESIGN.md), opponent card
// width for n = 2..6 and your own card width. Tolerance 2px as in the acceptance checklist.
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
      it(`${W}x${H} n=${n} -> opponent ${expected}px, you ${you}px (strict pass)`, () => {
        const r = layoutTable(W, H, n);
        expect(Math.abs(r.cardW - expected)).toBeLessThanOrEqual(2);
        expect(r.youCardW).toBe(you);
        expect(r.fit).toBe("strict");
      });
    });
  }

  it("the DESIGN.md table: phone / tablet / desktop", () => {
    const pick = (W: number, H: number) => [2, 3, 4, 5, 6].map((n) => layoutTable(W, H, n).cardW);
    expect(pick(390, 844)).toEqual([70, 70, 54, 54, 54]);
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
        expect(r.deck.cardW).toBeGreaterThanOrEqual(MIN_CARD);
        expect(r.youCardW).toBeGreaterThanOrEqual(r.cardW);
        expect(r.youCardW).toBeGreaterThanOrEqual(MIN_CARD);
      });
    }
  }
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
