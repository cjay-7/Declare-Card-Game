import React from "react";
import NamePlate from "./NamePlate";

interface PlayerInfoProps {
  name: string;
  /** Stable id for the avatar accent (falls back to the name). */
  playerId?: string;
  isHost: boolean;
  isCurrentTurn: boolean;
  isCurrentPlayer: boolean;
  /** Render the plate rotated for side seats: "down" reads top-to-bottom, "up" bottom-to-top */
  vertical?: "down" | "up";
  /** Round over: the revealed hand total shown on the plate. */
  handTotal?: number;
}

/**
 * A player's zone header: the NamePlate pill (initial avatar in the player's
 * accent colour, bold name, marigold outline on their turn).
 */
const PlayerInfo: React.FC<PlayerInfoProps> = ({
  name,
  playerId,
  isHost,
  isCurrentTurn,
  isCurrentPlayer,
  vertical,
  handTotal,
}) => (
  <div
    className="player-info"
    data-host={isHost ? "true" : undefined}
    data-you={isCurrentPlayer ? "true" : undefined}
    style={
      vertical
        ? {
            writingMode: "vertical-rl",
            transform: vertical === "up" ? "rotate(180deg)" : undefined,
          }
        : undefined
    }
  >
    <NamePlate name={name} playerId={playerId ?? name} isActive={isCurrentTurn} handTotal={handTotal} />
  </div>
);

export default PlayerInfo;
