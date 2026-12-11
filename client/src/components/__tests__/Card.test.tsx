// client/src/components/__tests__/Card.test.tsx
import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import "@testing-library/jest-dom";
import { describe, it, expect, vi } from "vitest";
import Card, {
  type CardSuit,
  type CardRank,
  type CardAnimation,
} from "../Card";

/**
 * Test suite for the Card component
 *
 * This test suite covers all the major functionality of the Card component
 * including rendering, interactions, animations, and accessibility.
 */
describe("Card Component", () => {
  /**
   * Test that the card renders correctly when revealed
   */
  describe("Revealed Card Rendering", () => {
    it("should render a revealed card with suit and rank", () => {
      render(
        <Card
          suit="hearts"
          rank="A"
          isRevealed={true}
        />
      );

      const card = screen.getByRole("button", { name: "A of hearts" });
      expect(card).toHaveTextContent("A");
      expect(card).toHaveTextContent("1 PTS");
      expect(card.querySelector("[data-power]")).toHaveAttribute("data-power", "plain");
    });

    it("should render different suits correctly", () => {
      const suits: CardSuit[] = ["hearts", "diamonds", "clubs", "spades"];
      const expectedGlyphs = ["♥", "♦", "♣", "♠"];

      suits.forEach((suit, index) => {
        const { unmount } = render(
          <Card
            suit={suit}
            rank="A"
            isRevealed={true}
          />
        );

        expect(
          screen.getByRole("button", { name: `A of ${suit}` })
        ).toHaveTextContent(expectedGlyphs[index]);
        unmount();
      });
    });

    it("should render different ranks correctly", () => {
      const ranks: CardRank[] = [
        "A",
        "2",
        "3",
        "4",
        "5",
        "6",
        "7",
        "8",
        "9",
        "10",
        "J",
        "Q",
        "K",
      ];

      ranks.forEach((rank) => {
        const { unmount } = render(
          <Card
            suit="hearts"
            rank={rank}
            isRevealed={true}
          />
        );

        expect(
          screen.getByRole("button", { name: `${rank} of hearts` })
        ).toHaveTextContent(rank);
        unmount();
      });
    });

    it("should use the revealed card sizing and border", () => {
      render(
        <Card
          suit="hearts"
          rank="A"
          isRevealed={true}
        />
      );

      const cardElement = screen.getByRole("button");
      expect(cardElement).toHaveClass("revealed-card-size");
      expect(cardElement).toHaveClass("revealed-card-border");
    });

    it("should colour the suit glyph by suit colour", () => {
      const { unmount } = render(
        <Card suit="hearts" rank="A" isRevealed={true} />
      );
      expect(screen.getByText(/♥/).getAttribute("style")).toContain("--suit-red");
      unmount();

      render(<Card suit="clubs" rank="A" isRevealed={true} />);
      expect(screen.getByText(/♣/).getAttribute("style")).toContain("--suit-black");
    });
  });

  /**
   * Test that the card renders correctly when not revealed
   */
  describe("Unrevealed Card Rendering", () => {
    it("should render a face-down card", () => {
      render(<Card isRevealed={false} />);

      expect(
        screen.getByLabelText("Face-down playing card")
      ).toBeInTheDocument();
      expect(
        screen.getByRole("img", { name: "Face-down playing card" })
      ).toHaveAttribute("src", "/skins/declare/card-back.svg");
      expect(screen.getByRole("button")).toHaveClass("uniform-card");
    });

    it("should not show suit or rank when not revealed", () => {
      render(
        <Card
          suit="hearts"
          rank="A"
          isRevealed={false}
        />
      );

      expect(screen.queryByText("A")).not.toBeInTheDocument();
      expect(screen.queryByText("♥")).not.toBeInTheDocument();
    });
  });

  /**
   * Test card selection functionality
   */
  describe("Card Selection", () => {
    it("should mark the card as pressed when selected", () => {
      render(
        <Card
          suit="hearts"
          rank="A"
          isRevealed={true}
          isSelected={true}
        />
      );

      const cardElement = screen.getByRole("button");
      expect(cardElement).toHaveAttribute("aria-pressed", "true");
    });

    it("should not show selection styling when not selected", () => {
      render(
        <Card
          suit="hearts"
          rank="A"
          isRevealed={true}
          isSelected={false}
        />
      );

      const cardElement = screen.getByRole("button");
      expect(cardElement).toHaveAttribute("aria-pressed", "false");
    });

    it("should call onClick when clicked", () => {
      const handleClick = vi.fn();

      render(
        <Card
          suit="hearts"
          rank="A"
          isRevealed={true}
          onClick={handleClick}
        />
      );

      fireEvent.click(screen.getByRole("button"));
      expect(handleClick).toHaveBeenCalledTimes(1);
    });
  });

  /**
   * Test card highlighting functionality
   */
  describe("Card Highlighting", () => {
    it("should show highlight styling when highlighted", () => {
      render(
        <Card
          suit="hearts"
          rank="A"
          isRevealed={true}
          isHighlighted={true}
        />
      );

      const cardElement = screen.getByRole("button");
      expect(cardElement).toHaveClass("animate-soft-pulse");
    });

    it("should not pulse when it is not highlighted", () => {
      render(
        <Card
          suit="hearts"
          rank="A"
          isRevealed={true}
          isHighlighted={false}
        />
      );

      const cardElement = screen.getByRole("button");
      expect(cardElement).not.toHaveClass("animate-soft-pulse");
    });
  });

  /**
   * Test animation functionality
   */
  describe("Card Animations", () => {
    it("should apply draw animation class", () => {
      render(
        <Card
          suit="hearts"
          rank="A"
          isRevealed={true}
          animate="draw"
        />
      );

      const cardElement = screen.getByRole("button");
      expect(cardElement).toHaveClass("animate-cardDraw");
    });

    it("should apply discard animation class", () => {
      render(
        <Card
          suit="hearts"
          rank="A"
          isRevealed={true}
          animate="discard"
        />
      );

      const cardElement = screen.getByRole("button");
      expect(cardElement).toHaveClass("animate-cardDiscard");
    });

    it("should apply reveal animation class", () => {
      render(
        <Card
          suit="hearts"
          rank="A"
          isRevealed={true}
          animate="reveal"
        />
      );

      const cardElement = screen.getByRole("button");
      expect(cardElement).toHaveClass("animate-cardFlip");
    });

    it("should not apply animation class when animate is none", () => {
      render(
        <Card
          suit="hearts"
          rank="A"
          isRevealed={true}
          animate="none"
        />
      );

      const cardElement = screen.getByRole("button");
      expect(cardElement).not.toHaveClass("animate-cardDraw");
      expect(cardElement).not.toHaveClass("animate-cardDiscard");
      expect(cardElement).not.toHaveClass("animate-cardFlip");
    });
  });

  /**
   * Test accessibility features
   */
  describe("Accessibility", () => {
    it("should have proper ARIA labels for revealed cards", () => {
      render(
        <Card
          suit="hearts"
          rank="A"
          isRevealed={true}
        />
      );

      expect(screen.getByLabelText("A of hearts")).toBeInTheDocument();
    });

    it("should have proper ARIA labels for face-down cards", () => {
      render(<Card isRevealed={false} />);

      expect(
        screen.getByLabelText("Face-down playing card")
      ).toBeInTheDocument();
    });

    it("should not expose a button for a revealed card with no suit or rank", () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      render(<Card isRevealed={true} />);

      expect(screen.queryByRole("button")).not.toBeInTheDocument();
      warn.mockRestore();
    });

    it("should be keyboard accessible when onClick is provided", () => {
      const handleClick = vi.fn();

      render(
        <Card
          suit="hearts"
          rank="A"
          isRevealed={true}
          onClick={handleClick}
        />
      );

      const cardElement = screen.getByRole("button");
      expect(cardElement).toHaveAttribute("tabIndex", "0");

      fireEvent.keyDown(cardElement, { key: "Enter" });
      expect(handleClick).toHaveBeenCalledTimes(1);

      fireEvent.keyDown(cardElement, { key: " " });
      expect(handleClick).toHaveBeenCalledTimes(2);
    });

    it("should not be keyboard accessible when onClick is not provided", () => {
      render(
        <Card
          suit="hearts"
          rank="A"
          isRevealed={true}
        />
      );

      const cardElement = screen.getByRole("button");
      expect(cardElement).toHaveAttribute("tabIndex", "-1");
    });

    it("should indicate pressed state when selected", () => {
      render(
        <Card
          suit="hearts"
          rank="A"
          isRevealed={true}
          isSelected={true}
        />
      );

      const cardElement = screen.getByRole("button");
      expect(cardElement).toHaveAttribute("aria-pressed", "true");
    });
  });

  /**
   * Test edge cases and error handling
   */
  describe("Edge Cases", () => {
    it("should handle missing suit and rank gracefully", () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      render(<Card isRevealed={true} />);

      expect(screen.getByText("Invalid")).toBeInTheDocument();
      expect(warn).toHaveBeenCalled();
      warn.mockRestore();
    });

    it("should render with minimal props", () => {
      render(<Card />);

      expect(
        screen.getByLabelText("Face-down playing card")
      ).toBeInTheDocument();
    });

    it("should handle null highlight state", () => {
      render(
        <Card
          suit="hearts"
          rank="A"
          isRevealed={true}
          isHighlighted={null}
        />
      );

      const cardElement = screen.getByRole("button");
      expect(cardElement).not.toHaveClass("animate-soft-pulse");
    });
  });

  /**
   * Face-up cards are drawn by CardFace, which is decorative: the wrapper
   * carries the accessible name, so the face adds no second label or image role.
   */
  describe("Card Face", () => {
    it("should expose one button and no extra image or label per card", () => {
      render(<Card suit="hearts" rank="7" isRevealed={true} />);

      expect(screen.getAllByRole("button")).toHaveLength(1);
      expect(screen.queryAllByRole("img")).toHaveLength(0);
      expect(screen.getAllByLabelText("7 of hearts")).toHaveLength(1);
    });
  });
});
