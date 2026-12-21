import React from "react";
import Card from "./Card";

interface CardType {
  id?: string;
  suit: "hearts" | "diamonds" | "clubs" | "spades";
  rank: "A" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "10" | "J" | "Q" | "K";
}

interface DeckProps {
  cardsRemaining: number;
  /** The draw callback; only called while the deck is drawable. */
  onDeckClick?: () => void;
  drawnCard?: CardType | null;
  /**
   * The drawn card I just played, shown (not actionable, data-pending) until the server's
   * state says where it went. Ignored while drawnCard is set.
   */
  pendingCard?: CardType | null;
  onDrawnCardSwipe?: () => void;
  canDiscardDrawnCard?: boolean;
  isPlayerTurn?: boolean;
  /**
   * Whether the local player may draw now. The gate lives in GameBoard. When
   * omitted, the deck is drawable whenever it has a callback and no drawn card.
   */
  canDraw?: boolean;
  /** Show the TAP TO DRAW caption while drawable (default on; the table always has room for it). */
  showCaption?: boolean;
}

/**
 * The deck is the draw button: there is no other draw control. When the local
 * player can draw it glows (--glow-draw) and says TAP TO DRAW; otherwise it is
 * aria-disabled and ignores clicks.
 */
const Deck: React.FC<DeckProps> = ({
  cardsRemaining,
  onDeckClick,
  drawnCard,
  pendingCard,
  onDrawnCardSwipe,
  canDiscardDrawnCard = false,
  isPlayerTurn = false,
  canDraw,
  showCaption = true,
}) => {
  const shownCard = drawnCard ?? pendingCard ?? null;
  const pending = !drawnCard && !!pendingCard;
  const drawable = (canDraw ?? true) && !!onDeckClick && !shownCard;
  const showDrawnCard = !!shownCard;

  const draw = () => {
    if (drawable) onDeckClick?.();
  };

  return (
    <div className="deck" data-anchor="deck">
      <div
        role="button"
        aria-label="Draw a card"
        aria-disabled={drawable ? undefined : "true"}
        tabIndex={drawable ? 0 : -1}
        data-can-draw={drawable ? "true" : undefined}
        data-count={cardsRemaining}
        className="deck__button"
        onClick={draw}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            draw();
          }
        }}
      >
        {/* The face-down card is decorative: the button above carries the name. */}
        <div className={`deck__card ${showDrawnCard ? "deck__card--under" : ""}`} aria-hidden="true">
          <Card isRevealed={false} />
        </div>
        {drawable && showCaption && <span className="pile-caption pile-caption--draw">TAP TO DRAW</span>}
      </div>

      {/* Drawn card: on top of the deck, swipe right to discard */}
      {showDrawnCard && shownCard && (
        <div
          className={pending ? "deck__drawn" : "deck__drawn animate-cardFlip"}
          data-card-id={shownCard.id}
          data-pending={pending ? "true" : undefined}
        >
          <Card
            suit={shownCard.suit}
            rank={shownCard.rank}
            isRevealed={true}
            isSelected={false}
            swipeable={!pending && isPlayerTurn && canDiscardDrawnCard}
            onSwipeDown={!pending && isPlayerTurn && canDiscardDrawnCard ? onDrawnCardSwipe : undefined}
          />
        </div>
      )}
    </div>
  );
};

export default Deck;
