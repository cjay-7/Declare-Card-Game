// client/src/components/KingPowerNotification.tsx
// King (seen swap) confirmation: a modal dialog in the card language of the points dialog
// (cream card, ink text, flat buttons >= 44px). Styles live in gameEnd.css.
import React, { useCallback, useEffect, useRef, useState } from "react";
import { useGameContext } from "../contexts/GameContext";
import Card from "./Card";
import { Icon } from "./Icon";
import type { TurnTimerInfo } from "../models/Game";
import "./gameEnd.css";

// Fallback when the server sends no power clock: seconds to decide before the swap is cancelled
const DECISION_SECONDS = 30;

const FOCUSABLE = "button:not([disabled]), [href], [tabindex]:not([tabindex='-1'])";

const KingPowerDialog: React.FC = () => {
  const { kingPowerReveal, handleConfirmKingPowerSwap, handleCancelKingPowerSwap, gameState } =
    useGameContext();
  // The server's power clock covers choosing, selecting and this preview. When it is present the
  // dialog shows that clock, and the server (not this dialog) ends the power when it runs out.
  const turnTimer = (gameState as { turnTimer?: TurnTimerInfo | null } | null | undefined)?.turnTimer;
  const serverClock = turnTimer?.phase === "power" ? turnTimer : null;
  const [timeLeft, setTimeLeft] = useState(DECISION_SECONDS);
  const dialogRef = useRef<HTMLDivElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef(handleCancelKingPowerSwap);
  useEffect(() => {
    cancelRef.current = handleCancelKingPowerSwap;
  });
  const cancel = useCallback(() => cancelRef.current(), []);
  const showConfirmation = !!kingPowerReveal?.showConfirmation;

  // Remember where focus was, give it back when the dialog goes away
  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null;
    return () => previouslyFocused?.focus?.();
  }, []);

  // Initial focus: Confirm when there is a decision to make, else the dialog itself
  useEffect(() => {
    (showConfirmation ? confirmRef.current : dialogRef.current)?.focus();
  }, [showConfirmation]);

  // Escape = Cancel (only while a decision is pending); Tab stays inside the dialog
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (!showConfirmation) return;
        e.stopPropagation();
        cancel();
        return;
      }
      if (e.key !== "Tab") return;
      const focusable = dialogRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE);
      if (!focusable || focusable.length === 0) {
        e.preventDefault();
        dialogRef.current?.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || active === dialogRef.current)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      } else if (!dialogRef.current?.contains(active)) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [showConfirmation, cancel]);

  // Countdown in whole seconds, anchored to the server clock when there is one (re-anchored on
  // every new clock object); without a server clock, a local 30 s that auto-cancels at zero.
  const serverRemainingMs = serverClock?.remainingMs;
  useEffect(() => {
    if (!showConfirmation) return;
    const endsAt = Date.now() + (serverRemainingMs ?? DECISION_SECONDS * 1000);
    const tick = () => setTimeLeft(Math.max(0, Math.ceil((endsAt - Date.now()) / 1000)));
    tick();
    const timer = setInterval(tick, 250);
    return () => clearInterval(timer);
  }, [showConfirmation, serverClock, serverRemainingMs]);
  const serverOwnsClock = !!serverClock;
  useEffect(() => {
    if (showConfirmation && timeLeft === 0 && !serverOwnsClock) cancel();
  }, [showConfirmation, timeLeft, serverOwnsClock, cancel]);

  if (!kingPowerReveal) return null;
  const { card1, card2 } = kingPowerReveal;

  const cardColumn = (c: typeof card1) => (
    <div className="king-dialog__side">
      <h3 className="king-dialog__owner">{c.playerName}'s card</h3>
      <div className="king-dialog__card">
        <Card suit={c.card.suit} rank={c.card.rank} isRevealed={true} isHighlighted={true} animate="reveal" powerless />
      </div>
      <div className="king-dialog__name">
        {c.card.rank} of {c.card.suit}
      </div>
    </div>
  );

  return (
    <div className="end-dialog-backdrop">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="king-power-title"
        tabIndex={-1}
        className="end-dialog king-dialog"
      >
        <div className="king-dialog__head">
          <h2 id="king-power-title" className="end-dialog__title">
            <Icon name="crown" size={28} /> King power
          </h2>
          <p className="king-dialog__lead">
            <strong>{kingPowerReveal.powerUserName}</strong>{" "}
            {showConfirmation
              ? "can see both cards and must decide whether to swap"
              : "is revealing cards before the swap"}
          </p>
        </div>

        <div className="king-dialog__cards">
          {cardColumn(card1)}
          <span className="king-dialog__swap" aria-hidden="true">
            <Icon name="swap" size={32} />
          </span>
          {cardColumn(card2)}
        </div>

        {showConfirmation ? (
          <>
            <p className="king-dialog__message">{kingPowerReveal.message}</p>
            <div className="king-dialog__timer">Auto-cancels in {timeLeft} seconds</div>
            <div className="king-dialog__actions">
              <button
                ref={confirmRef}
                type="button"
                onClick={handleConfirmKingPowerSwap}
                className="king-dialog__btn"
                data-variant="confirm"
              >
                <Icon name="check" size={16} /> Confirm Swap
              </button>
              <button type="button" onClick={cancel} className="king-dialog__btn" data-variant="cancel">
                <Icon name="cross" size={16} /> Cancel
              </button>
            </div>
          </>
        ) : (
          <p className="king-dialog__message">
            <Icon name="refresh" size={16} /> Swapping in progress. Both cards are revealed as the King power requires;
            the swap completes automatically.
          </p>
        )}
      </div>
    </div>
  );
};

const KingPowerNotification: React.FC = () => {
  const { kingPowerReveal } = useGameContext();
  return kingPowerReveal ? <KingPowerDialog /> : null;
};

export default KingPowerNotification;
