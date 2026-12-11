import React from "react";
import "./actions.css";

// Plain, peek, spy, skip, blind, seen, zero
const ACCENTS = [
  "var(--power-plain)",
  "var(--power-peek)",
  "var(--power-spy)",
  "var(--power-skip)",
  "var(--power-blind)",
  "var(--power-seen)",
  "var(--power-zero)",
];

export const accentIndex = (playerId: string): number =>
  [...playerId].reduce((sum, c) => sum + c.charCodeAt(0), 0) % 7;

export interface NamePlateProps {
  name: string;
  playerId: string;
  isActive: boolean;
}

export const NamePlate: React.FC<NamePlateProps> = ({ name, playerId, isActive }) => {
  const accent = accentIndex(playerId);
  return (
    <div className="name-plate" aria-current={isActive ? "true" : undefined}>
      <span
        className="name-plate__avatar"
        data-testid="name-plate-avatar"
        data-accent={accent}
        style={{ ["--accent" as string]: ACCENTS[accent] }}
      >
        {name.charAt(0).toUpperCase()}
      </span>
      <span className="name-plate__name">{name}</span>
    </div>
  );
};

export default NamePlate;
