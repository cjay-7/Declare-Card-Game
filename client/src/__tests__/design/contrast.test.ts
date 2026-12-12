import { describe, it, expect } from "vitest";
import { contrastRatio, hexToRgb, relativeLuminance } from "./contrast";
import { parseRootHexVars, readIndexCss } from "./css";

describe("contrast helper", () => {
  it("parses hex", () => {
    expect(hexToRgb("#FFC21A")).toEqual([255, 194, 26]);
    expect(() => hexToRgb("red")).toThrow();
  });

  it("white on black is 21 and identical colours are 1", () => {
    expect(contrastRatio("#FFFFFF", "#000000")).toBeCloseTo(21, 5);
    expect(contrastRatio("#000000", "#FFFFFF")).toBeCloseTo(21, 5);
    expect(contrastRatio("#777777", "#777777")).toBeCloseTo(1, 5);
  });

  it("matches known values", () => {
    expect(relativeLuminance("#FFFFFF")).toBeCloseTo(1, 5);
    expect(relativeLuminance("#000000")).toBeCloseTo(0, 5);
    // #777777 on white is the classic ~4.48:1
    expect(contrastRatio("#777777", "#FFFFFF")).toBeCloseTo(4.48, 1);
    // #767676 on white is the classic ~4.54:1
    expect(contrastRatio("#767676", "#FFFFFF")).toBeCloseTo(4.54, 1);
  });
});

describe("palette contrast (WCAG AA 4.5:1)", () => {
  const v = parseRootHexVars(readIndexCss());
  const pairs: Array<[string, string]> = [
    ["ink", "power-plain"],
    ["ink", "power-peek"],
    ["ink", "power-spy"],
    ["ink", "power-skip"],
    ["ink", "power-blind"],
    ["ink", "power-seen"],
    ["ink", "power-zero"],
    ["ink", "primary"],
    ["ink", "declare"],
    ["cream", "ink"],
    ["on-surface", "surface"],
    ["on-surface-variant", "surface-container"],
    // TurnTimer: the urgent number is --error on an ink pill / the ink table
    ["error", "ink"],
    // Borderline: --suit-red on --cream is 4.55:1, only 0.05 above the AA
    // threshold. Any tweak to either colour must be re-checked.
    ["suit-red", "cream"],
    // The red suit symbol is drawn straight on the power field (v3: bare glyph, no backing), so it
    // uses the darker --suit-red-on-field. The bright --suit-red stays for the frame and on cream.
    ["suit-red-on-field", "power-plain"],
    ["suit-red-on-field", "power-peek"],
    ["suit-red-on-field", "power-spy"],
    ["suit-red-on-field", "power-skip"],
    ["suit-red-on-field", "power-blind"],
    ["suit-red-on-field", "power-seen"],
    ["suit-red-on-field", "power-zero"],
  ];

  it.each(pairs)("--%s on --%s is at least 4.5", (fg, bg) => {
    expect(v[fg], `--${fg} defined as hex`).toBeDefined();
    expect(v[bg], `--${bg} defined as hex`).toBeDefined();
    expect(contrastRatio(v[fg], v[bg])).toBeGreaterThanOrEqual(4.5);
  });

  it("the bright --suit-red alone fails on most power fields (why the glyph uses --suit-red-on-field)", () => {
    const failing = ["power-peek", "power-spy", "power-skip", "power-blind", "power-zero"].filter(
      (bg) => contrastRatio(v["suit-red"], v[bg]) < 3
    );
    expect(failing.length).toBeGreaterThanOrEqual(4);
  });

  it("documents that white on --declare is below 4.5 (why we never put white text on coral/marigold)", () => {
    // Intentionally asserts the FAILURE: coral/marigold fills take ink text,
    // never white. If this ever flips the rule can be revisited.
    expect(contrastRatio("#FFFFFF", v["declare"])).toBeLessThan(4.5);
    expect(contrastRatio("#FFFFFF", v["primary"])).toBeLessThan(4.5);
  });
});
