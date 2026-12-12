import { describe, it, expect } from "vitest";
import { LADDER, tableLadder, pileCardWidth, tableGeometry } from "../../layout/tableLadder";

// The degradation ladder (plan R3): as the viewport gets shorter, chrome goes
// in a fixed order; as it gets narrower, the Declare button and YOU label
// shrink and crowded top rows wrap. Each rung is a named threshold.

const at = (w: number, h: number, players = 4) => tableLadder({ width: w, height: h, players });

describe("ladder thresholds are ordered (height rungs fire in plan order)", () => {
  it("chip goes first, then the banner shrinks, then it drops, then DISCARD, then TAP TO DRAW", () => {
    expect(LADDER.CHIP_MIN_H).toBeGreaterThan(LADDER.BANNER_LG_MIN_H);
    expect(LADDER.BANNER_LG_MIN_H).toBeGreaterThan(LADDER.BANNER_SM_MIN_H);
    expect(LADDER.BANNER_SM_MIN_H).toBeGreaterThan(LADDER.DISCARD_LABEL_MIN_H);
    expect(LADDER.DISCARD_LABEL_MIN_H).toBeGreaterThan(LADDER.DRAW_CAPTION_MIN_H);
    expect(LADDER.DRAW_CAPTION_MIN_H).toBe(480);
  });
  it("declare rungs step 80 -> 64 -> 56 as width shrinks", () => {
    expect(LADDER.DECLARE_LG_MIN_W).toBeGreaterThan(LADDER.DECLARE_MD_MIN_W);
    expect(LADDER.PILE_MAX_RATIO).toBe(1.6);
  });
});

describe("tableLadder: height rungs", () => {
  it("tall: everything shown, big banner", () => {
    const l = at(390, LADDER.CHIP_MIN_H);
    expect(l).toMatchObject({ showChip: true, banner: "lg", showDiscardLabel: true, showDrawCaption: true });
  });
  it("rung 1: below CHIP_MIN_H the event chip goes", () => {
    const l = at(390, LADDER.CHIP_MIN_H - 1);
    expect(l.showChip).toBe(false);
    expect(l.banner).toBe("lg");
  });
  it("rung 2: below BANNER_LG_MIN_H the banner shrinks to 18px", () => {
    expect(at(390, LADDER.BANNER_LG_MIN_H - 1).banner).toBe("sm");
  });
  it("rung 3: below BANNER_SM_MIN_H the banner is dropped", () => {
    const l = at(390, LADDER.BANNER_SM_MIN_H - 1);
    expect(l.banner).toBe("none");
    expect(l.showDiscardLabel).toBe(true);
  });
  it("rung 4: below DISCARD_LABEL_MIN_H the DISCARD label goes, TAP TO DRAW stays", () => {
    const l = at(390, LADDER.DISCARD_LABEL_MIN_H - 1);
    expect(l.showDiscardLabel).toBe(false);
    expect(l.showDrawCaption).toBe(true);
  });
  it("rung 5: TAP TO DRAW caption stays at 480 and goes below it", () => {
    expect(at(800, 480).showDrawCaption).toBe(true);
    expect(at(800, 479).showDrawCaption).toBe(false);
  });
});

describe("tableLadder: width rungs", () => {
  it("Declare is lg at DECLARE_LG_MIN_W, md below it, sm below DECLARE_MD_MIN_W", () => {
    expect(at(LADDER.DECLARE_LG_MIN_W, 844).declareSize).toBe("lg");
    expect(at(LADDER.DECLARE_LG_MIN_W - 1, 844).declareSize).toBe("md");
    expect(at(LADDER.DECLARE_MD_MIN_W - 1, 844).declareSize).toBe("sm");
  });
  it("YOU label drops the count below YOU_COUNT_MIN_W", () => {
    expect(at(LADDER.YOU_COUNT_MIN_W, 844).youCompact).toBe(false);
    expect(at(LADDER.YOU_COUNT_MIN_W - 1, 844).youCompact).toBe(true);
  });
  it("top row wraps into two rows from 5 players on a narrow screen only", () => {
    expect(at(390, 844, 4).wrapTop).toBe(false);
    expect(at(390, 844, 5).wrapTop).toBe(true);
    expect(at(390, 844, 8).wrapTop).toBe(true);
    expect(at(LADDER.TOP_WRAP_MAX_W, 844, 6).wrapTop).toBe(false);
    expect(at(1280, 720, 8).wrapTop).toBe(false);
  });
});

describe("pileCardWidth (rung 7)", () => {
  it("caps the piles at 1.6x the hand card width", () => {
    expect(pileCardWidth(96, 40)).toBe(64);
  });
  it("uses the fitted width when it is smaller", () => {
    expect(pileCardWidth(50, 40)).toBe(50);
  });
  it("without a hand width the fitted width stands", () => {
    expect(pileCardWidth(72, null)).toBe(72);
  });
  it("never goes below the 16px floor", () => {
    expect(pileCardWidth(16, 4)).toBe(16);
  });
});

describe("tableGeometry", () => {
  it("portrait phones put side seats in the middle row (handoff layout)", () => {
    expect(tableGeometry(390, 844)).toBe("portrait");
  });
  it("landscape windows let side seats span the full height", () => {
    expect(tableGeometry(1280, 720)).toBe("landscape");
    expect(tableGeometry(800, 480)).toBe("landscape");
  });
});
