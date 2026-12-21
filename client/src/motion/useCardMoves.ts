// client/src/motion/useCardMoves.ts
// The move queue. GameContext publishes one MoveBatch per game-state-update that moved a card;
// the animator and the sound module subscribe with useCardMoves(listener).
//
// Timing: a batch is published from the socket handler, right after setGameState for the same
// payload and before React commits it. A listener that measures the DOM should keep the batch
// and measure in a layout effect (or the next frame), when the new layout is in place.
import { createContext, useContext, useEffect, useRef } from "react";
import type { Move, MoveBatch } from "./types";

export type MoveListener = (batch: MoveBatch) => void;

export interface MoveBus {
  /** Publish a batch (nothing happens for an empty one). Returns it, or null when empty. */
  publish: (moves: Move[]) => MoveBatch | null;
  /** Listen to every later batch; returns the unsubscribe function. */
  subscribe: (listener: MoveListener) => () => void;
  /** seq of the last published batch (0 before the first). */
  lastSeq: () => number;
}

export function createMoveBus(): MoveBus {
  let seq = 0;
  const listeners = new Set<MoveListener>();
  return {
    publish(moves) {
      if (moves.length === 0) return null;
      const batch: MoveBatch = { seq: ++seq, moves };
      for (const l of [...listeners]) {
        try {
          l(batch);
        } catch (err) {
          // One broken listener (a sound, an animation) must never break the game state flow
          console.error("card-moves listener failed", err);
        }
      }
      return batch;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    lastSeq: () => seq,
  };
}

/** The bus GameProvider publishes to. Outside a GameProvider (or in the Motion Lab) provide your own. */
export const MoveBusContext = createContext<MoveBus | null>(null);

/**
 * Call `listener` with every MoveBatch published after mount. The latest listener is always
 * used, so an inline arrow is fine. Safe under StrictMode (subscribe/unsubscribe in an effect).
 */
export function useCardMoves(listener: MoveListener): void {
  const bus = useContext(MoveBusContext);
  const ref = useRef(listener);
  useEffect(() => {
    ref.current = listener;
  });
  useEffect(() => {
    if (!bus) return;
    return bus.subscribe((batch) => ref.current(batch));
  }, [bus]);
}
