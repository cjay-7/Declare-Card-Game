import { useEffect } from "react";
import type { SwapEvent } from "../contexts/GameContext";

/** Flight time of the two cards (HandGrid then makes both slots glow: data-swapped). */
const FLIGHT_MS = 750;

const esc = (v: string) => (typeof CSS !== "undefined" && CSS.escape ? CSS.escape(v) : v.replace(/["\\]/g, "\\$&"));
const slot = (playerId: string, index: number) =>
  document.querySelector<HTMLElement>(`[data-slot-player="${esc(playerId)}"][data-slot-index="${index}"]`);

/**
 * A Queen or King swap, shown to every player: the two cards fly to each other's
 * place along a small arc (HandGrid makes both slots glow in the power's colour). Draws copies
 * of the two slots (both cards are face down after a swap, so nothing is revealed);
 * the real cards stay where the game state puts them. Reduced motion: no flight.
 */
export const SwapFlight: React.FC<{ swap: SwapEvent | null }> = ({ swap }) => {
  useEffect(() => {
    if (!swap) return;
    const a = slot(swap.a.playerId, swap.a.index);
    const b = slot(swap.b.playerId, swap.b.index);
    if (!a || !b) return;
    const cleanups: Array<() => void> = [];

    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (!reduce && typeof a.animate === "function") {
      const ra = a.getBoundingClientRect();
      const rb = b.getBoundingClientRect();
      const fly = (from: DOMRect, to: DOMRect, src: HTMLElement, lift: number) => {
        const ghost = src.cloneNode(true) as HTMLElement;
        ghost.removeAttribute("data-slot-player");
        ghost.removeAttribute("data-slot-index");
        ghost.setAttribute("aria-hidden", "true");
        ghost.className = `${src.className} swap-ghost`;
        Object.assign(ghost.style, {
          position: "fixed",
          left: `${from.left}px`,
          top: `${from.top}px`,
          width: `${from.width}px`,
          height: `${from.height}px`,
          margin: "0",
          zIndex: "60",
          pointerEvents: "none",
          gridRow: "",
          gridColumn: "",
        });
        document.body.appendChild(ghost);
        const dx = to.left - from.left;
        const dy = to.top - from.top;
        const s = to.width / from.width;
        const anim = ghost.animate(
          [
            { transform: "translate(0, 0) scale(1)" },
            { transform: `translate(${dx / 2}px, ${dy / 2 - lift}px) scale(${(1 + s) / 2 + 0.12})`, offset: 0.5 },
            { transform: `translate(${dx}px, ${dy}px) scale(${s})` },
          ],
          { duration: FLIGHT_MS, easing: "ease-in-out" }
        );
        const done = () => ghost.remove();
        anim.onfinish = done;
        anim.oncancel = done;
        cleanups.push(() => {
          anim.cancel();
          ghost.remove();
        });
      };
      // The two cards arc on opposite sides, so they pass each other instead of colliding.
      fly(ra, rb, a, 48);
      fly(rb, ra, b, -48);
    }
    return () => cleanups.forEach((c) => c());
  }, [swap]);
  return null;
};
