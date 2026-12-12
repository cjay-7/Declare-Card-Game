import React from "react";
import "./actions.css";

/**
 * YOUR TURN. The role="status" element stays mounted and only its text changes, so
 * screen readers announce the turn arriving (an element that mounts already filled is
 * not reliably announced). Empty when it is not my turn.
 */
export const TurnBanner: React.FC<{ isMyTurn: boolean }> = ({ isMyTurn }) => (
  <div role="status" className="turn-banner" data-empty={isMyTurn ? undefined : "true"}>
    {isMyTurn ? "YOUR TURN" : ""}
  </div>
);

export default TurnBanner;
