import { describe, it, expect } from "vitest";
import { blockSize, layoutTableAnyCount, overlaps, type Rect } from "../tableLayout";
import { peekBoxSize, peekPlacement } from "../closeUpSize";

describe("opponents' penalty columns widen their block (cards keep the table size)", () => {
  it("blockSize grows by one card and one 4px gap per column", () => {
    expect(blockSize(60).w).toBe(2 * 60 + 4 + 6);
    expect(blockSize(60, 3).w - blockSize(60).w).toBe(60 + 4);
  });

  for (const [W, H] of [[1440, 900], [1280, 800], [1024, 600]] as const) {
    for (const n of [2, 4, 6]) {
      it(`${W}x${H} n=${n}: one opponent with 6 cards keeps everyone's card size`, () => {
        const base = layoutTableAnyCount(W, H, n);
        const pen = layoutTableAnyCount(W, H, n, { seatCols: [3] });
        expect(pen.cardW).toBe(base.cardW);
        expect(pen.seatCols).toEqual([3]);
      });
    }
  }

  for (const [W, H] of [[1440, 900], [390, 844], [360, 640]] as const) {
    for (const n of [2, 4, 6]) {
      it(`${W}x${H} n=${n}: every opponent at 6 cards, the blocks never overlap and never scroll`, () => {
        const r = layoutTableAnyCount(W, H, n, { seatCols: Array(n - 1).fill(3) });
        expect(r.fit).not.toBe("overflow");
        const rects: Rect[] = r.seats.map((s, i) => {
          const b = blockSize(r.cardW, r.seatCols?.[i] ?? 2);
          return { x: s.cx - b.w / 2, y: s.cy - b.h / 2, w: b.w, h: b.h };
        });
        for (const a of rects) {
          expect(a.x).toBeGreaterThanOrEqual(0);
          expect(a.x + a.w).toBeLessThanOrEqual(W);
          expect(overlaps(a, r.zone)).toBe(false);
        }
        rects.forEach((a, i) => rects.slice(i + 1).forEach((b) => expect(overlaps(a, b)).toBe(false)));
      });
    }
  }

  it("a 2-column seat sits exactly where it did when another seat widens", () => {
    const base = layoutTableAnyCount(1440, 900, 4);
    const pen = layoutTableAnyCount(1440, 900, 4, { seatCols: [2, 3, 2] });
    expect(pen.seats[0]).toEqual(base.seats[0]);
    expect(pen.seats[2]).toEqual(base.seats[2]);
  });
});

describe("9/10 peek callout never covers a hand", () => {
  const bounds = { x: 8, y: 80, w: 1264, h: 712 };
  it("fits clear of the hands at the largest size it can, nearest the piles", () => {
    const avoid = [
      { x: 40, y: 80, w: 190, h: 270 },
      { x: 1050, y: 80, w: 190, h: 270 },
      { x: 400, y: 495, w: 480, h: 290 },
    ];
    const p = peekPlacement({ maxCardW: 140, minCardW: 56, center: { x: 640, y: 280 }, bounds, avoid });
    expect(p.clear).toBe(true);
    const box = { x: p.left, y: p.top, ...peekBoxSize(p.cardW) };
    for (const r of avoid) {
      const m = 12;
      const hit = box.x < r.x + r.w + m && r.x - m < box.x + box.w && box.y < r.y + r.h + m && r.y - m < box.y + box.h;
      expect(hit).toBe(false);
    }
  });

  it("says when nothing fits, so the board lets taps through it", () => {
    const p = peekPlacement({ maxCardW: 140, minCardW: 56, center: { x: 640, y: 400 }, bounds, avoid: [bounds] });
    expect(p.clear).toBe(false);
  });
});
