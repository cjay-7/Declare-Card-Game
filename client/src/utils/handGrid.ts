/**
 * Where each card of a hand sits. A hand is always two rows: the starting four
 * cards keep their 2x2 square, and every extra (penalty) card opens columns to
 * the right, top row first, so the hand grows sideways and never downwards.
 */
export function handSlotPlacement(index: number): { row: number; col: number } {
  if (index < 4) return { row: Math.floor(index / 2) + 1, col: (index % 2) + 1 };
  const extra = index - 4;
  return { row: (extra % 2) + 1, col: 3 + Math.floor(extra / 2) };
}

/** Columns a hand of `slots` cards needs (never fewer than the starting two). */
export function handColumns(slots: number): number {
  return Math.max(2, 2 + Math.ceil((slots - 4) / 2));
}
