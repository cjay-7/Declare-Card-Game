import React, { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { Icon } from "./Icon";
import "./gameInstructions.css";

interface GameInstructionsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const FOCUSABLE = "button, [href], [tabindex]:not([tabindex='-1'])";

/** How to play. A cream-card dialog (same language as the score breakdown): labelled modal, Escape closes, Tab is trapped, focus returns. */
const GameInstructionsModal: React.FC<GameInstructionsModalProps> = ({ isOpen, onClose }) => {
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  // Keep the latest onClose without re-running the focus effect on every parent render
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    if (!isOpen) return;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();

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
      if (e.shiftKey && (active === first || !dialogRef.current?.contains(active))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (active === last || !dialogRef.current?.contains(active))) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
      previouslyFocused?.focus?.();
    };
  }, [isOpen]);

  if (!isOpen) return null;

  return createPortal(
    <div
      className="rules-dialog-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="instructions-heading" className="rules-dialog">
        <div className="rules-dialog__head">
          <h2 id="instructions-heading" className="rules-dialog__title">
            Game Rules
          </h2>
          <button ref={closeRef} type="button" onClick={onClose} aria-label="Close" className="rules-dialog__close">
            <Icon name="cross" size={18} />
          </button>
        </div>

        <div className="rules-dialog__body">
          <section>
            <h3 className="rules-dialog__section-title">Objective</h3>
            <p>Finish the round with the lowest hand total. Any player can end the round by declaring.</p>
          </section>

          <section>
            <h3 className="rules-dialog__section-title">Setup</h3>
            <ul>
              <li>2&ndash;6 players can play at one table.</li>
              <li>Each player gets 4 cards face down.</li>
              <li>You see only 2 of your 4 cards at the start, so remember them.</li>
              <li>The rest of the cards form the draw pile.</li>
            </ul>
          </section>

          <section>
            <h3 className="rules-dialog__section-title">Card values</h3>
            <ul>
              <li>Ace is 1. Cards 2 to 10 are worth their number.</li>
              <li>Jack is 11 and Queen is 12.</li>
              <li>Red kings (hearts and diamonds) are 0. Black kings (spades and clubs) are 13.</li>
              <li>An eliminated card counts as 0.</li>
            </ul>
          </section>

          <section>
            <h3 className="rules-dialog__section-title">Your turn</h3>
            <p>Do one of these:</p>
            <ul>
              <li>
                <strong>Draw</strong> a card, then either <strong>replace</strong> one of your cards with it (the old
                card goes to the discard pile) or <strong>discard</strong> it.
              </li>
              <li>
                <strong>Declare</strong> instead of drawing, when you think you hold the lowest hand.
              </li>
            </ul>
          </section>

          <section>
            <h3 className="rules-dialog__section-title">Time limits</h3>
            <p>Each step of a turn has a clock. When it runs out, the game moves on for you:</p>
            <ul>
              <li><strong>30 seconds</strong> to draw or declare. Then a card is drawn for you.</li>
              <li><strong>20 seconds</strong> to keep or discard the drawn card. Then it is discarded.</li>
              <li><strong>30 seconds</strong> to use a power. Then the power is skipped and the next player goes.</li>
            </ul>
          </section>

          <section>
            <h3 className="rules-dialog__section-title">Special cards</h3>
            <p>A power only fires when you discard a card straight from the draw. A card you swap out of your hand has no power.</p>
            <ul>
              <li><strong>7 and 8:</strong> peek at one of your own cards.</li>
              <li><strong>9 and 10:</strong> peek at one card of another player.</li>
              <li><strong>Jack:</strong> the next player&rsquo;s turn is skipped.</li>
              <li><strong>Queen:</strong> swap any two cards without seeing either.</li>
              <li>
                <strong>King:</strong> pick any two cards. Only you see both, then you choose to swap them or cancel.
              </li>
            </ul>
          </section>

          <section>
            <h3 className="rules-dialog__section-title">Eliminating cards</h3>
            <ul>
              <li>When a card is discarded, anyone can eliminate a card of the same rank from any hand.</li>
              <li>Only one elimination is allowed per round, and the window closes when the next player draws.</li>
              <li>If you eliminate an opponent&rsquo;s card, you give them one of your cards in return.</li>
              <li>A wrong elimination costs you a penalty card.</li>
            </ul>
          </section>

          <section>
            <h3 className="rules-dialog__section-title">Declaring</h3>
            <ul>
              <li>You name the rank of each of your cards, in order.</li>
              <li>If you are wrong, 20 points are added to your round score.</li>
              <li>Every hand is then revealed.</li>
            </ul>
          </section>

          <section>
            <h3 className="rules-dialog__section-title">Scoring</h3>
            <ul>
              <li>A hand is worth the sum of its card values.</li>
              <li>The lowest round score wins. The declarer must be strictly lowest: a tie goes against them.</li>
              <li>The winner gains the sum of everyone else&rsquo;s round scores, and each loser loses their own.</li>
            </ul>
          </section>

          <section>
            <h3 className="rules-dialog__section-title">Motion and sound</h3>
            <ul>
              <li>Cards fly between the deck, the pile and the hands so you can follow every move. The menu switches between Quick and Showy.</li>
              <li>The menu also turns sound on or off. On iPhone and iPad, the silent switch mutes sound too.</li>
            </ul>
          </section>
        </div>

        <div className="rules-dialog__foot">
          <button type="button" onClick={onClose} className="rules-dialog__close rules-dialog__close--text">
            Got it
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};

export default GameInstructionsModal;
