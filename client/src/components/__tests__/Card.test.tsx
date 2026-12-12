// client/src/components/__tests__/Card.test.tsx
import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import "@testing-library/jest-dom";
import { describe, it, expect, vi } from "vitest";
import { join } from "node:path";
import { SRC_DIR, readText } from "../../__tests__/design/scan";
import { SkinProvider } from "../../skins/SkinContext";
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

      const card = screen.getByRole("img", { name: "Ace of hearts" });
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
          screen.getByRole("img", { name: `Ace of ${suit}` })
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

        const word: Partial<Record<CardRank, string>> = { A: "Ace", J: "Jack", Q: "Queen", K: "King" };
        expect(
          screen.getByRole("img", { name: `${word[rank] ?? rank} of hearts` })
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

      const cardElement = screen.getByRole("img");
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
      const { container } = render(<Card isRevealed={false} />);

      expect(
        screen.getByLabelText("Face-down card")
      ).toBeInTheDocument();
      expect(container.querySelector("img")).toHaveAttribute(
        "src",
        "/skins/declare/card-back.svg"
      );
      expect(screen.getByRole("img", { name: "Face-down card" })).toHaveClass("uniform-card");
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
          onClick={() => {}}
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
          onClick={() => {}}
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

      const cardElement = screen.getByRole("img");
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

      const cardElement = screen.getByRole("img");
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

      const cardElement = screen.getByRole("img");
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

      const cardElement = screen.getByRole("img");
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

      const cardElement = screen.getByRole("img");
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

      const cardElement = screen.getByRole("img");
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

      expect(screen.getByLabelText("Ace of hearts")).toBeInTheDocument();
    });

    it("should have proper ARIA labels for face-down cards", () => {
      render(<Card isRevealed={false} />);

      expect(
        screen.getByLabelText("Face-down card")
      ).toBeInTheDocument();
    });

    it("should not expose a button for a revealed card with no suit or rank", () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      render(<Card isRevealed={true} />);

      expect(screen.queryByRole("img")).not.toBeInTheDocument();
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

      // Not a button, so not in the tab order either.
      const cardElement = screen.getByRole("img");
      expect(cardElement).not.toHaveAttribute("tabIndex");
      expect(screen.queryByRole("button")).not.toBeInTheDocument();
    });

    it("should indicate pressed state when selected", () => {
      render(
        <Card
          suit="hearts"
          rank="A"
          isRevealed={true}
          isSelected={true}
          onClick={() => {}}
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
        screen.getByLabelText("Face-down card")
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

      const cardElement = screen.getByRole("img");
      expect(cardElement).not.toHaveClass("animate-soft-pulse");
    });
  });

  /**
   * Face-up cards are drawn by CardFace, which is decorative: the wrapper
   * carries the accessible name, so the face adds no second label or image role.
   */
  describe("Card Face", () => {
    it("should expose one button and no extra image or label per card", () => {
      render(<Card suit="hearts" rank="7" isRevealed={true} onClick={() => {}} />);

      expect(screen.getAllByRole("button")).toHaveLength(1);
      expect(screen.queryAllByRole("img")).toHaveLength(0);
      expect(screen.getAllByLabelText("7 of hearts")).toHaveLength(1);
    });
  });
});

/** Card states layered on the skin: selected, power target, compact label, reduced-motion reveal. */
describe("Card states", () => {
  const cardCss = readText(join(SRC_DIR, "components", "card.css"));

  it("selected draws the 3px marigold ring", () => {
    render(<Card suit="hearts" rank="7" isRevealed selected />);
    expect(screen.getByRole("img").getAttribute("style")).toContain("0 0 0 3px var(--primary)");
  });

  it("exposes the selection / power ring as --card-ring-inline so the focus ring can wrap it", () => {
    const { unmount } = render(<Card suit="hearts" rank="7" isRevealed selected />);
    expect(screen.getByRole("img").getAttribute("style")).toContain("--card-ring-inline: 0 0 0 3px var(--primary)");
    unmount();
    render(<Card suit="hearts" rank="7" isRevealed powerTarget="spy" />);
    expect(screen.getByRole("img").getAttribute("style")).toContain("--card-ring-inline: 0 0 0 3px var(--power-spy)");
    // and the focus rule composes it rather than replacing it
    expect(cardCss).toMatch(/var\(--card-ring-inline/);
  });

  it("the older isSelected prop still selects", () => {
    render(<Card suit="hearts" rank="7" isRevealed isSelected onClick={() => {}} />);
    const card = screen.getByRole("button");
    expect(card).toHaveAttribute("data-selected", "true");
    expect(card).toHaveAttribute("aria-pressed", "true");
  });

  it("power target draws a 3px ring in that power's colour and describes the card with the label", () => {
    render(<Card suit="hearts" rank="7" isRevealed powerTarget="spy" />);
    const card = screen.getByRole("img");
    expect(card.getAttribute("style")).toContain("0 0 0 3px var(--power-spy)");
    expect(card).toHaveAccessibleName("7 of hearts");
    expect(card).toHaveAccessibleDescription("Spy");
  });

  it("power target works on a face-down card", () => {
    render(<Card powerTarget="blind" />);
    const card = screen.getByRole("img", { name: "Face-down card" });
    expect(card).toHaveAttribute("data-power-target", "blind");
    expect(card.getAttribute("style")).toContain("var(--power-blind)");
  });

  it("Classic skin keeps its own ring and draws no power-target ring", () => {
    render(
      <SkinProvider initialSkin="classic">
        <Card suit="hearts" rank="7" isRevealed powerTarget="peek" />
      </SkinProvider>
    );
    const card = screen.getByRole("img");
    expect(card.getAttribute("style") ?? "").not.toContain("--power-peek");
    expect(card).not.toHaveAttribute("aria-describedby");
  });

  it("compact cards (under 120px) visually hide the label but keep it in the accessibility tree", () => {
    const m = /@container\s*\(\s*max-width:\s*7\.5rem\s*\)\s*\{([\s\S]*?)\n\}/.exec(cardCss);
    expect(m).not.toBeNull();
    const block = m![1];
    expect(block).toMatch(/\.card-target__label\s*\{/);
    expect(block).toMatch(/clip-path\s*:\s*inset\(50%\)/);
    expect(block).not.toMatch(/display\s*:\s*none/);
    expect(block).not.toMatch(/visibility\s*:\s*hidden/);
  });

  it("marks a card being revealed so reduced motion can show a static cue", () => {
    const { unmount } = render(<Card suit="hearts" rank="7" isRevealed animate="reveal" />);
    expect(screen.getByRole("img")).toHaveAttribute("data-reveal", "true");
    unmount();
    render(<Card suit="hearts" rank="7" isRevealed />);
    expect(screen.getByRole("img")).not.toHaveAttribute("data-reveal");
  });
});
