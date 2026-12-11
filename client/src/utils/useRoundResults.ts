import { useEffect, useMemo, useState } from "react";
import { useGameContext } from "../contexts/GameContext";
import { computeRoundResults, type RoundResults } from "./roundResults";

/**
 * Round results for the ended game, or null while the game is not over.
 * Winners come from the server's `game-ended` event (re-dispatched on window),
 * falling back to each player's isWinner flag.
 */
export function useRoundResults(): RoundResults | null {
  const { gameState } = useGameContext();
  const [winnersFromEvent, setWinnersFromEvent] = useState<string[]>([]);

  useEffect(() => {
    const onWinners = (event: Event) => {
      const winners = (event as CustomEvent).detail?.winners;
      setWinnersFromEvent(Array.isArray(winners) ? winners : []);
    };
    window.addEventListener("game-ended-winners", onWinners);
    return () => window.removeEventListener("game-ended-winners", onWinners);
  }, []);

  // A new game must not inherit the previous game's winners
  useEffect(() => {
    if (gameState?.gameStatus === "playing") setWinnersFromEvent([]);
  }, [gameState?.gameStatus]);

  return useMemo(() => {
    if (!gameState || gameState.gameStatus !== "ended" || gameState.players.length === 0) {
      return null;
    }
    return computeRoundResults(gameState.players as unknown as Parameters<typeof computeRoundResults>[0], gameState.declarer, winnersFromEvent);
  }, [gameState, winnersFromEvent]);
}
