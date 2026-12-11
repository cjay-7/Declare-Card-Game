import React, { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { useGameContext } from "../contexts/GameContext";
import { bumpGames, shouldShowPrompt } from "../utils/guestPrompt";
import { useRoundResults } from "../utils/useRoundResults";
import ScoreBreakdownDialog from "./ScoreBreakdownDialog";
import { Icon } from "./Icon";

interface GameEndScreenProps {
  onPlayAgain: () => void;
  onReturnToLobby: () => void;
}

const signed = (n: number) => (n > 0 ? `+${n}` : `${n}`);

/**
 * Result panel shown in the middle of the board (where the deck and discard
 * pile were) once the game is over. The hands around it are revealed.
 */
const GameEndScreen: React.FC<GameEndScreenProps> = ({ onPlayAgain, onReturnToLobby }) => {
  const { gameState, myPlayer } = useGameContext();
  const { user } = useAuth();
  const navigate = useNavigate();
  const results = useRoundResults();
  const [showBreakdown, setShowBreakdown] = useState(false);
  const [savePromptDismissed, setSavePromptDismissed] = useState(false);
  // undefined = not counted yet; null = storage unavailable (show prompt); number = finished-game count
  const [guestGames, setGuestGames] = useState<number | null | undefined>(undefined);
  const guestCountedRef = useRef(false);

  // Count this finished game once per mount for guests (ref guards StrictMode double effects and re-renders)
  useEffect(() => {
    if (!user?.isGuest || gameState?.gameStatus !== "ended" || guestCountedRef.current) return;
    guestCountedRef.current = true;
    setGuestGames(bumpGames());
  }, [user?.isGuest, gameState?.gameStatus]);

  if (!gameState || gameState.gameStatus !== "ended" || !results) {
    return null;
  }

  const me = results.players.find((p) => p.id === myPlayer?.id);
  const iWon = !!me?.isWinner;
  const nobodyWon = results.winnerIds.length === 0;
  const winnerNames = results.players.filter((p) => p.isWinner).map((p) => p.name);

  let title: React.ReactNode;
  let subline: string;
  if (nobodyWon) {
    title = "No winner this round";
    subline = "The declarer only tied for the lowest score.";
  } else if (iWon) {
    title = (
      <>
        <Icon name="crown" size={32} /> You won! <Icon name="crown" size={32} />
      </>
    );
    subline = "Lowest score at the table.";
  } else {
    title = (
      <>
        <Icon name="cross" size={32} /> You lost
      </>
    );
    subline = `Better luck next round. ${winnerNames.join(", ")} won.`;
  }

  const titleColor = nobodyWon ? "text-on-surface" : iWon ? "text-warning" : "text-error-fg";

  return (
    <div
      className="w-full max-w-xl mx-auto rounded-2xl border border-outline bg-surface-container p-2 md:p-3 text-center text-on-surface"
      style={{ boxShadow: "var(--elevation-2)" }}
      aria-live="polite"
    >
      <h2 className={`text-2xl md:text-4xl font-bold leading-tight ${titleColor}`}>{title}</h2>
      <p className="text-sm text-on-surface-variant mt-0.5 break-words [@media(max-height:700px)]:hidden">{subline}</p>

      {me && (
        <div className="mt-1">
          <div className="text-xs uppercase tracking-wide text-on-surface-variant">Your total points</div>
          <div className="text-2xl md:text-3xl font-bold leading-tight">{me.cumulativeScore}</div>
          <div
            className={`text-sm font-semibold ${
              me.roundPoints > 0 ? "text-success-fg" : me.roundPoints < 0 ? "text-error-fg" : "text-on-surface-variant"
            }`}
          >
            {signed(me.roundPoints)} this round
          </div>
        </div>
      )}

      <ul className="mt-2 space-y-1 text-sm text-left [@media(max-height:760px)]:hidden">
        {results.players.map((p) => (
          <li
            key={p.id}
            className="flex items-baseline justify-between gap-3 rounded-lg bg-surface-container-high px-3 py-1.5"
          >
            <span className="min-w-0 break-words">
              {p.isWinner ? <><Icon name="crown" size={14} /> </> : ""}
              {p.name}
              {p.id === myPlayer?.id ? " (you)" : ""}
            </span>
            <span className="shrink-0 font-semibold">
              {p.cumulativeScore}
              <span className="ml-2 text-xs font-normal text-on-surface-variant">hand {p.roundScore}</span>
            </span>
          </li>
        ))}
      </ul>

      <button
        type="button"
        onClick={() => setShowBreakdown(true)}
        className="mt-1 min-h-[44px] px-4 rounded-lg bg-surface-container-highest hover:bg-surface-container-high text-on-surface text-sm font-medium"
      >
        How were points calculated?
      </button>

      {user?.isGuest && guestGames !== undefined && shouldShowPrompt(guestGames) && !savePromptDismissed && (
        <div
          role="status"
          className="mt-1 flex flex-wrap items-center justify-center gap-x-2 rounded-lg border border-outline bg-surface-container-high px-2 text-sm [@media(max-height:560px)]:hidden"
        >
          <span>Save your account to keep your profile and add friends.</span>
          <span className="flex gap-2">
            <button
              type="button"
              onClick={() => navigate("/register")}
              className="min-h-[44px] px-3 rounded-lg bg-surface-container-highest hover:bg-surface-container text-on-surface font-medium"
            >
              Save
            </button>
            <button
              type="button"
              onClick={() => setSavePromptDismissed(true)}
              aria-label="Dismiss"
              className="min-h-[44px] min-w-[44px] rounded-lg text-on-surface-variant hover:text-on-surface"
            >
              <Icon name="cross" size={16} />
            </button>
          </span>
        </div>
      )}

      <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
        <button
          type="button"
          onClick={onPlayAgain}
          className="min-h-[44px] px-6 rounded-lg bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-[var(--on-primary)] font-bold"
        >
          Play again
        </button>
        <button
          type="button"
          onClick={onReturnToLobby}
          className="min-h-[44px] px-4 rounded-lg bg-surface-container-highest hover:bg-surface-container-high text-on-surface font-medium"
        >
          Return to lobby
        </button>
      </div>

      {showBreakdown && (
        <ScoreBreakdownDialog results={results} myId={myPlayer?.id} onClose={() => setShowBreakdown(false)} />
      )}
    </div>
  );
};

export default GameEndScreen;
