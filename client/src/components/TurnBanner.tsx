import React from "react";
import TurnTimer from "./TurnTimer";
import type { TurnTimerInfo } from "../models/Game";
import "./actions.css";

/**
 * YOUR TURN. The role="status" element stays mounted and only its text changes, so
 * screen readers announce the turn arriving (an element that mounts already filled is
 * not reliably announced). Empty when it is not my turn.
 *
 * On my turn the phase clock sits under it. It is a sibling, never inside the status
 * element, so the ticking seconds are not announced as status changes.
 */
export const TurnBanner: React.FC<{
  isMyTurn: boolean;
  /** The server's turn clock; shown only when it is mine. */
  timer?: TurnTimerInfo | null;
  /** My seat id, to check the clock is mine. */
  myId?: string;
}> = ({ isMyTurn, timer, myId }) => (
  <>
    <div role="status" className="turn-banner" data-empty={isMyTurn ? undefined : "true"}>
      {isMyTurn ? "YOUR TURN" : ""}
    </div>
    {isMyTurn && timer && timer.playerId === myId && <TurnTimer timer={timer} mine variant="banner" />}
  </>
);

export default TurnBanner;
