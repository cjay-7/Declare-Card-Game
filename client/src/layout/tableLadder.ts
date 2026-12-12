/**
 * Degradation ladder for the game table (plan R3). The board never scrolls:
 * card sizes are measured per zone (useFitCardWidth), and the fixed chrome
 * around the hands is dropped rung by rung as the viewport runs out of room.
 *
 * Height rungs, in order as the viewport gets shorter:
 *   1. hide the event chip            (below CHIP_MIN_H)
 *   2. YOUR TURN banner 28px -> 18px  (below BANNER_LG_MIN_H)
 *   3. drop the banner; the zone border still marks the turn (below BANNER_SM_MIN_H)
 *   4. hide the DISCARD label         (below DISCARD_LABEL_MIN_H)
 *   5. hide the TAP TO DRAW caption; the deck glow stays (below DRAW_CAPTION_MIN_H)
 * Width rungs, as the viewport gets narrower:
 *   6. Declare button 80 -> 64 -> 56px (DECLARE_LG_MIN_W, DECLARE_MD_MIN_W)
 *   7. YOU label drops the card count  (below YOU_COUNT_MIN_W)
 *   8. piles at most PILE_MAX_RATIO x the opponents' hand card width
 *   9. 5+ players on a narrow screen: the top row wraps into two rows
 * Terminal state: cards floor at CARD_FLOOR (16px); the board may become hard to
 * read but no card is clipped and nothing scrolls (7-8 players on <=400px phones
 * are best-effort, decision D10).
 */
import { CARD_FLOOR } from "./fitCardWidth";

export const LADDER = {
  CHIP_MIN_H: 780,
  BANNER_LG_MIN_H: 700,
  BANNER_SM_MIN_H: 600,
  DISCARD_LABEL_MIN_H: 540,
  DRAW_CAPTION_MIN_H: 480,
  DECLARE_LG_MIN_W: 390,
  DECLARE_MD_MIN_W: 360,
  YOU_COUNT_MIN_W: 360,
  PILE_MAX_RATIO: 1.6,
  TOP_WRAP_MAX_W: 600,
  TOP_WRAP_MIN_PLAYERS: 5,
  /** Game over: top zones at least this wide put the name plate beside the hand. */
  ENDED_PLATE_BESIDE_MIN_ZONE_W: 100,
} as const;

export type BannerSize = "lg" | "sm" | "none";
export type DeclareSize = "lg" | "md" | "sm";

export interface Ladder {
  showChip: boolean;
  banner: BannerSize;
  showDiscardLabel: boolean;
  showDrawCaption: boolean;
  declareSize: DeclareSize;
  youCompact: boolean;
  wrapTop: boolean;
}

export function tableLadder({
  width,
  height,
  players,
}: {
  width: number;
  height: number;
  players: number;
}): Ladder {
  const banner: BannerSize =
    height >= LADDER.BANNER_LG_MIN_H ? "lg" : height >= LADDER.BANNER_SM_MIN_H ? "sm" : "none";
  const declareSize: DeclareSize =
    width >= LADDER.DECLARE_LG_MIN_W ? "lg" : width >= LADDER.DECLARE_MD_MIN_W ? "md" : "sm";
  return {
    showChip: height >= LADDER.CHIP_MIN_H,
    banner,
    showDiscardLabel: height >= LADDER.DISCARD_LABEL_MIN_H,
    showDrawCaption: height >= LADDER.DRAW_CAPTION_MIN_H,
    declareSize,
    youCompact: width < LADDER.YOU_COUNT_MIN_W,
    wrapTop: players >= LADDER.TOP_WRAP_MIN_PLAYERS && width < LADDER.TOP_WRAP_MAX_W,
  };
}

/** Rung 8: the piles never grow past PILE_MAX_RATIO x the hand card width. */
export function pileCardWidth(fitted: number, handWidth: number | null): number {
  if (handWidth === null || !(handWidth > 0)) return fitted;
  return Math.max(CARD_FLOOR, Math.min(fitted, Math.floor(handWidth * LADDER.PILE_MAX_RATIO)));
}

/**
 * Portrait (phones): side seats sit in the middle row next to the piles, as in
 * the handoff. Landscape: side seats span the whole board height.
 */
export type TableGeometry = "portrait" | "landscape";

export function tableGeometry(width: number, height: number): TableGeometry {
  return width > height ? "landscape" : "portrait";
}
