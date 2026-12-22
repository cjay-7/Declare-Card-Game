// client/src/components/HandGrid.tsx - Migrated to use split contexts
import React, { memo } from "react";
import { handColumns, handSlotPlacement } from "../utils/handGrid";
import Card from "./Card";
import { useGameContext } from "../contexts/GameContext";
import socket from "../socket";
import type { Card as CardType } from "../utils/cardUtils";
import { DeclarationMode } from "./HandGrid/DeclarationMode";
import { Icon } from "./Icon";
import { powerColorKey } from "../utils/powerColors";

interface HandGridProps {
  cards: (CardType | null)[];
  playerId: string;
  isCurrentPlayer: boolean;
  isPlayerTurn?: boolean;
  isDeclarationMode?: boolean;
  onConfirmDeclaration?: (declaredRanks: string[]) => void;
  onCancelDeclaration?: () => void;
  /** Game over: show every card face up and disable all interaction. */
  revealAll?: boolean;
  /** Accessible name of the hand ("Your cards", "Maya's cards"). */
  label?: string;
  /** Your own hand: extra columns keep the cards' size (the panel widens) instead of shrinking. */
  grow?: boolean;
}


/** Pin a slot to its cell, so a penalty card opens a column on the right. */
const slotStyle = (index: number): React.CSSProperties => {
  const { row, col } = handSlotPlacement(index);
  return { gridRow: String(row), gridColumn: String(col) };
};

const HandGrid: React.FC<HandGridProps> = memo(({
  cards,
  playerId,
  isCurrentPlayer,
  isDeclarationMode = false,
  onConfirmDeclaration,
  onCancelDeclaration,
  revealAll = false,
  label,
  grow = false,
}) => {
  // Use GameContext for all state to ensure proper synchronization
  const {
    gameState,
    selectedCard,
    temporaryRevealedCards,
    temporaryRevealedCardData,
    opponentRevealedCard,
    swapSelections,
    drawnCard,
    eliminationCardSelection,
    handleSelectCard,
    handleCardClick,
    handleEliminateCard,
    handleEliminationCardSelected,
    lastSwap,
  } = useGameContext();
  // A Queen/King swap just moved a card into this slot: it glows (the motion engine flies the cards).
  const swappedHere = (index: number) =>
    lastSwap &&
    ((lastSwap.a.playerId === playerId && lastSwap.a.index === index) ||
      (lastSwap.b.playerId === playerId && lastSwap.b.index === index))
      ? lastSwap.power === "K"
        ? "seen"
        : "blind"
      : undefined;

  // Use server's firstCardDrawn flag instead of local state (not in the GameState type)
  const hasDrawnFirstCard =
    (gameState as { firstCardDrawn?: boolean } | null)?.firstCardDrawn || false;

  // Check if current player has an active power
  const currentPlayer = gameState?.players.find((p) => p.id === socket.getId());
  const activePower = currentPlayer?.activePower;
  const usingPower = currentPlayer?.usingPower;

  // Check if this hand should show power interaction hints
  const canUsePowerOnThisHand =
    activePower && usingPower &&
    ((["7", "8"].includes(activePower) && isCurrentPlayer) ||
      (["9", "10"].includes(activePower) && !isCurrentPlayer) ||
      ["Q", "K"].includes(activePower));

  // Ensure we always have 4 positions (pad with nulls if needed)
  const paddedCards: (CardType | null)[] = [...cards];
  while (paddedCards.length < 4) {
    paddedCards.push(null);
  }

  // Check if there's a card in the discard pile for elimination
  const hasDiscardCard =
    gameState?.discardPile && gameState.discardPile.length > 0;

  // Check if ANY player has eliminated this round (only one elimination per round total)
  const hasAlreadyEliminated = gameState?.eliminationUsedThisRound || false;
  


  const isEliminationSelectionActive =
    eliminationCardSelection?.isActive &&
    eliminationCardSelection.eliminatedCardInfo?.eliminatingPlayerId ===
      socket.getId();

  // Who owns this hand, for the eliminate buttons' names ("your card 2", "Maya's card 3").
  const ownerName = gameState?.players.find((p) => p.id === playerId)?.name;
  const ownerPossessive = isCurrentPlayer
    ? "your"
    : ownerName
    ? `${ownerName}'s`
    : "opponent's";

  // A card is a button (and in the tab order) only while clicking it does something.
  // Mirrors the branches of handleCardClickWithValidation that act on a hand card.
  const canActOnCards =
    !revealAll &&
    (!!canUsePowerOnThisHand ||
      (!!drawnCard && isCurrentPlayer && !(activePower && usingPower)) ||
      (!!isEliminationSelectionActive && isCurrentPlayer));

  // Card click handling
  const handleCardClickWithValidation = (cardIndex: number) => {
    if (revealAll) return;
    const card = paddedCards[cardIndex];


    // Check if trying to interact with eliminated card
    if (card === null) {
      return;
    }

    // Handle power usage FIRST (highest priority when power is being used)
    if (activePower && canUsePowerOnThisHand) {
      handleCardClick(playerId, cardIndex);
      return;
    }

    // Handle card replacement with drawn card (second priority)
    if (drawnCard && isCurrentPlayer && !(activePower && usingPower)) {
      handleSelectCard(card);
      return;
    }

    // Handle elimination card selection mode (third priority)
    if (isEliminationSelectionActive && isCurrentPlayer && card !== null) {
      handleEliminationCardSelected(cardIndex);
      return;
    }

    // Handle regular card selection for current player
    if (isCurrentPlayer) {
      handleSelectCard(card);
      return;
    }

    // Handle opponent card clicks
    handleCardClick(playerId, cardIndex);
  };

  // Show declaration mode if enabled and it's the current player
  if (isDeclarationMode && isCurrentPlayer && onConfirmDeclaration && onCancelDeclaration) {
    return (
      <DeclarationMode
        cards={paddedCards}
        onConfirm={onConfirmDeclaration}
        onCancel={onCancelDeclaration}
      />
    );
  }

  return (
    <div
      role="group"
      aria-label={label ?? (isCurrentPlayer ? "Your cards" : "Cards")}
      className="hand-grid grid grid-cols-2 relative"
      data-extra-cols={handColumns(paddedCards.length) > 2 ? "" : undefined}
      data-grow={grow ? "" : undefined}
      style={{ ["--hand-cols" as string]: String(handColumns(paddedCards.length)) }}
    >

      {/* Elimination card selection overlay */}
      {isEliminationSelectionActive && isCurrentPlayer && (
        <div className="hand-overlay hand-overlay--eliminate">
          <div className="hand-overlay__label animate-soft-pulse">
            Select a card to give to{" "}
            {eliminationCardSelection?.eliminatedCardInfo?.cardOwnerName}
          </div>
        </div>
      )}

      {/* Power interaction overlay */}
      {canUsePowerOnThisHand && paddedCards.some((card) => card !== null) && (
        <div className="hand-overlay hand-overlay--target">
          <div className="hand-overlay__label">
            {["7", "8"].includes(activePower)
              ? "Peek at your card"
              : ["9", "10"].includes(activePower)
              ? "Peek at opponent's card"
              : ["Q", "K"].includes(activePower)
              ? `Select cards to swap (${
                  activePower === "Q" ? "unseen" : "seen"
                })`
              : "Use power"}
          </div>
        </div>
      )}


      {paddedCards.map((card, index) => {
        if (card === null) {
          // Render eliminated card placeholder
        return (
          <div
            key={`eliminated-${index}`}
            className="hand-slot"
            data-slot-player={playerId}
            data-slot-index={index}
            data-swapped={swappedHere(index)}
            style={slotStyle(index)}
          >
            <div className="cursor-not-allowed">
              <div className="uniform-card hand-slot__eliminated">
                <span>Eliminated</span>
              </div>
            </div>
          </div>
        );
        }

        // Determine if this card should be revealed
        // Logic for CURRENT PLAYER: Start with cards 3&4 visible, hide ALL cards after first draw, only show via powers/temporary reveals
        // Logic for OPPONENTS: ONLY show cards revealed by powers, NEVER show isRevealed cards
        const isStartingCard = index === 2 || index === 3;
        const wantsReveal = revealAll || (isCurrentPlayer
          ? // Current player logic
            (card.isRevealed && !(isStartingCard && hasDrawnFirstCard)) || // Show revealed cards, but hide initial cards 3&4 after first draw
            (isStartingCard && !hasDrawnFirstCard) || // Cards 3 & 4 visible only before first draw
            temporaryRevealedCards.includes(card.id) // Temporary power reveals (by card id)
          : // Opponent logic - ONLY show power-revealed cards
            opponentRevealedCard?.card.id === card.id); // Opponent card revealed by power (by card id)


        // Check if this card matches the top discard card rank for elimination
        const topDiscardCard = gameState?.discardPile && gameState.discardPile.length > 0
          ? gameState.discardPile[gameState.discardPile.length - 1]
          : null;
        void topDiscardCard;

        // Debug card matching for Cabo elimination
        // if (topDiscardCard && card) {
        //   console.log(`[CABO ELIMINATION] Card ${card.rank} vs Discard ${topDiscardCard.rank} - Risk: ${!cardMatchesDiscard ? 'PENALTY if eliminated' : 'SAFE elimination'}`);
        // }

        // Hide elimination button if:
        // 1. There's a drawn card (player is in draw/replace phase)
        // 2. No discard card available
        // 3. An elimination has already been used this round (room-level check)
        // 4. Player is using a power
        // 5. Elimination card selection is active (elimination in progress)
        const eliminationAlreadyUsed = gameState?.eliminationUsedThisRound === true;
        const showEliminateButton =
          !revealAll &&
          !drawnCard &&
          hasDiscardCard &&
          !eliminationAlreadyUsed &&
          !hasAlreadyEliminated &&
          !(activePower && usingPower) &&
          !eliminationCardSelection?.isActive &&
          card !== null;
        

        // Debug elimination button logic for Cabo
        // if (topDiscardCard && card) {
        //   console.log(`[CABO ELIMINATION DEBUG] Card ${card.rank} (${playerId}):`, {
        //     hasDiscardCard,
        //     hasAlreadyEliminated,
        //     activePower: !!activePower,
        //     usingPower: !!usingPower,
        //     eliminationBlocked: gameState?.eliminationBlocked,
        //     cardMatchesDiscard,
        //     showEliminateButton
        //   });
        // }

        // Check if this card is selected for swapping
        const isSelectedForSwap = swapSelections.some(
          (sel) => sel.playerId === playerId && sel.cardIndex === index
        );

        // Show power glow effect when card can be used with active power
        const showPowerGlow = canUsePowerOnThisHand && card !== null;

        // Show replace glow effect when there's a drawn card to replace with
        const showReplaceGlow = drawnCard && isCurrentPlayer && !(activePower && usingPower);

        // Check if this is a temporarily revealed opponent card by power
        // Reveals follow the card id, not the slot: a card moved into this slot never shows
        // the face of the card that was peeked here before
        const isTemporarilyRevealedOpponentCard =
          !isCurrentPlayer && !!opponentRevealedCard && opponentRevealedCard.card.id === card.id;

        // A peeked face comes from the peek event, never from the hand in the game state
        // (the server sends face-down cards without rank or suit)
        const peekedOwnCard =
          isCurrentPlayer && temporaryRevealedCards.includes(card.id)
            ? temporaryRevealedCardData?.[card.id]
            : undefined;
        const displayCard = isTemporarilyRevealedOpponentCard && opponentRevealedCard
          ? opponentRevealedCard.card
          : peekedOwnCard ?? card;
        // Nothing to show face up without a face: stay face down
        const shouldReveal = wantsReveal && !!displayCard.rank && !!displayCard.suit;

        return (
          <div
            key={card.id}
            className="hand-slot"
            data-card-id={card.id}
            data-slot-player={playerId}
            data-slot-index={index}
            data-swapped={swappedHere(index)}
            style={slotStyle(index)}
          >
            <div
              className={`
                transition-all duration-200 flex justify-center items-start
                ${showPowerGlow ? "animate-soft-pulse" : ""}
                ${showReplaceGlow ? "animate-soft-pulse" : ""}
              `}
            >
              <div className="inline-block w-fit h-fit">
              <Card
                suit={shouldReveal ? displayCard.suit : undefined}
                rank={shouldReveal ? displayCard.rank : undefined}
                isRevealed={shouldReveal}
                powerless
                isSelected={
                  (selectedCard?.cardId === card.id && isCurrentPlayer) ||
                  isSelectedForSwap
                }
                powerTarget={showPowerGlow && activePower ? powerTargetKind(activePower) : undefined}
                isHighlighted={
                  showPowerGlow ||
                  isTemporarilyRevealedOpponentCard ||
                  showReplaceGlow
                }
                onClick={
                  canActOnCards ? () => handleCardClickWithValidation(index) : undefined
                }
                animate={
                  (isCurrentPlayer && temporaryRevealedCards.includes(card.id)) ||
                  isTemporarilyRevealedOpponentCard
                    ? "reveal"
                    : undefined
                }
              />
              </div>
            </div>

            {/* Swap selection indicator */}
            {isSelectedForSwap && (
              <div className="hand-badge hand-badge--swap animate-soft-pulse">
                {swapSelections.findIndex(
                  (sel) => sel.playerId === playerId && sel.cardIndex === index
                ) + 1}
              </div>
            )}

            {/* Replace indicator for drawn card mode */}
            {showReplaceGlow && !isSelectedForSwap && (
              <div className="hand-badge hand-badge--replace animate-soft-pulse" aria-hidden="true">
                <Icon name="swap" size={14} />
              </div>
            )}

            {/* Power indicator for active powers */}
            {showPowerGlow && !isSelectedForSwap && !showReplaceGlow && (
              <div className="hand-badge hand-badge--active animate-soft-pulse">
                {activePower}
              </div>
            )}

            {/* Temporary reveal indicator for power-revealed cards */}
            {isTemporarilyRevealedOpponentCard && (
              <div className="hand-badge hand-badge--revealed animate-soft-pulse" aria-hidden="true">
                <Icon name="eye" size={14} />
              </div>
            )}

            {/* Eliminate button */}
            {showEliminateButton && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  handleEliminateCard(card.id);
                }}
                type="button"
                className="hand-eliminate"
                aria-label={`Eliminate ${ownerPossessive} card ${index + 1}`}
                title="Eliminate this card (risk penalty if wrong!)"
              >
                <Icon name="cross" size={14} />
              </button>
            )}

          </div>
        );
      })}
    </div>
  );
});

/** --power-* key for a power-target ring; a King's colour depends on its suit, which the target does not know. */
function powerTargetKind(power: string) {
  const key = powerColorKey(power);
  return key === "plain" ? undefined : key;
}

// Set display name for debugging
HandGrid.displayName = "HandGrid";

export default HandGrid;
