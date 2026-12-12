import React from "react";
import "./actions.css";

/**
 * "YOU" + "{n} cards" (Jay's decision: not "n of 4 known"). On my turn the panel shows
 * YOUR TURN instead of YOU, so `showYou` lets the board drop the word and keep the count.
 */
export const YouLabel: React.FC<{ cardCount: number; compact?: boolean; showYou?: boolean }> = ({
  cardCount,
  compact = false,
  showYou = true,
}) => (
  <div className="you-label">
    {showYou && <span className="you-label__you">YOU</span>}
    {!compact && (
      <span className="you-label__count">
        {cardCount} {cardCount === 1 ? "card" : "cards"}
      </span>
    )}
  </div>
);

export default YouLabel;
