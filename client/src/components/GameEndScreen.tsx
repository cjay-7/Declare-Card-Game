import React, { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { useGameContext } from "../contexts/GameContext";
import { bumpGames, shouldShowPrompt } from "../utils/guestPrompt";
import { useRoundResults } from "../utils/useRoundResults";
import ScoreBreakdownDialog from "./ScoreBreakdownDialog";
import { Icon } from "./Icon";
import "./gameEnd.css";

interface GameEndScreenProps {
  onPlayAgain: () => void;
  onReturnToLobby: () => void;
  /** Only the host can start the next round (the server ignores start-game from anyone else). */
  isHost?: boolean;
}

// Same accent as the seat NamePlate (kept in step by hand: plain, peek, spy, skip, blind, seen, zero)
const ACCENTS = [
  "var(--power-plain)",
  "var(--power-peek)",
  "var(--power-spy)",
  "var(--power-skip)",
  "var(--power-blind)",
  "var(--power-seen)",
  "var(--power-zero)",
];
const accentIndex = (playerId: string): number =>
  [...playerId].reduce((sum, c) => sum + c.charCodeAt(0), 0) % 7;

const signed = (n: number) => (n > 0 ? `+${n}` : `${n}`);

/**
 * Result panel shown in the middle of the board (where the deck and discard
 * pile were) once the game is over. The hands around it are revealed.
 */
const GameEndScreen: React.FC<GameEndScreenProps> = ({ onPlayAgain, onReturnToLobby, isHost = true }) => {
  const { gameState, myPlayer } = useGameContext();
  const { user } = useAuth();
  const navigate = useNavigate();
  const results = useRoundResults();
  const [showBreakdown, setShowBreakdown] = useState(false);
  const [savePromptDismissed, setSavePromptDismissed] = useState(false);
  // undefined = not counted yet; null = storage unavailable (show prompt); number = finished-game count
  const [guestGames, setGuestGames] = useState<number | null | undefined>(undefined);
  const guestCountedRef = useRef(false);
  const closeBreakdown = useCallback(() => setShowBreakdown(false), []);
  const listRef = useRef<HTMLUListElement>(null);

  // Count this finished game once per mount for guests (ref guards StrictMode double effects and re-renders)
  useEffect(() => {
    if (!user?.isGuest || gameState?.gameStatus !== "ended" || guestCountedRef.current) return;
    guestCountedRef.current = true;
    setGuestGames(bumpGames());
  }, [user?.isGuest, gameState?.gameStatus]);

  // The list can scroll inside a short sheet: keep the player's own row in view
  const resultsReady = !!results;
  useEffect(() => {
    const list = listRef.current;
    const row = list?.querySelector<HTMLElement>('[data-you="true"]');
    if (!list || !row) return;
    const top = row.offsetTop - list.offsetTop;
    if (top + row.offsetHeight > list.clientHeight) list.scrollTop = top;
  }, [resultsReady]);

  if (!gameState || gameState.gameStatus !== "ended" || !results) {
    return null;
  }

  const me = results.players.find((p) => p.id === myPlayer?.id);
  const iWon = !!me?.isWinner;
  const nobodyWon = results.winnerIds.length === 0;
  const hostName = gameState.players.find((p) => p.isHost)?.name ?? "the host";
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

  return (
    <div className="end-panel">
      <div className="end-panel__head">
        <div className="end-panel__titles">
          <h2 className="end-panel__title" aria-live="polite" data-outcome={nobodyWon ? "none" : iWon ? "won" : "lost"}>
            {title}
          </h2>
          <p className="end-panel__subline">{subline}</p>
        </div>
        {me && (
          <div className="end-panel__total">
            <div className="end-panel__total-label">Your total points</div>
            <div className="end-panel__total-value">{me.cumulativeScore}</div>
            <div
              className="end-panel__delta"
              data-sign={me.roundPoints > 0 ? "plus" : me.roundPoints < 0 ? "minus" : undefined}
            >
              {signed(me.roundPoints)} this round
            </div>
          </div>
        )}
      </div>

      <ul ref={listRef} className="end-list" aria-label="Ranking">
        {results.players.map((p, i) => (
          <li
            key={p.id}
            className="end-row"
            style={{ ["--i" as string]: i }}
            data-you={p.id === myPlayer?.id ? "true" : undefined}
            data-winner={p.isWinner ? "true" : undefined}
          >
            <span className="end-row__rank" data-rank={i + 1}>
              {p.isWinner ? <Icon name="crown" size={18} title="Winner" /> : i + 1}
            </span>
            <span
              className="end-row__avatar"
              aria-hidden="true"
              style={{ ["--accent" as string]: ACCENTS[accentIndex(p.id)] }}
            >
              {p.name.charAt(0).toUpperCase()}
            </span>
            <span className="end-row__name">
              <span title={p.name}>
                {p.name}
                {p.id === myPlayer?.id ? " (you)" : ""}
              </span>
              {p.isDeclarer && <span className="end-row__tag">DECLARED</span>}
            </span>
            <span className="end-row__hand">hand {p.roundScore}</span>
            <span className="end-row__score">{p.cumulativeScore}</span>
          </li>
        ))}
      </ul>

      <div className="end-meta">
      <button type="button" onClick={() => setShowBreakdown(true)} className="end-link">
        <span className="end-link__long">How were points calculated?</span>
        {/* Only one label is displayed at a time (gameEnd.css); display:none also drops the
            other from the accessibility tree, so the spoken name always matches what is shown. */}
        <span className="end-link__short">How points work</span>
      </button>

      {user?.isGuest && guestGames !== undefined && shouldShowPrompt(guestGames) && !savePromptDismissed && (
        <div role="status" className="end-banner">
          <span>Save your account to keep your profile and add friends.</span>
          <span className="end-banner__actions">
            <button type="button" onClick={() => navigate("/register")} className="end-banner__save">
              Save<span className="end-banner__more"> your account</span>
            </button>
            <button
              type="button"
              onClick={() => setSavePromptDismissed(true)}
              aria-label="Dismiss"
              className="end-banner__dismiss"
            >
              <Icon name="cross" size={16} />
            </button>
          </span>
        </div>
      )}
      </div>

      <div className="end-actions">
        <button type="button" onClick={onReturnToLobby} className="end-btn" data-variant="secondary">
          Return to lobby
        </button>
        {isHost ? (
          <button type="button" onClick={onPlayAgain} className="end-btn" data-variant="primary">
            Play again
          </button>
        ) : (
          <p className="end-wait">Waiting for {hostName} to play again</p>
        )}
      </div>

      {showBreakdown && (
        <ScoreBreakdownDialog results={results} myId={myPlayer?.id} onClose={closeBreakdown} />
      )}
    </div>
  );
};

export default GameEndScreen;
