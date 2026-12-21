// Sizes for the close-ups in components/CardCloseUp.tsx (pure, so GameBoard and tests share them).
import { cardH } from "./tableLayout";

const RANK_WORD: Record<string, string> = { A: "Ace", J: "Jack", Q: "Queen", K: "King" };
/** A card as words: "Queen of hearts". */
export const spoken = (c: { rank: string; suit: string }) => `${RANK_WORD[c.rank] ?? c.rank} of ${c.suit}`;

/** Peek callout: 12px padding, a 44px header row (title + Close), 8px gap, the card, a 20px caption. */
export const peekBoxSize = (cardW: number) => ({
  w: Math.max(cardW + 24, 140),
  h: 12 + 44 + 8 + cardH(cardW) + 4 + 20 + 12,
});

/** Round-over hand dialog card width: two columns and two rows inside the viewport, 44..120px. */
export function handCloseUpCardW(vw: number, vh: number): number {
  const byW = (Math.min(vw - 24, 672) - 32 - 12) / 2; // backdrop 12px each side, dialog 16px, gap 12px
  const byH = ((0.9 * vh - 32 - 44 - 12 - 12 - 52) / 2) * (18 / 26); // padding, title row, gaps, Close
  return Math.max(44, Math.min(120, Math.floor(Math.min(byW, byH))));
}

export interface Box { x: number; y: number; w: number; h: number }
const hits = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/**
 * Where the 9/10 peek callout goes. It stays up for 5 seconds, right when every
 * player may eliminate the 9/10 just discarded, so it must not cover any hand or
 * its red crosses. Tries the largest card first, nearest the piles first; `avoid`
 * is grown by `margin` (the crosses stick out of a card's corner). When nothing
 * fits, `clear` is false and the caller lets taps pass through it.
 */
export function peekPlacement(opts: {
  maxCardW: number;
  minCardW: number;
  center: { x: number; y: number };
  bounds: Box; // where the callout may sit
  avoid: Box[];
  margin?: number;
  step?: number;
}): { cardW: number; left: number; top: number; clear: boolean } {
  const { maxCardW, minCardW, center, bounds, step = 8 } = opts;
  const m = opts.margin ?? 12;
  const avoid = opts.avoid.map((r) => ({ x: r.x - m, y: r.y - m, w: r.w + 2 * m, h: r.h + 2 * m }));
  const clampX = (x: number, w: number) => Math.max(bounds.x, Math.min(bounds.x + bounds.w - w, x));
  const clampY = (y: number, h: number) => Math.max(bounds.y, Math.min(bounds.y + bounds.h - h, y));
  for (let cw = maxCardW; cw >= minCardW; cw -= 2) {
    const box = peekBoxSize(cw);
    if (box.w > bounds.w || box.h > bounds.h) continue;
    let best: { left: number; top: number; d: number } | null = null;
    for (let y = bounds.y; y <= bounds.y + bounds.h - box.h; y += step) {
      for (let x = bounds.x; x <= bounds.x + bounds.w - box.w; x += step) {
        const b = { x, y, w: box.w, h: box.h };
        if (avoid.some((r) => hits(b, r))) continue;
        const d = Math.hypot(x + box.w / 2 - center.x, y + box.h / 2 - center.y);
        if (!best || d < best.d) best = { left: x, top: y, d };
      }
    }
    if (best) return { cardW: cw, left: best.left, top: best.top, clear: true };
  }
  const box = peekBoxSize(maxCardW);
  return {
    cardW: maxCardW,
    left: clampX(center.x - box.w / 2, box.w),
    top: clampY(center.y - box.h / 2, box.h),
    clear: false,
  };
}
