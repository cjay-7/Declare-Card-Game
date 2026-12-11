import { describe, it, expect } from "vitest";
import { seatPlan } from "../../layout/seatPlan";
import {
  fitCardWidth,
  CARD_FLOOR,
  CARD_CEIL,
  CARD_ASPECT,
} from "../../layout/fitCardWidth";

type Mode = "wide" | "phone" | "tiny";
const MODES: Mode[] = ["wide", "phone", "tiny"];
const COUNTS = [2, 3, 4, 5, 6, 7, 8];

describe("seatPlan: partition invariant", () => {
  for (const mode of MODES) {
    for (const n of COUNTS) {
      it(`${mode} n=${n} partitions every opponent exactly once`, () => {
        const plan = seatPlan(n, mode);
        const all = [...plan.top, ...plan.left, ...plan.right];
        expect([...all].sort((a, b) => a - b)).toEqual(
          Array.from({ length: n - 1 }, (_, i) => i)
        );
        expect(new Set(all).size).toBe(all.length);
        expect(plan.left.length).toBeLessThanOrEqual(1);
        expect(plan.right.length).toBeLessThanOrEqual(1);
        expect(plan.top).toEqual([...plan.top].sort((a, b) => a - b));
      });
    }
  }
});

describe("seatPlan: wide", () => {
  it("n=2 puts the lone opponent on top", () => {
    expect(seatPlan(2, "wide")).toEqual({ top: [0], left: [], right: [] });
  });
  it("n=3 -> top [0], left [1]", () => {
    expect(seatPlan(3, "wide")).toEqual({ top: [0], left: [1], right: [] });
  });
  it("n=4 -> top [0], left [1], right [2]", () => {
    expect(seatPlan(4, "wide")).toEqual({ top: [0], left: [1], right: [2] });
  });
  it.each([5, 6, 7, 8])("n=%i -> extras go to top after 0", (n) => {
    const extras = Array.from({ length: n - 4 }, (_, i) => i + 3);
    expect(seatPlan(n, "wide")).toEqual({
      top: [0, ...extras],
      left: [1],
      right: [2],
    });
  });
});

describe("seatPlan: phone", () => {
  it.each([2, 3, 4])("n=%i matches wide", (n) => {
    expect(seatPlan(n, "phone")).toEqual(seatPlan(n, "wide"));
  });
  it.each([5, 6, 7, 8])("n=%i stacks everyone on top", (n) => {
    expect(seatPlan(n, "phone")).toEqual({
      top: Array.from({ length: n - 1 }, (_, i) => i),
      left: [],
      right: [],
    });
  });
});

describe("seatPlan: tiny", () => {
  it.each(COUNTS)("n=%i puts everyone on top", (n) => {
    expect(seatPlan(n, "tiny")).toEqual({
      top: Array.from({ length: n - 1 }, (_, i) => i),
      left: [],
      right: [],
    });
  });
});

describe("seatPlan: n=2 in every mode", () => {
  it.each(MODES)("%s", (mode) => {
    expect(seatPlan(2, mode)).toEqual({ top: [0], left: [], right: [] });
  });
});

describe("fit card width constants", () => {
  it("exports the agreed constants", () => {
    expect(CARD_FLOOR).toBe(16);
    expect(CARD_CEIL).toBe(96);
    expect(CARD_ASPECT).toBeCloseTo(26 / 18, 10);
  });
});

const base = {
  boxW: 300,
  boxH: 400,
  cols: 4,
  rows: 1,
  gapRatio: 0.1,
  fixedW: 20,
  fixedH: 40,
  aspect: 26 / 18,
};

describe("fitCardWidth", () => {
  it("is width-limited: (300-20)/(4+0.3) -> 65", () => {
    expect(fitCardWidth(base)).toEqual({ width: 65, belowFloor: false });
  });

  it("is height-limited: 2x2 in 600x200 with 20px chrome -> 59", () => {
    expect(
      fitCardWidth({
        ...base,
        boxW: 600,
        boxH: 200,
        cols: 2,
        rows: 2,
        fixedW: 0,
        fixedH: 20,
      })
    ).toEqual({ width: 59, belowFloor: false });
  });

  it("clamps to the ceiling", () => {
    expect(
      fitCardWidth({ ...base, boxW: 2000, boxH: 2000, fixedW: 0, fixedH: 0 })
    ).toEqual({ width: 96, belowFloor: false });
  });

  it("clamps to the floor and flags belowFloor", () => {
    expect(
      fitCardWidth({ ...base, boxW: 60, boxH: 900, fixedW: 0, fixedH: 0 })
    ).toEqual({ width: 16, belowFloor: true });
  });

  it("a box smaller than the fixed chrome gives floor + belowFloor", () => {
    expect(
      fitCardWidth({ ...base, boxW: 10, fixedW: 50 })
    ).toEqual({ width: 16, belowFloor: true });
    expect(
      fitCardWidth({ ...base, boxH: 10, fixedH: 50 })
    ).toEqual({ width: 16, belowFloor: true });
  });

  it("is not belowFloor when the value is exactly the floor", () => {
    // 16 * 4.3 = 68.8 -> boxW 69 gives 16.04 -> 16
    expect(
      fitCardWidth({ ...base, boxW: 69, boxH: 900, fixedW: 0, fixedH: 0 })
    ).toEqual({ width: 16, belowFloor: false });
  });

  it("gapRatio 0: 200 / 4 columns -> 50", () => {
    expect(
      fitCardWidth({ ...base, boxW: 200, boxH: 1000, fixedW: 0, fixedH: 0, gapRatio: 0 })
    ).toEqual({ width: 50, belowFloor: false });
  });

  it("a 2x2 hand is smaller than a 1x1 pile in the same 100x100 box", () => {
    const box = { ...base, boxW: 100, boxH: 100, fixedW: 0, fixedH: 0 };
    expect(fitCardWidth({ ...box, cols: 2, rows: 2 }).width).toBe(32);
    expect(fitCardWidth({ ...box, cols: 1, rows: 1 }).width).toBe(69);
  });

  it("growing the box never shrinks the card", () => {
    let prev = 0;
    for (let s = 0; s <= 1200; s += 7) {
      const { width } = fitCardWidth({
        ...base,
        boxW: s,
        boxH: s,
        cols: 3,
        rows: 2,
      });
      expect(width).toBeGreaterThanOrEqual(prev);
      prev = width;
    }
    expect(prev).toBe(96);
  });
});
