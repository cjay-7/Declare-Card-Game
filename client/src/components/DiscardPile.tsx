import React from "react";
import Card from "./Card";

interface CardType {
  id: string;
  suit: "hearts" | "diamonds" | "clubs" | "spades";
  rank:
    | "A"
    | "2"
    | "3"
    | "4"
    | "5"
    | "6"
    | "7"
    | "8"
    | "9"
    | "10"
    | "J"
    | "Q"
    | "K";
}

interface DiscardPileProps {
  topCard: CardType | null;
  /**
   * The card under the top one (the previous top). Drawn underneath, so while a card flies onto
   * the pile (the new top is hidden until it lands) the pile still shows what it showed before.
   */
  underCard?: CardType | null;
  count: number;
  onDiscardClick?: () => void;
  /** DISCARD caption under the pile (default on). */
  showLabel?: boolean;
}

const DiscardPile: React.FC<DiscardPileProps> = ({
  topCard,
  underCard = null,
  count,
  onDiscardClick,
  showLabel = true,
}) => {
  const isClickable = !!onDiscardClick;

  return (
    <div className="pile" data-count={count} data-anchor="pile">
      {topCard ? (
        <div className="pile__stack">
          {/* Only the top card carries the id: a flight hides it, never the caption or the card under it */}
          <div className="pile__top" data-card-id={topCard.id}>
            <Card
              suit={topCard.suit}
              rank={topCard.rank}
              isRevealed={true}
              onClick={onDiscardClick}
              describe={
                isClickable ? (name) => `Discard drawn card (top: ${name})` : undefined
              }
            />
          </div>
          {/* After the top card in the DOM, so table.css can show it only while the top is flying */}
          {underCard && (
            <div className="pile__under" aria-hidden="true" data-pile-under="">
              <Card suit={underCard.suit} rank={underCard.rank} isRevealed={true} />
            </div>
          )}
        </div>
      ) : (
        <div
          className={`uniform-card pile__empty ${isClickable ? "pile__empty--target" : ""}`}
          onClick={onDiscardClick}
          {...(isClickable
            ? {
                role: "button",
                tabIndex: 0,
                "aria-label": "Discard pile, empty",
                onKeyDown: (e: React.KeyboardEvent) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onDiscardClick?.();
                  }
                },
              }
            : {})}
        >
          <span>Empty</span>
        </div>
      )}
      {showLabel && <span className="pile-caption">DISCARD</span>}
    </div>
  );
};

export default DiscardPile;
