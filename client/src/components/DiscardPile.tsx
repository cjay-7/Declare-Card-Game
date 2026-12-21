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
  count: number;
  onDiscardClick?: () => void;
  /** DISCARD caption under the pile (default on). */
  showLabel?: boolean;
}

const DiscardPile: React.FC<DiscardPileProps> = ({
  topCard,
  count,
  onDiscardClick,
  showLabel = true,
}) => {
  const isClickable = !!onDiscardClick;

  return (
    <div className="pile" data-count={count} data-anchor="pile" data-card-id={topCard?.id}>
      {topCard ? (
        <Card
          suit={topCard.suit}
          rank={topCard.rank}
          isRevealed={true}
          onClick={onDiscardClick}
          describe={
            isClickable ? (name) => `Discard drawn card (top: ${name})` : undefined
          }
        />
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
