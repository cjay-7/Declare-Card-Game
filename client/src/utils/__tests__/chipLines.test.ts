import { describe, it, expect } from "vitest";
import { chipLines } from "../tableLayout";

// A chip 140px wide at x 120..260 whose 30px row starts at y 360, on an 844px board.
const X0 = 120, X1 = 260, TOP = 360, H = 844;

describe("chipLines", () => {
  it("uses up to 6 lines when the column below the chip is free down to a far panel", () => {
    expect(chipLines(X0, X1, TOP, H, [{ x: 0, y: 590, w: 390, h: 254 }])).toBe(6);
  });
  it("stays at 2 lines when something sits right under the chip row", () => {
    expect(chipLines(X0, X1, TOP, H, [{ x: 100, y: 395, w: 120, h: 190 }])).toBe(2);
  });
  it("ignores seats beside the chip (they only limit its width)", () => {
    const sides = [{ x: 8, y: 380, w: 110, h: 190 }, { x: 268, y: 380, w: 110, h: 190 }];
    expect(chipLines(X0, X1, TOP, H, [...sides, { x: 0, y: 590, w: 390, h: 254 }])).toBe(6);
  });
  it("allows 3 lines when there is room for 3 but not 4", () => {
    // 3 lines need 13*3+6 = 45px plus the 8px gap: 53. 4 need 66.
    expect(chipLines(X0, X1, TOP, H, [{ x: 0, y: TOP + 60, w: 390, h: 100 }])).toBe(3);
  });
  it("never goes below 2, even if a block overlaps the row itself", () => {
    expect(chipLines(X0, X1, TOP, H, [{ x: 150, y: 340, w: 60, h: 60 }])).toBe(2);
  });
});
