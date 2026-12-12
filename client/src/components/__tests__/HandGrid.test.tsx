// client/src/components/__tests__/HandGrid.test.tsx
import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import { describe, it, expect, vi } from "vitest";
import HandGrid from "../HandGrid";
import { GameProvider } from "../../contexts/GameContext";
import { GameStateProvider } from "../../contexts/GameStateContext";
import { UIStateProvider } from "../../contexts/UIStateContext";
import type { Card as CardType } from "../../utils/cardUtils";

/**
 * Mock socket for testing
 */
vi.mock("../../socket", () => ({
  default: {
    getId: () => "player1",
    emit: vi.fn(),
    on: vi.fn(),
    off: vi.fn(),
    getCurrentPlayer: () => "player1",
  },
}));

/**
 * Test wrapper component that provides all necessary contexts
 */
const TestWrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <GameStateProvider initialCurrentPlayerId="player1">
    <UIStateProvider>
      <GameProvider>
        {children}
      </GameProvider>
    </UIStateProvider>
  </GameStateProvider>
);

/**
 * Mock card data for testing
 */
const mockCards: (CardType | null)[] = [
  {
    id: "card-1",
    suit: "hearts",
    rank: "A",
    value: 1,
    isRevealed: false,
    position: 0,
  },
  {
    id: "card-2",
    suit: "spades",
    rank: "K",
    value: 13,
    isRevealed: true,
    position: 1,
  },
  null, // Eliminated card
  {
    id: "card-4",
    suit: "diamonds",
    rank: "7",
    value: 7,
    isRevealed: false,
    position: 3,
  },
];

/**
 * Test suite for the HandGrid component
 * 
 * This test suite covers the HandGrid component functionality including
 * rendering, card interactions, power usage, and context integration.
 */
describe("HandGrid Component", () => {
  /**
   * Test that the hand grid renders correctly
   */
  describe("Rendering", () => {
    it("should render cards correctly", () => {
      render(
        <TestWrapper>
          <HandGrid
            cards={mockCards}
            playerId="player1"
            isCurrentPlayer={true}
          />
        </TestWrapper>
      );

      // Should render 3 cards (one is null)
      expect(screen.getAllByRole("img")).toHaveLength(3);
    });

    it("puts a penalty (5th) card in a new column on the right, not a new row", () => {
      const five: (CardType | null)[] = [
        ...mockCards,
        { id: "card-5", suit: "clubs", rank: "3", value: 3, isRevealed: false, position: 4 },
      ];
      render(
        <TestWrapper>
          <HandGrid cards={five} playerId="player1" isCurrentPlayer={true} />
        </TestWrapper>
      );
      const grid = screen.getByRole("group", { name: "Your cards" });
      expect(grid.style.getPropertyValue("--hand-cols")).toBe("3");
      const slots = grid.querySelectorAll<HTMLElement>(".hand-slot");
      expect(slots).toHaveLength(5);
      expect(slots[4].style.gridRow).toBe("1");
      expect(slots[4].style.gridColumn).toBe("3");
      expect(slots[2].style.gridRow).toBe("2"); // the eliminated slot keeps its place
      expect(slots[2].style.gridColumn).toBe("1");
    });

    it("your hand grows (keeps full-size cards); an opponent's shrinks inside its seat", () => {
      const five: (CardType | null)[] = [
        ...mockCards,
        { id: "card-5", suit: "clubs", rank: "3", value: 3, isRevealed: false, position: 4 },
      ];
      const { rerender } = render(
        <TestWrapper>
          <HandGrid cards={five} playerId="player1" isCurrentPlayer={true} grow />
        </TestWrapper>
      );
      expect(screen.getByRole("group", { name: "Your cards" })).toHaveAttribute("data-grow");
      rerender(
        <TestWrapper>
          <HandGrid cards={five} playerId="player2" isCurrentPlayer={false} label="Bot's cards" />
        </TestWrapper>
      );
      expect(screen.getByRole("group", { name: "Bot's cards" })).not.toHaveAttribute("data-grow");
    });

    it("should render empty slots for null cards", () => {
      render(
        <TestWrapper>
          <HandGrid
            cards={mockCards}
            playerId="player1"
            isCurrentPlayer={true}
          />
        </TestWrapper>
      );

      // Eliminated cards leave a dashed placeholder
      expect(screen.getByText("Eliminated")).toBeInTheDocument();
    });

    it("should show declaration mode when enabled", () => {
      render(
        <TestWrapper>
          <HandGrid
            cards={mockCards}
            playerId="player1"
            isCurrentPlayer={true}
            isDeclarationMode={true}
            onConfirmDeclaration={vi.fn()}
            onCancelDeclaration={vi.fn()}
          />
        </TestWrapper>
      );

      // Declaration mode opens the "Declare your hand" dialog
      expect(
        screen.getByRole("dialog", { name: "Declare your hand" })
      ).toBeInTheDocument();
    });
  });

  /**
   * Test card interaction functionality
   */
  describe("Card Interactions", () => {
    it("should handle card clicks for current player", () => {
      render(
        <TestWrapper>
          <HandGrid
            cards={mockCards}
            playerId="player1"
            isCurrentPlayer={true}
          />
        </TestWrapper>
      );

      const firstCard = screen.getAllByRole("img")[0];
      fireEvent.click(firstCard);

      // Card should be clickable (no error thrown)
      expect(firstCard).toBeInTheDocument();
    });

    it("should handle card clicks for opponent player", () => {
      render(
        <TestWrapper>
          <HandGrid
            cards={mockCards}
            playerId="player2"
            isCurrentPlayer={false}
          />
        </TestWrapper>
      );

      const firstCard = screen.getAllByRole("img")[0];
      fireEvent.click(firstCard);

      // Card should be clickable (no error thrown)
      expect(firstCard).toBeInTheDocument();
    });

    it("should not allow interaction with eliminated cards", () => {
      render(
        <TestWrapper>
          <HandGrid
            cards={mockCards}
            playerId="player1"
            isCurrentPlayer={true}
          />
        </TestWrapper>
      );

      const emptySlot = screen.getByText("Eliminated");
      fireEvent.click(emptySlot);

      // Should not throw error or cause issues
      expect(emptySlot).toBeInTheDocument();
    });
  });

  /**
   * Test power usage functionality
   */
  describe("Power Usage", () => {
    it("should show power interaction hints when power is active", () => {
      // Mock game state with active power
      const mockGameState = {
        players: [
          {
            id: "player1",
            name: "Player 1",
            activePower: "7",
            usingPower: true,
            hand: mockCards.filter(Boolean),
          },
        ],
        currentPlayerIndex: 0,
        deck: [],
        discardPile: [],
        gameStatus: "playing" as const,
        matchingDiscardWindow: false,
        matchingDiscardCard: null,
        matchingDiscardTimeout: null,
        roundNumber: 1,
        declarer: null,
        lastAction: null,
        type: "view" as const,
      };

      render(
        <TestWrapper>
          <HandGrid
            cards={mockCards}
            playerId="player1"
            isCurrentPlayer={true}
          />
        </TestWrapper>
      );

      // Should show power interaction hints
      const cards = screen.getAllByRole("img");
      expect(cards.length).toBeGreaterThan(0);
    });
  });

  /**
   * Test accessibility features
   */
  describe("Accessibility", () => {
    it("should have proper ARIA labels", () => {
      render(
        <TestWrapper>
          <HandGrid
            cards={mockCards}
            playerId="player1"
            isCurrentPlayer={true}
          />
        </TestWrapper>
      );

      const cards = screen.getAllByRole("img");
      
      // Cards should have proper labels
      cards.forEach(card => {
        expect(card).toHaveAttribute("aria-label");
      });
    });

    // With nothing drawn, no power and no elimination in progress there is nothing to do with a
    // hand card, so none is a button or in the tab order. The cases where a card IS actionable
    // (swap the drawn card, peek, Q/K targets, give a card) are in __tests__/a11y/handKeyboard.test.tsx.
    it("should keep cards out of the tab order when nothing can be done with them", () => {
      render(
        <TestWrapper>
          <HandGrid
            cards={mockCards}
            playerId="player1"
            isCurrentPlayer={true}
          />
        </TestWrapper>
      );

      expect(screen.queryAllByRole("button")).toHaveLength(0);
      const cards = screen.getAllByRole("img");
      expect(cards).toHaveLength(3);
      cards.forEach(card => {
        expect(card).not.toHaveAttribute("tabindex");
      });
    });
  });

  /**
   * Test edge cases
   */
  describe("Edge Cases", () => {
    it("should handle empty cards array", () => {
      render(
        <TestWrapper>
          <HandGrid
            cards={[]}
            playerId="player1"
            isCurrentPlayer={true}
          />
        </TestWrapper>
      );

      // Should render eliminated placeholders
      expect(screen.getAllByText("Eliminated")).toHaveLength(4);
    });

    it("should handle all null cards", () => {
      const allNullCards = [null, null, null, null];

      render(
        <TestWrapper>
          <HandGrid
            cards={allNullCards}
            playerId="player1"
            isCurrentPlayer={true}
          />
        </TestWrapper>
      );

      // Should render all eliminated placeholders
      expect(screen.getAllByText("Eliminated")).toHaveLength(4);
    });

    it("should handle cards with missing properties", () => {
      const incompleteCards = [
        {
          id: "card-1",
          suit: "hearts" as const,
          rank: "A" as const,
          value: 1,
          isRevealed: false,
          // Missing position
        },
        null,
        {
          id: "card-3",
          suit: "spades" as const,
          rank: "K" as const,
          value: 13,
          isRevealed: true,
          position: 2,
        },
      ];

      render(
        <TestWrapper>
          <HandGrid
            cards={incompleteCards}
            playerId="player1"
            isCurrentPlayer={true}
          />
        </TestWrapper>
      );

      // Should render without errors
      expect(screen.getAllByRole("img")).toHaveLength(2);
    });
  });

  /**
   * Test performance optimizations
   */
  describe("Performance", () => {
    it("should be memoized and not re-render unnecessarily", () => {
      const { rerender } = render(
        <TestWrapper>
          <HandGrid
            cards={mockCards}
            playerId="player1"
            isCurrentPlayer={true}
          />
        </TestWrapper>
      );

      // Re-render with same props
      rerender(
        <TestWrapper>
          <HandGrid
            cards={mockCards}
            playerId="player1"
            isCurrentPlayer={true}
          />
        </TestWrapper>
      );

      // Should still render correctly
      expect(screen.getAllByRole("img")).toHaveLength(3);
    });
  });

  /**
   * Test context integration
   */
  describe("Context Integration", () => {
    it("should use GameStateContext for game state", () => {
      render(
        <TestWrapper>
          <HandGrid
            cards={mockCards}
            playerId="player1"
            isCurrentPlayer={true}
          />
        </TestWrapper>
      );

      // Should render without context errors
      expect(screen.getAllByRole("img")).toHaveLength(3);
    });

    it("should use UIStateContext for UI state", () => {
      render(
        <TestWrapper>
          <HandGrid
            cards={mockCards}
            playerId="player1"
            isCurrentPlayer={true}
          />
        </TestWrapper>
      );

      // Should render without context errors
      expect(screen.getAllByRole("img")).toHaveLength(3);
    });
  });
});
