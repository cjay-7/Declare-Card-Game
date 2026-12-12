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
  /** The power phase clock; the panel covers my label, so the clock moves in here. */
  timer?: TurnTimerInfo | null;
}

export const PowerPanel: React.FC<PowerPanelProps> = ({ power, rank, onUse, onSkip, timer }) => {
  const { label, icon } = META[power];
  return (
    <div
      className="power-panel"
      data-power={power}
      style={{ ["--power-color" as string]: `var(--power-${power})` }}
    >
      <div className="power-panel__head">
        <Icon name={icon} size={18} />
        <span className="power-panel__label">{label}</span>
        <span className="power-panel__rank">{rank}</span>
        {timer && timer.phase === "power" && <TurnTimer timer={timer} mine variant="plate" />}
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
