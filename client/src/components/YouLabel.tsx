import React from "react";
import "./actions.css";

export const YouLabel: React.FC<{ cardCount: number; compact?: boolean }> = ({
  cardCount,
  compact = false,
}) => (
  <div className="you-label">
    <span>YOU</span>
    {!compact && (
      <span className="you-label__count">
        {cardCount} {cardCount === 1 ? "card" : "cards"}
      </span>
    )}
  </div>
);

export default YouLabel;
