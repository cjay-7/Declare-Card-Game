/**
 * Seat plan: which opponents sit on the top row, the left rail and the right rail.
 *
 * Opponents are indexed 0..n-2 in turn order after the local player.
 * - wide:  0 on top, 1 left, 2 right, every further opponent on top after 0.
 * - phone: same as wide up to 4 players; from 5 players everyone sits on top.
 * - tiny:  everyone on top.
 * Two players always gives top = [0].
 */
export type SeatMode = "wide" | "phone" | "tiny";

export interface SeatPlan {
  top: number[];
  left: number[];
  right: number[];
}

/** Viewport width breakpoints for the seat modes (CSS px). */
export const SEAT_WIDE_MIN = 1024;
export const SEAT_PHONE_MIN = 360;

export function seatModeForWidth(viewportW: number): SeatMode {
  if (viewportW >= SEAT_WIDE_MIN) return "wide";
  if (viewportW >= SEAT_PHONE_MIN) return "phone";
  return "tiny";
}

export function seatPlan(n: number, mode: SeatMode): SeatPlan {
  const count = Math.max(0, Math.floor(n) - 1);
  const all = Array.from({ length: count }, (_, i) => i);

  const allTop = mode === "tiny" || (mode === "phone" && n >= 5);
  if (allTop || count <= 1) {
    return { top: all, left: [], right: [] };
  }

  return {
    top: [0, ...all.slice(3)],
    left: [1],
    right: count >= 3 ? [2] : [],
  };
}
