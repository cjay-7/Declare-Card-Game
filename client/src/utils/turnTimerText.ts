// Wording for the turn clock: the timer's accessible name and the "Time's up" event chip.
import type { TurnPhase } from "../models/Game";

/** Below this the timer switches to its urgent style. */
export const URGENT_MS = 6000;

const PHASE_TEXT: Record<TurnPhase, { mine: string; theirs: string }> = {
  draw: { mine: "to draw", theirs: "to draw" },
  keep: { mine: "to keep or discard", theirs: "to keep or discard" },
  power: { mine: "to use your power", theirs: "to use their power" },
};

/** Whole seconds left, rounded up so "0" only shows when time has run out. */
export const secondsLeft = (ms: number): number => Math.max(0, Math.ceil(ms / 1000));

/** "12 seconds left to draw" / "1 second left to use your power". */
export function timerLabel(seconds: number, phase: TurnPhase, mine: boolean): string {
  const unit = seconds === 1 ? "second" : "seconds";
  return `${seconds} ${unit} left ${PHASE_TEXT[phase][mine ? "mine" : "theirs"]}`;
}

/**
 * Event-chip text for an action the server took because the clock ran out
 * (lastAction.auto). Reveals nothing the normal text would not: the discarded
 * card is the top of the discard pile, which everyone sees.
 */
export function timeUpText(type: string, who: string, discardedWord?: string | null): string | null {
  switch (type) {
    case "draw":
      return `Time's up: ${who} drew a card`;
    case "discard-drawn":
      return discardedWord ? `Time's up: ${who} discarded ${discardedWord}` : "Time's up: card discarded";
    case "skip-power":
      return `Time's up: ${who === "You" ? "your" : `${who}'s`} power skipped`;
    case "turn-passed":
      return "Time's up: turn passed";
    default:
      return null;
  }
}
