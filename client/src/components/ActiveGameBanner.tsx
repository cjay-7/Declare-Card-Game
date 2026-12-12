import "../pages/screens.css";
import { useEffect, useState } from "react";
import socket from "../socket";

interface ActiveGame {
  roomId: string;
  playerName: string;
  playerCount: number;
}

interface Props {
  onRejoin: (roomId: string, playerName: string) => void;
}

// Shown in the lobby when this browser still holds a seat in a game that is running, e.g.
// after closing the tab or leaving the room. The server answers using the browser's own
// clientId, so it only ever reports this player's game.
export default function ActiveGameBanner({ onRejoin }: Props) {
  const [game, setGame] = useState<ActiveGame | null>(null);

  useEffect(() => {
    if (socket.getMode() !== "real") return;
    const onActive = (g: ActiveGame | null) => setGame(g && g.roomId ? g : null);
    const ask = () => socket.emit("get-active-game");
    socket.on("active-game", onActive);
    socket.on("connect", ask); // also re-check after a reconnect
    ask();
    return () => {
      socket.off("active-game", onActive);
      socket.off("connect", ask);
    };
  }, []);

  if (!game) return null;

  return (
    <div role="status" className="lobby-rejoin">
      <div className="lobby-rejoin__text">
        <span className="lobby-rejoin__title">Your game is still running</span>
        <span className="lobby-rejoin__meta">
          Room <span className="font-mono">{game.roomId}</span> &middot; {game.playerCount} players &middot; you're {game.playerName}
        </span>
      </div>
      <button
        type="button"
        className="dc-btn dc-btn-declare dc-btn--display"
        aria-label="Rejoin game"
        onClick={() => onRejoin(game.roomId, game.playerName)}
      >
        REJOIN
      </button>
    </div>
  );
}
