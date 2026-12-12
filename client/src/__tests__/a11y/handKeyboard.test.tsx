import { render, screen, fireEvent, within } from "@testing-library/react";
import "@testing-library/jest-dom";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { ctx, setScenario, socketMock, card } from "../table/harness";

vi.mock("../../contexts/GameContext", () => ({ useGameContext: () => ctx }));
vi.mock("../../socket", () => ({ default: socketMock }));

import HandGrid from "../../components/HandGrid";
import Card from "../../components/Card";
import DiscardPile from "../../components/DiscardPile";

const mine = () => ctx.gameState.players[0].hand;
const theirs = () => ctx.gameState.players[1].hand;

const renderMine = () =>
  render(<HandGrid cards={mine()} playerId="me" isCurrentPlayer={true} label="Your cards" />);
const renderTheirs = () =>
  render(<HandGrid cards={theirs()} playerId="op1" isCurrentPlayer={false} label="Opp1's cards" />);

const handCards = (container: HTMLElement) =>
  Array.from(container.querySelectorAll<HTMLElement>(".card-root"));

/** Every way a keyboard user activates a button. */
const activate = (el: HTMLElement) => {
  fireEvent.keyDown(el, { key: "Enter" });
  fireEvent.keyDown(el, { key: " " });
  fireEvent.click(el);
};

beforeEach(() => setScenario());

describe("hand cards you can act on are keyboard-operable", () => {
  it("swapping the drawn card into your hand: focusable, Enter/Space/click call the same handler", () => {
    setScenario({ drawnCard: card("dr", "6") });
    const { container } = renderMine();
    const cards = handCards(container);
    expect(cards).toHaveLength(4);
    for (const c of cards) {
      expect(c).toHaveAttribute("role", "button");
      expect(c).toHaveAttribute("tabindex", "0");
    }
    activate(cards[1]);
    expect(ctx.handleSelectCard).toHaveBeenCalledTimes(3);
    expect(ctx.handleSelectCard).toHaveBeenCalledWith(mine()[1]);
  });

  it("peeking at your own card (7/8): your cards are targets", () => {
    setScenario({ activePower: "7", usingPower: true });
    const { container } = renderMine();
    const cards = handCards(container);
    expect(cards.every((c) => c.getAttribute("tabindex") === "0")).toBe(true);
    activate(cards[2]);
    expect(ctx.handleCardClick).toHaveBeenCalledTimes(3);
    expect(ctx.handleCardClick).toHaveBeenCalledWith("me", 2);
  });

  it("peeking at an opponent's card (9/10): their cards are targets", () => {
    setScenario({ activePower: "10", usingPower: true });
    const { container } = renderTheirs();
    const cards = handCards(container);
    expect(cards.every((c) => c.getAttribute("tabindex") === "0")).toBe(true);
    activate(cards[0]);
    expect(ctx.handleCardClick).toHaveBeenCalledWith("op1", 0);
    expect(ctx.handleCardClick).toHaveBeenCalledTimes(3);
  });

  it.each(["Q", "K"])("%s swap: an opponent's card is selectable by keyboard", (power) => {
    setScenario({ activePower: power, usingPower: true });
    const { container } = renderTheirs();
    const cards = handCards(container);
    expect(cards[3]).toHaveAttribute("tabindex", "0");
    fireEvent.keyDown(cards[3], { key: "Enter" });
    expect(ctx.handleCardClick).toHaveBeenCalledWith("op1", 3);
  });

  it("choosing the card to give after an elimination", () => {
    setScenario();
    ctx.eliminationCardSelection = {
      isActive: true,
      eliminatedCardInfo: { eliminatingPlayerId: "me", cardOwnerName: "Opp1" },
    };
    const { container } = renderMine();
    const cards = handCards(container);
    expect(cards.every((c) => c.getAttribute("tabindex") === "0")).toBe(true);
    fireEvent.keyDown(cards[1], { key: " " });
    expect(ctx.handleEliminationCardSelected).toHaveBeenCalledWith(1);
  });

  it("Space is prevented from scrolling the page", () => {
    setScenario({ drawnCard: card("dr", "6") });
    const { container } = renderMine();
    const notPrevented = fireEvent.keyDown(handCards(container)[0], { key: " " });
    expect(notPrevented).toBe(false);
  });
});

describe("hand cards you cannot act on are out of the tab order", () => {
  it("an opponent's cards with no power active", () => {
    const { container } = renderTheirs();
    for (const c of handCards(container)) {
      expect(c).toHaveAttribute("role", "img");
      expect(c).not.toHaveAttribute("tabindex", "0");
    }
    expect(within(container).queryAllByRole("button").filter((b) => b.classList.contains("card-root"))).toHaveLength(0);
  });

  it("your own cards when nothing is drawn and no power is active", () => {
    const { container } = renderMine();
    for (const c of handCards(container)) {
      expect(c).not.toHaveAttribute("tabindex", "0");
    }
  });

  it("your own cards are not targets of a 9/10 power", () => {
    setScenario({ activePower: "9", usingPower: true });
    const { container } = renderMine();
    for (const c of handCards(container)) expect(c).not.toHaveAttribute("tabindex", "0");
  });

  it("revealAll (game over) disables every card", () => {
    setScenario({ drawnCard: card("dr", "6") });
    const { container } = render(
      <HandGrid cards={mine()} playerId="me" isCurrentPlayer={true} revealAll />
    );
    for (const c of handCards(container)) expect(c).not.toHaveAttribute("tabindex", "0");
  });
});

describe("Card semantics", () => {
  it("a card with no onClick is an image with its name, not a button", () => {
    render(<Card suit="hearts" rank="K" isRevealed />);
    const img = screen.getByRole("img", { name: "King of hearts" });
    expect(img).not.toHaveAttribute("tabindex", "0");
    expect(img).not.toHaveAttribute("aria-pressed");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("a face-down card with no onClick keeps the Face-down name", () => {
    render(<Card />);
    expect(screen.getAllByRole("img", { name: "Face-down card" }).length).toBeGreaterThan(0);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("a card with onClick is a tabbable button that Enter and Space activate", () => {
    const onClick = vi.fn();
    render(<Card suit="hearts" rank="7" isRevealed onClick={onClick} />);
    const btn = screen.getByRole("button", { name: "7 of hearts" });
    expect(btn).toHaveAttribute("tabindex", "0");
    fireEvent.keyDown(btn, { key: "Enter" });
    fireEvent.keyDown(btn, { key: " " });
    expect(onClick).toHaveBeenCalledTimes(2);
  });
});

describe("eliminate buttons are named per card", () => {
  it("your four buttons are numbered in reading order", () => {
    const { container } = renderMine();
    for (let i = 1; i <= 4; i++) {
      expect(
        within(container).getByRole("button", { name: `Eliminate your card ${i}` })
      ).toBeInTheDocument();
    }
  });

  it("an opponent's buttons carry the opponent's name", () => {
    const { container } = renderTheirs();
    const names = within(container)
      .getAllByRole("button", { name: /^Eliminate/ })
      .map((b) => b.getAttribute("aria-label"));
    expect(names).toEqual([
      "Eliminate Opp1's card 1",
      "Eliminate Opp1's card 2",
      "Eliminate Opp1's card 3",
      "Eliminate Opp1's card 4",
    ]);
    expect(new Set(names).size).toBe(4);
  });

  it("clicking one eliminates that card", () => {
    const { container } = renderMine();
    fireEvent.click(within(container).getByRole("button", { name: "Eliminate your card 3" }));
    expect(ctx.handleEliminateCard).toHaveBeenCalledWith("me-3");
  });
});

describe("discard pile name", () => {
  const top = { id: "t", rank: "7", suit: "hearts" } as const;

  it("names the action when clicking it discards the drawn card", () => {
    render(<DiscardPile topCard={top} count={3} onDiscardClick={() => {}} />);
    expect(
      screen.getByRole("button", { name: "Discard drawn card (top: 7 of hearts)" })
    ).toBeInTheDocument();
  });

  it("keeps the plain card name when it is not clickable", () => {
    render(<DiscardPile topCard={top} count={3} />);
    expect(screen.getByRole("img", { name: "7 of hearts" })).toBeInTheDocument();
  });
});
