/* eslint-disable @typescript-eslint/no-explicit-any */
// Enhanced ActionPanel.tsx - Clear separation of Turn Actions vs Elimination Actions

import React from "react";
import { useGameContext } from "../contexts/GameContext";
import { getActiveCardCount } from "../utils/gameLogic";
import { Icon, type IconName } from "./Icon";

interface ActionPanelProps {
  isPlayerTurn: boolean;
  onDeclare: () => void;
  drawnCard: any;
}

const ActionPanel: React.FC<ActionPanelProps> = ({
  isPlayerTurn,
  onDeclare,
  drawnCard,
}) => {
  const { gameState, myPlayer, swapSelections } = useGameContext();

  // Check if current player has an active power
  const currentPlayer = gameState?.players.find((p) => p.id === myPlayer?.id);
  const activePower = currentPlayer?.activePower;
  const usingPower = currentPlayer?.usingPower;

  // Check if player can declare (must have at least 1 non-eliminated card)
  const canDeclare = currentPlayer ? getActiveCardCount(currentPlayer) > 0 : false;

  const getPowerInstructions = (power: string) => {
    switch (power) {
      case "7":
      case "8":
        return {
          title: `${power} Power: Peek at Your Own Card`,
          description: "Click on one of your own cards to secretly view it.",
          icon: "eye" as IconName,
          color: "peek",
        };
      case "9":
      case "10":
        return {
          title: `${power} Power: Peek at Opponent's Card`,
          description:
            "Click on one of your opponent's cards to secretly view it.",
          icon: "target" as IconName,
          color: "spy",
        };
      case "Q":
        return {
          title: "Queen Power: Unseen Swap",
          description: `Select 2 cards to swap without seeing them first. (${swapSelections.length}/2 selected)`,
          icon: "swap" as IconName,
          color: "blind",
        };
      case "K":
        return {
          title: "King Power: Seen Swap",
          description: `Select 2 cards to swap. Both cards will be revealed to all players before swapping! (${swapSelections.length}/2 selected)`,
          icon: "crown" as IconName,
          color: "seen",
          warning: true,
        };
      default:
        return null;
    }
  };

  // Show power usage UI when player is actively using their power
  if (activePower && usingPower) {
    const powerInfo = getPowerInstructions(activePower);
    if (!powerInfo) return null;

    return (
      <div
        className="p-4 rounded-2xl border-2 border-ink text-ink"
        data-power-using={powerInfo.color}
        style={{ backgroundColor: `var(--power-${powerInfo.color})` }}
      >
        <div className="text-center">
          <div className="flex items-center justify-center mb-2 gap-2">
            <Icon name={powerInfo.icon} size={24} />
            <h3 className="font-bold text-lg">{powerInfo.title}</h3>
          </div>

          <div className="text-sm mb-3">{powerInfo.description}</div>

          {powerInfo.warning && (
            <div className="bg-ink text-on-surface rounded-lg p-2 mb-3">
              <div className="flex items-center justify-center gap-1 text-xs">
                <Icon name="warning" size={14} />
                <strong>Warning:</strong> Both cards will be visible to ALL
                players!
              </div>
            </div>
          )}

          {["Q", "K"].includes(activePower) && swapSelections.length > 0 && (
            <div className="text-xs bg-ink/15 rounded p-2">
              Selected:{" "}
              {swapSelections.map((sel, idx) => (
                <span
                  key={idx}
                  className="inline-block mx-1 px-2 py-1 bg-ink/15 rounded"
                >
                  {sel.playerId === myPlayer?.id ? "Your" : "Opponent's"} card
                </span>
              ))}
            </div>
          )}

          <div className="text-xs mt-2">
            Click on cards to use your power
          </div>
        </div>
      </div>
    );
  }

  // Main action panel
  return (
    <div className="space-y-3">
      {/* Turn-Based Actions Section - Gaming Style */}
      <div className="rounded-xl border-2 border-outline p-3 bg-surface-container">
        {isPlayerTurn ? (
          <div className="space-y-3">
            {drawnCard ? (
              <div className="text-center space-y-2">
                <div className="text-sm font-semibold text-on-surface">
                  Card Drawn! Choose action:
                </div>
                <div className="text-xs text-on-surface">
                  Swipe right to discard • Click hand card to swap
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                {canDeclare ? (
                  <button
                    onClick={onDeclare}
                    className="w-full px-6 py-4 bg-declare rounded-xl text-ink font-display text-base active:translate-y-[3px] transition-transform"
                    title="Declare your hand (must name all remaining card ranks)"
                    style={{
                      minHeight: "44px",
                      boxShadow: "var(--shadow-button-declare)",
                    }}
                  >
                    DECLARE HAND
                  </button>
                ) : (
                  <div className="w-full px-6 py-3 bg-surface-container-high rounded-lg text-on-surface-variant text-sm font-medium cursor-not-allowed text-center">
                    Declare Hand
                    <div className="text-xs mt-1 text-on-surface-variant">
                      (Need at least 1 card)
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="text-center py-2">
            <div className="text-sm text-on-surface-variant font-semibold">Waiting for your turn...</div>
            <div className="text-xs text-on-surface-variant mt-1">
              {gameState?.players[gameState.currentPlayerIndex]?.name || "Unknown"}'s turn
            </div>
          </div>
        )}
      </div>

    </div>
  );
};

export default ActionPanel;
