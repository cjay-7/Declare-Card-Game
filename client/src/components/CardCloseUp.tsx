// client/src/components/CardCloseUp.tsx - large views of opponent cards you must READ.
//
// On a small table the opponents' cards can be ~44px wide (28px at round over), too small to
// read comfortably. These show the same cards large; they never show a card the board does not
// already show face up:
// - PeekCloseUp: the card a 9/10 peek revealed (opponentRevealedCard), as a non-modal callout
//   near the centre of the table. It does not take focus; Escape or Close dismisses it, and the
//   in-place card stays up until the game hides it.
// - HandCloseUpDialog: at round over, an opponent's revealed hand as a modal dialog (focus moves
//   in, Tab stays in, Escape / Close shut it and focus goes back to the hand's button).
// No animation of their own, so nothing changes under prefers-reduced-motion.
import React, { useEffect, useRef, useState } from "react";
import Card, { type CardRank, type CardSuit } from "./Card";
import { Icon } from "./Icon";
import { peekBoxSize } from "../utils/closeUpSize";
import "./gameEnd.css";

interface ShownCard {
  id: string;
  rank: string;
  suit: string;
}

const RANK_WORD: Record<string, string> = { A: "Ace", J: "Jack", Q: "Queen", K: "King" };
const spoken = (c: ShownCard) => `${RANK_WORD[c.rank] ?? c.rank} of ${c.suit}`;

export interface PeekCloseUpProps {
  /** The peeked card, or null when there is none. */
  peek: { ownerName: string; playerId: string; cardIndex: number; card: ShownCard } | null;
  /** Top-left of the callout in board coordinates. */
  left: number;
  top: number;
  cardW: number;
}

export const PeekCloseUp: React.FC<PeekCloseUpProps> = ({ peek, left, top, cardW }) => {
  const key = peek ? `${peek.playerId}:${peek.cardIndex}:${peek.card.id}:${peek.card.rank}:${peek.card.suit}` : null;
  const [dismissed, setDismissed] = useState<string | null>(null);
  const shown = key !== null && key !== dismissed;
  const boxRef = useRef<HTMLDivElement>(null);
  const focusInside = useRef(false);
  const restoreTo = useRef<HTMLElement | null>(null);

  // Remember what had focus when a card appears; if the callout itself holds focus when it goes
  // away (Close, Escape or the game hiding the peek), focus goes back there.
  useEffect(() => {
    if (!shown) return;
    restoreTo.current = document.activeElement as HTMLElement | null;
    return () => {
      if (focusInside.current) {
        focusInside.current = false;
        const back = restoreTo.current;
        if (back && back !== document.body && document.contains(back)) back.focus();
        else (document.activeElement as HTMLElement | null)?.blur?.();
      }
    };
  }, [shown, key]);

  useEffect(() => {
    if (!shown) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDismissed(key);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [shown, key]);

  if (!shown || !peek) return null;
  const title = `${peek.ownerName}'s card ${peek.cardIndex + 1}`;
  const box = peekBoxSize(cardW);
  return (
    <div
      ref={boxRef}
      className="closeup closeup--peek"
      data-closeup="peek"
      role="status"
      aria-label={title}
      style={{ left: `${left}px`, top: `${top}px`, width: `${box.w}px` }}
      onFocus={() => {
        focusInside.current = true;
      }}
      onBlur={(e) => {
        if (!boxRef.current?.contains(e.relatedTarget as Node | null)) focusInside.current = false;
      }}
    >
      <div className="closeup__head">
        <span className="closeup__title">
          <Icon name="eye" size={16} /> {title}
        </span>
        <button
          type="button"
          className="closeup__close"
          aria-label="Close the large card"
          onClick={() => setDismissed(key)}
        >
          <Icon name="cross" size={18} />
        </button>
      </div>
      <div className="closeup__card" data-closeup-card="" style={{ ["--card-w" as string]: `${cardW}px` }}>
        <Card suit={peek.card.suit as CardSuit} rank={peek.card.rank as CardRank} isRevealed powerless />
      </div>
      <div className="closeup__caption">{spoken(peek.card)}</div>
    </div>
  );
};

const FOCUSABLE = "button:not([disabled]), [href], [tabindex]:not([tabindex='-1'])";

export interface HandCloseUpDialogProps {
  ownerName: string;
  /** The round's total for this hand (the plate's "Name · 23"), when known. */
  total?: number;
  cards: (ShownCard | null)[];
  cardW: number;
  onClose: () => void;
}

export const HandCloseUpDialog: React.FC<HandCloseUpDialogProps> = ({ ownerName, total, cards, cardW, onClose }) => {
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  // Focus goes in on open and back to whatever opened it on close
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    return () => {
      if (opener && document.contains(opener)) opener.focus();
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (e.key !== "Tab") return;
      const focusable = dialogRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE);
      if (!focusable || focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (!dialogRef.current?.contains(active)) {
        e.preventDefault();
        first.focus();
      } else if (e.shiftKey && active === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const title = total === undefined ? `${ownerName}'s cards` : `${ownerName}'s cards · ${total}`;
  const padded = [...cards];
  while (padded.length < 4) padded.push(null);
  return (
    <div className="end-dialog-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="closeup-hand-title"
        className="end-dialog closeup-dialog"
      >
        <div className="closeup-dialog__head">
          <h2 id="closeup-hand-title" className="end-dialog__title">
            {title}
          </h2>
        </div>
        <div className="closeup-dialog__grid" data-closeup-card="" style={{ ["--card-w" as string]: `${cardW}px` }}>
          {padded.slice(0, 4).map((c, i) =>
            c ? (
              <Card key={c.id} suit={c.suit as CardSuit} rank={c.rank as CardRank} isRevealed powerless />
            ) : (
              <div key={`gone-${i}`} className="uniform-card closeup-dialog__gone">
                Eliminated
              </div>
            )
          )}
        </div>
        <div className="closeup-dialog__actions">
          <button ref={closeRef} type="button" className="king-dialog__btn" data-variant="cancel" onClick={onClose}>
            <Icon name="cross" size={16} /> Close
          </button>
        </div>
      </div>
    </div>
  );
};
