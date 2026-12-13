import React from "react";
import { Icon, type IconName } from "./Icon";
import TurnTimer from "./TurnTimer";
import type { TurnTimerInfo } from "../models/Game";
import "./actions.css";

export type PowerKind = "peek" | "spy" | "skip" | "blind" | "seen" | "zero";

const META: Record<PowerKind, { label: string; icon: IconName }> = {
  peek: { label: "Peek", icon: "eye" },
  spy: { label: "Spy", icon: "target" },
  skip: { label: "Skip", icon: "skip" },
  blind: { label: "Blind swap", icon: "swap" },
  seen: { label: "Seen swap", icon: "crown" },
  zero: { label: "Zero", icon: "check" },
};

export interface PowerPanelProps {
  power: PowerKind;
  rank: string;
  onUse: () => void;
  onSkip: () => void;
  /** The power phase clock (shown on the plate; the compact layout leaves it on the turn banner). */
  timer?: TurnTimerInfo | null;
  /** Compact: stacked to fit the Declare button's slot, so the hand beside it stays usable. */
  compact?: boolean;
}

export const PowerPanel: React.FC<PowerPanelProps> = ({ power, rank, onUse, onSkip, timer, compact = false }) => {
  const { label, icon } = META[power];
  return (
    <div
      className="power-panel"
      data-power={power}
      data-compact={compact ? "" : undefined}
      role="group"
      aria-label={`${label} power (${rank})`}
      style={{ ["--power-color" as string]: `var(--power-${power})` }}
    >
      <div className="power-panel__head">
        <Icon name={icon} size={18} />
        <span className="power-panel__label">{label}</span>
        <span className="power-panel__rank">{rank}</span>
        {!compact && timer && timer.phase === "power" && <TurnTimer timer={timer} mine variant="plate" />}
      </div>
      <div className="power-panel__actions">
        <button type="button" className="power-panel__btn power-panel__btn--use" onClick={onUse}>
          Use power
        </button>
        <button type="button" className="power-panel__btn power-panel__btn--skip" onClick={onSkip}>
          Skip
        </button>
      </div>
    </div>
  );
};

export default PowerPanel;
