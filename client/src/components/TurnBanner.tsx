import React from "react";
import "./actions.css";

export const TurnBanner: React.FC<{ isMyTurn: boolean }> = ({ isMyTurn }) => {
  if (!isMyTurn) return null;
  return (
    <div role="status" className="turn-banner">
      YOUR TURN
    </div>
  );
};

export default TurnBanner;
