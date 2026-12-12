// client/src/components/HandGrid.tsx - Migrated to use split contexts
import React, { memo } from "react";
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
}

const HandGrid: React.FC<HandGridProps> = memo(({
  cards,
  playerId,
  isCurrentPlayer,
  isDeclarationMode = false,
  onConfirmDeclaration,
  onCancelDeclaration,
  revealAll = false,
  label,
}) => {
  // Use GameContext for all state to ensure proper synchronization
  const {
    gameState,
    selectedCard,
    temporaryRevealedCards,
    opponentRevealedCard,
    swapSelections,
    drawnCard,
    eliminationCardSelection,
    handleSelectCard,
    handleCardClick,
    handleEliminateCard,
    handleEliminationCardSelected,
  } = useGameContext();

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
  
  // Debug: Log elimination state
  if (process.env.NODE_ENV === "development") {
    console.log(`[HandGrid] eliminationUsedThisRound:`, gameState?.eliminationUsedThisRound, `hasAlreadyEliminated:`, hasAlreadyEliminated);
  }


  const isEliminationSelectionActive =
    eliminationCardSelection?.isActive &&
    eliminationCardSelection.eliminatedCardInfo?.eliminatingPlayerId ===
      socket.getId();

  // FIXED: Better card click handling with proper debugging
  const handleCardClickWithValidation = (cardIndex: number) => {
    if (revealAll) return;
    const card = paddedCards[cardIndex];

    console.log(
      `[DEBUG] Card click - Index: ${cardIndex}, IsCurrentPlayer: ${isCurrentPlayer}, DrawnCard: ${
        drawnCard ? drawnCard.rank : "none"
      }, ActivePower: ${activePower || "none"}`
    );

    // Check if trying to interact with eliminated card
    if (card === null) {
      console.log(
        `Cannot interact with eliminated card`
      );
      return;
    }

    // Handle power usage FIRST (highest priority when power is being used)
    if (activePower && canUsePowerOnThisHand) {
      console.log(
        `[POWER] Using ${activePower} power on card at index ${cardIndex}`
      );
      handleCardClick(playerId, cardIndex);
      return;
    }

    // Handle card replacement with drawn card (second priority)
    if (drawnCard && isCurrentPlayer && !(activePower && usingPower)) {
      console.log(
        `[REPLACE] Attempting to replace hand card ${card.rank} with drawn card ${drawnCard.rank}`
      );
      handleSelectCard(card);
      return;
    }

    // Handle elimination card selection mode (third priority)
    if (isEliminationSelectionActive && isCurrentPlayer && card !== null) {
      console.log(`Selecting card at index ${cardIndex} to give to opponent`);
      handleEliminationCardSelected(cardIndex);
      return;
    }

    // Handle regular card selection for current player
    if (isCurrentPlayer) {
      console.log(`[SELECT] Regular card selection for card ${card.rank}`);
      handleSelectCard(card);
      return;
    }

    // Handle opponent card clicks
    console.log(`[OPPONENT] Clicking opponent card at index ${cardIndex}`);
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
          >
            <div
              onClick={() => handleCardClickWithValidation(index)}
              className="cursor-not-allowed"
            >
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
        const shouldReveal = revealAll || (isCurrentPlayer
          ? // Current player logic
            (card.isRevealed && !(index >= 2 && hasDrawnFirstCard)) || // Show revealed cards, but hide initial cards 3&4 after first draw
            (index >= 2 && !hasDrawnFirstCard) || // Cards 3 & 4 visible only before first draw
            temporaryRevealedCards.includes(index) // Temporary power reveals
          : // Opponent logic - ONLY show power-revealed cards
            (opponentRevealedCard?.playerId === playerId &&
              opponentRevealedCard?.cardIndex === index)); // Opponent card revealed by power

        // Debug power reveal logic
        if (isCurrentPlayer && temporaryRevealedCards.includes(index)) {
          console.log(`[HANDGRID DEBUG] Card ${index} should be revealed by power:`, {
            card: card?.rank,
            temporaryRevealedCards,
            shouldReveal
          });
        }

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
        
        // Debug: Log button visibility decision
        if (process.env.NODE_ENV === "development" && hasDiscardCard && !drawnCard) {
          console.log(`[HandGrid] Card ${card?.rank} - showEliminateButton:`, showEliminateButton, {
            eliminationAlreadyUsed,
            hasAlreadyEliminated,
            activePower,
            usingPower,
            eliminationCardSelectionActive: eliminationCardSelection?.isActive
          });
        }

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
        const isTemporarilyRevealedOpponentCard =
          !isCurrentPlayer &&
          opponentRevealedCard?.playerId === playerId &&
          opponentRevealedCard?.cardIndex === index;

        // Use the revealed card data for opponent cards
        const displayCard = isTemporarilyRevealedOpponentCard
          ? opponentRevealedCard.card
          : card;

        return (
          <div
            key={card.id}
            className="hand-slot"
          >
            <div
              onClick={() => handleCardClickWithValidation(index)}
              className={`
                cursor-pointer transition-all duration-200 flex justify-center items-start
                ${showPowerGlow ? "animate-soft-pulse" : ""}
                ${showReplaceGlow ? "animate-soft-pulse" : ""}
              `}
            >
              <div className="inline-block w-fit h-fit">
              <Card
                suit={shouldReveal ? displayCard.suit : undefined}
                rank={shouldReveal ? displayCard.rank : undefined}
                isRevealed={shouldReveal}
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
                animate={
                  (isCurrentPlayer && temporaryRevealedCards.includes(index)) ||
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
                aria-label="Eliminate card"
                title="Eliminate this card (risk penalty if wrong!)"
              >
                <Icon name="cross" size={18} />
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
