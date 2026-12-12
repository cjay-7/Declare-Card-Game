import { describe, it, expect } from "vitest";
import { handColumns, handSlotPlacement } from "../handGrid";

describe("hand grid: extra (penalty) cards grow to the right, never downward", () => {
  it("keeps the starting 2x2 square", () => {
    expect(handSlotPlacement(0)).toEqual({ row: 1, col: 1 });
    expect(handSlotPlacement(1)).toEqual({ row: 1, col: 2 });
    expect(handSlotPlacement(2)).toEqual({ row: 2, col: 1 });
    expect(handSlotPlacement(3)).toEqual({ row: 2, col: 2 });
  });

  it("puts the 5th card right of the top row and the 6th under it", () => {
    expect(handSlotPlacement(4)).toEqual({ row: 1, col: 3 });
    expect(handSlotPlacement(5)).toEqual({ row: 2, col: 3 });
    expect(handSlotPlacement(6)).toEqual({ row: 1, col: 4 });
  });

  it("never uses more than two rows", () => {
    for (let i = 0; i < 12; i++) expect(handSlotPlacement(i).row).toBeLessThanOrEqual(2);
  });

  it("counts columns from the number of slots", () => {
    expect(handColumns(0)).toBe(2);
    expect(handColumns(4)).toBe(2);
    expect(handColumns(5)).toBe(3);
    expect(handColumns(6)).toBe(3);
    expect(handColumns(7)).toBe(4);
  });
});
