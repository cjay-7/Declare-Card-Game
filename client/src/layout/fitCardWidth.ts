/**
 * Pure card-fit maths: from a measured box to the widest card that fits a grid
 * of `cols` x `rows` cards. Gaps are expressed as a fraction of the card width
 * (`gapRatio`), and `fixedW`/`fixedH` are chrome inside the box that does not
 * scale with the card (labels, banners).
 */
export const CARD_FLOOR = 16;
export const CARD_CEIL = 96;
/** Card height / width. */
export const CARD_ASPECT = 26 / 18;

export interface FitInput {
  boxW: number;
  boxH: number;
  cols: number;
  rows: number;
  gapRatio: number;
  fixedW: number;
  fixedH: number;
  aspect: number;
}

export interface FitResult {
  width: number;
  /** True when the space could not fit even a floor-size card. */
  belowFloor: boolean;
}

const BELOW: FitResult = { width: CARD_FLOOR, belowFloor: true };

export function fitCardWidth(input: FitInput): FitResult {
  const { boxW, boxH, cols, rows, gapRatio, fixedW, fixedH, aspect } = input;

  const availW = boxW - fixedW;
  const availH = boxH - fixedH;
  const unitsW = cols + (cols - 1) * gapRatio;
  const unitsH = aspect * (rows + (rows - 1) * gapRatio);

  if (
    !Number.isFinite(availW) ||
    !Number.isFinite(availH) ||
    availW < 0 ||
    availH < 0 ||
    !(unitsW > 0) ||
    !(unitsH > 0)
  ) {
    return BELOW;
  }

  const raw = Math.floor(Math.min(availW / unitsW, availH / unitsH));
  if (!Number.isFinite(raw)) return BELOW;
  if (raw < CARD_FLOOR) return BELOW;
  return { width: Math.min(raw, CARD_CEIL), belowFloor: false };
}
