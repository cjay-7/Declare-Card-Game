// Sizes for the close-ups in components/CardCloseUp.tsx (pure, so GameBoard and tests share them).
import { cardH } from "./tableLayout";

/** Peek callout: 12px padding, a 44px header row (title + Close), 8px gap, the card, a 20px caption. */
export const peekBoxSize = (cardW: number) => ({
  w: Math.max(cardW + 24, 220),
  h: 12 + 44 + 8 + cardH(cardW) + 4 + 20 + 12,
});

/** Round-over hand dialog card width: two columns and two rows inside the viewport, 44..120px. */
export function handCloseUpCardW(vw: number, vh: number): number {
  const byW = (Math.min(vw - 24, 672) - 32 - 12) / 2; // backdrop 12px each side, dialog 16px, gap 12px
  const byH = ((0.9 * vh - 32 - 44 - 12 - 12 - 52) / 2) * (18 / 26); // padding, title row, gaps, Close
  return Math.max(44, Math.min(120, Math.floor(Math.min(byW, byH))));
}
