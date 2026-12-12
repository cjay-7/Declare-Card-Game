import React, { useEffect, useState } from "react";
import Icon from "./Icon";
import type { TurnTimerInfo } from "../models/Game";
import { URGENT_MS, secondsLeft, timerLabel } from "../utils/turnTimerText";
import "./actions.css";

export interface TurnTimerProps {
  /** The server's clock for the current phase; nothing renders when it is null. */
  timer: TurnTimerInfo | null | undefined;
  /** My own turn ("to use your power") or another player's ("to use their power"). */
  mine: boolean;
  /** "banner": beside YOUR TURN in my panel. "plate": inside an opponent's name plate. */
  variant?: "banner" | "plate";
}

/**
 * Seconds left in the current turn phase. Counts down locally from the server's
 * remainingMs and re-syncs whenever a new timer object arrives (every game state).
 * role="timer" is not a live region, so screen readers read it on demand and are
 * not interrupted every second. Nothing moves: only the number changes, so there
 * is no motion to reduce; the urgent style is colour plus an icon, not animation.
 */
export const TurnTimer: React.FC<TurnTimerProps> = ({ timer, mine, variant = "banner" }) => {
  const [leftMs, setLeftMs] = useState(timer?.remainingMs ?? 0);

  useEffect(() => {
    if (!timer) return;
    const endsAt = Date.now() + timer.remainingMs;
    const tick = () => setLeftMs(Math.max(0, endsAt - Date.now()));
    tick();
    const id = setInterval(tick, 250);
    return () => clearInterval(id);
  }, [timer]);

  if (!timer) return null;
  const seconds = secondsLeft(leftMs);
  const urgent = leftMs < URGENT_MS;
  return (
    <span
      role="timer"
      className="turn-timer"
      data-variant={variant}
      data-phase={timer.phase}
      data-urgent={urgent ? "true" : undefined}
      aria-label={timerLabel(seconds, timer.phase, mine)}
    >
      <Icon name={urgent ? "warning" : "hourglass"} size={variant === "plate" ? 11 : 14} />
      <span className="turn-timer__value" aria-hidden="true">
        {seconds}s
      </span>
    </span>
  );
};

export default TurnTimer;
