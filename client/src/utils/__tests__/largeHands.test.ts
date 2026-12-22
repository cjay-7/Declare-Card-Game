import { describe, it, expect } from "vitest";
import { blockSize, layoutTableAnyCount, overlaps, type Rect } from "../tableLayout";
import { handColumns } from "../handGrid";

// Very large opponent hands (many wrong eliminations) on phone screens. A seat either widens for
// its extra columns or, when that cannot fit, keeps its 2x2 footprint and its cards shrink inside
// it (table.css: .hand-grid[data-extra-cols]:not([data-grow])). Either way no seat may overlap
// another seat, your panel, or the screen edge.
const sizes = [[390, 844], [375, 667], [360, 640]] as const;
const handSizes = [4, 6, 8, 10, 12, 14, 16];

describe("large opponent hands on phones", () => {
  for (const [W, H] of sizes) {
    for (const n of [2, 3, 4, 5, 6]) {
      for (const cards of handSizes) {
        it(`${W}x${H} n=${n}: every opponent holds ${cards} cards`, () => {
          const cols = handColumns(cards);
          const r = layoutTableAnyCount(W, H, n, { seatCols: Array(n - 1).fill(cols) });
          const rects: Rect[] = r.seats.map((s, i) => {
            const b = blockSize(r.cardW, r.seatCols?.[i] ?? 2);
            return { x: s.cx - b.w / 2, y: s.cy - b.h / 2, w: b.w, h: b.h };
          });
          for (const a of rects) {
            expect(a.x).toBeGreaterThanOrEqual(0);
            expect(a.x + a.w).toBeLessThanOrEqual(W);
            expect(a.y).toBeGreaterThanOrEqual(0);
            expect(overlaps(a, r.zone)).toBe(false);
          }
          rects.forEach((a, i) => rects.slice(i + 1).forEach((b) => expect(overlaps(a, b)).toBe(false)));
          // A shrunk card inside a 2x2 footprint must still have a positive width.
          const widened = (r.seatCols?.[0] ?? 2) > 2;
          const slot = widened ? r.cardW : (2 * r.cardW - (cols - 2) * 4) / cols;
          expect(slot).toBeGreaterThan(0);
        });
      }
    }
  }
});
