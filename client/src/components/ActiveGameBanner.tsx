import "../pages/screens.css";
import { useEffect, useState } from "react";
import { Button, Typography } from "@material-tailwind/react";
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
    <div
      role="status"
      className="mb-4 flex flex-wrap items-center justify-between gap-3 px-4 py-3"
      style={{
        backgroundColor: "var(--surface-container-high)",
        borderRadius: "var(--radius-lg)",
        borderLeft: "4px solid var(--primary)",
        color: "var(--on-surface)",
      }}
    >
      <div>
        <Typography className="font-semibold" style={{ fontSize: "var(--text-sm)" }}>
          Game in progress
        </Typography>
        <Typography style={{ color: "var(--on-surface-variant)", fontSize: "var(--text-xs)" }}>
          Room <span className="font-mono">{game.roomId}</span> &middot; {game.playerCount} players &middot; you're {game.playerName}
        </Typography>
      </div>
      <Button className="dc-btn-primary"
        variant="gradient"
        color="primary"
        size="sm"
        onClick={() => onRejoin(game.roomId, game.playerName)}
        style={{ fontSize: "var(--text-sm)" }}
      >
        Rejoin game
      </Button>
    </div>
  );
}
