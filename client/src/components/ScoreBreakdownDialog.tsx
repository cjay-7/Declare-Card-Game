import React, { useEffect, useRef } from "react";
import { INVALID_DECLARE_PENALTY, type RoundResults } from "../utils/roundResults";
import { Icon } from "./Icon";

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

  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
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
  }, [onClose]);

  const { players, declarerId, declarationValid, lowestRoundScore, winnerIds } = results;
  const declarer = players.find((p) => p.id === declarerId);
  const losers = players.filter((p) => !p.isWinner);
  const loserTotal = losers.reduce((sum, p) => sum + p.roundScore, 0);
  const winners = players.filter((p) => p.isWinner);

  return (
    <div
      className="fixed inset-0 z-[1000000] flex items-center justify-center p-3 bg-black/70"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="score-breakdown-title"
        className="w-full max-w-2xl max-h-[90dvh] overflow-y-auto rounded-2xl border border-outline bg-surface-container text-on-surface p-4 md:p-6"
        style={{ boxShadow: "var(--elevation-3)" }}
      >
        <div className="flex items-start justify-between gap-3 mb-4">
          <h2 id="score-breakdown-title" className="text-2xl font-semibold">
            How the points were calculated
          </h2>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="shrink-0 min-w-[44px] min-h-[44px] rounded-full bg-surface-container-highest hover:bg-surface-container-high text-on-surface"
          >
            <Icon name="cross" size={18} />
          </button>
        </div>

        <ol className="space-y-5 text-sm">
          <li>
            <h3 className="font-semibold mb-1">1. Hand values</h3>
            <p className="text-on-surface-variant mb-2">
              Aces are 1, number cards are face value, J = 11, Q = 12. Red kings (♥ ♦) are 0 and black kings
              (♠ ♣) are 13. Eliminated cards count as 0.
            </p>
            <ul className="space-y-1">
              {players.map((p) => (
                <li key={p.id} className="rounded-lg bg-surface-container-high px-3 py-2">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                    <span className="font-medium break-all">
                      {p.name}
                      {p.id === myId ? " (you)" : ""}
                    </span>
                    <span className="font-semibold">{p.handTotal}</span>
                  </div>
                  <div className="text-on-surface-variant break-words">
                    {p.cards.map((c) => `${c.label} = ${c.points}`).join(" · ")}
                  </div>
                </li>
              ))}
            </ul>
          </li>

          <li>
            <h3 className="font-semibold mb-1">2. The declaration</h3>
            {declarer ? (
              <p className="text-on-surface-variant">
                <span className="text-on-surface font-medium">{declarer.name}</span> declared.{" "}
                {declarationValid
                  ? "The declaration was correct, so there is no penalty."
                  : `The declaration was wrong, so ${INVALID_DECLARE_PENALTY} points were added to their round score (${declarer.handTotal} + ${declarer.penalty} = ${declarer.roundScore}).`}
              </p>
            ) : (
              <p className="text-on-surface-variant">Nobody declared this round.</p>
            )}
          </li>

          <li>
            <h3 className="font-semibold mb-1">3. Who won</h3>
            <p className="text-on-surface-variant">
              The lowest round score wins{lowestRoundScore !== null ? ` (${lowestRoundScore} this round)` : ""}. If
              the declarer only ties for lowest, they lose.{" "}
              {winnerIds.length === 0
                ? "Nobody won this round."
                : `Winner${winners.length > 1 ? "s" : ""}: ${winners.map((w) => w.name).join(", ")}.`}
            </p>
          </li>

          <li>
            <h3 className="font-semibold mb-1">4. Points for the round</h3>
            <p className="text-on-surface-variant mb-2">
              Every loser loses their round score. The winner gains the sum of all the losers' round scores
              {winners.length > 0 ? ` (${loserTotal})` : ""}.
            </p>
            <ul className="space-y-1">
              {players.map((p) => (
                <li
                  key={p.id}
                  className="flex flex-wrap items-baseline justify-between gap-x-3 rounded-lg bg-surface-container-high px-3 py-2"
                >
                  <span className="break-all">{p.name}</span>
                  <span className={`font-semibold ${p.roundPoints > 0 ? "text-success-fg" : p.roundPoints < 0 ? "text-error-fg" : ""}`}>
                    {signed(p.roundPoints)}
                  </span>
                </li>
              ))}
            </ul>
          </li>

          <li>
            <h3 className="font-semibold mb-1">5. Running total</h3>
            <ul className="space-y-1">
              {players.map((p) => (
                <li
                  key={p.id}
                  className="flex flex-wrap items-baseline justify-between gap-x-3 rounded-lg bg-surface-container-high px-3 py-2"
                >
                  <span className="break-all">{p.name}</span>
                  <span>
                    {p.previousScore} {p.roundPoints < 0 ? "−" : "+"} {Math.abs(p.roundPoints)} ={" "}
                    <span className="font-semibold">{p.cumulativeScore}</span>
                  </span>
                </li>
              ))}
            </ul>
          </li>
        </ol>

        <div className="mt-5 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-5 rounded-lg bg-surface-container-highest hover:bg-surface-container-high text-on-surface font-medium"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};

export default ScoreBreakdownDialog;
