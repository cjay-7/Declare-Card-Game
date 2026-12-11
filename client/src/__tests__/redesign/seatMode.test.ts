import { describe, it, expect } from "vitest";
import { seatModeForWidth } from "../../layout/seatPlan";

describe("seatModeForWidth", () => {
  it.each([
    [1920, "wide"],
    [1024, "wide"],
    [1023, "phone"],
    [390, "phone"],
    [360, "phone"],
    [359, "tiny"],
    [320, "tiny"],
    [0, "tiny"],
  ] as const)("%i px -> %s", (w, mode) => {
    expect(seatModeForWidth(w)).toBe(mode);
  });
});
