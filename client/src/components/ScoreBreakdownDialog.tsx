import React, { useEffect, useRef } from "react";
import { INVALID_DECLARE_PENALTY, type RoundResults } from "../utils/roundResults";
import { Icon } from "./Icon";
import "./gameEnd.css";

interface ScoreBreakdownDialogProps {
  results: RoundResults;
  myId: string | undefined;
  onClose: () => void;
}

const signed = (n: number) => (n > 0 ? `+${n}` : `${n}`);

/** Step-by-step working of how this round's points were calculated. */
const ScoreBreakdownDialog: React.FC<ScoreBreakdownDialogProps> = ({ results, myId, onClose }) => {
  const closeRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  // Keep the latest onClose without re-running the focus effect on every parent render
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (e.key !== "Tab") return;
      // Keep focus inside the dialog
      const focusable = dialogRef.current?.querySelectorAll<HTMLElement>("button, [href], [tabindex]:not([tabindex='-1'])");
      if (!focusable || focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      previouslyFocused?.focus?.();
    };
  }, []);

  const { players, declarerId, declarationValid, lowestRoundScore, winnerIds } = results;
  const declarer = players.find((p) => p.id === declarerId);
  const losers = players.filter((p) => !p.isWinner);
  const loserTotal = losers.reduce((sum, p) => sum + p.roundScore, 0);
  const winners = players.filter((p) => p.isWinner);

  return (
    <div
      className="end-dialog-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="score-breakdown-title"
        className="end-dialog"
      >
        <div className="end-dialog__head">
          <h2 id="score-breakdown-title" className="end-dialog__title">
            How the points were calculated
          </h2>
          <button ref={closeRef} type="button" onClick={onClose} aria-label="Close" className="end-dialog__close">
            <Icon name="cross" size={18} />
          </button>
        </div>

        <ol className="end-dialog__steps">
          <li>
            <h3 className="end-dialog__step-title">1. Hand values</h3>
            <p className="end-dialog__text">
              Aces are 1, number cards are face value, J = 11, Q = 12. Red kings (hearts and diamonds) are 0
              and black kings (spades and clubs) are 13. Eliminated cards count as 0.
            </p>
            <ul className="end-dialog__rows">
              {players.map((p) => (
                <li key={p.id} className="end-dialog__row">
                  <span className="end-dialog__row-name">
                    {p.name}
                    {p.id === myId ? " (you)" : ""}
                  </span>
                  <span className="end-dialog__row-name">{p.handTotal}</span>
                  <span className="end-dialog__row-detail">
                    {p.cards.map((c) => `${c.label} = ${c.points}`).join(" · ")}
                  </span>
                </li>
              ))}
            </ul>
          </li>

          <li>
            <h3 className="end-dialog__step-title">2. The declaration</h3>
            {declarer ? (
              <p className="end-dialog__text">
                <strong>{declarer.name}</strong> declared.{" "}
                {declarationValid
                  ? "The declaration was correct, so there is no penalty."
                  : `The declaration was wrong, so ${INVALID_DECLARE_PENALTY} points were added to their round score (${declarer.handTotal} + ${declarer.penalty} = ${declarer.roundScore}).`}
              </p>
            ) : (
              <p className="end-dialog__text">Nobody declared this round.</p>
            )}
          </li>

          <li>
            <h3 className="end-dialog__step-title">3. Who won</h3>
            <p className="end-dialog__text">
              The lowest round score wins{lowestRoundScore !== null ? ` (${lowestRoundScore} this round)` : ""}. If
              the declarer only ties for lowest, they lose.{" "}
              {winnerIds.length === 0
                ? "Nobody won this round."
                : `Winner${winners.length > 1 ? "s" : ""}: ${winners.map((w) => w.name).join(", ")}.`}
            </p>
          </li>

          <li>
            <h3 className="end-dialog__step-title">4. Points for the round</h3>
            <p className="end-dialog__text">
              Every loser loses their round score. The winner gains the sum of all the losers' round scores
              {winners.length > 0 ? ` (${loserTotal})` : ""}.
            </p>
            <ul className="end-dialog__rows">
              {players.map((p) => (
                <li key={p.id} className="end-dialog__row">
                  <span className="end-dialog__row-name">{p.name}</span>
                  <span className="end-dialog__plus">{signed(p.roundPoints)}</span>
                </li>
              ))}
            </ul>
          </li>

          <li>
            <h3 className="end-dialog__step-title">5. Running total</h3>
            <ul className="end-dialog__rows">
              {players.map((p) => (
                <li key={p.id} className="end-dialog__row">
                  <span className="end-dialog__row-name">{p.name}</span>
                  <span>
                    {p.previousScore} {p.roundPoints < 0 ? "−" : "+"} {Math.abs(p.roundPoints)} ={" "}
                    <span className="end-dialog__plus">{p.cumulativeScore}</span>
                  </span>
                </li>
              ))}
            </ul>
          </li>
        </ol>

        <div className="end-dialog__foot">
          <button type="button" onClick={onClose} className="end-dialog__close end-dialog__close--text">
            Close
          </button>
        </div>
      </div>
    </div>
  );
};

export default ScoreBreakdownDialog;
