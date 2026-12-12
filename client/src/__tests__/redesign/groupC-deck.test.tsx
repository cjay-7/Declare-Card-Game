import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import "@testing-library/jest-dom";
import { describe, it, expect, vi } from "vitest";
import Deck from "../../components/Deck";

// Existing Deck props: cardsRemaining, onDeckClick (the draw callback), drawnCard,
// onDrawnCardSwipe, canDiscardDrawnCard, isPlayerTurn. New prop: canDraw.
const props = { cardsRemaining: 30 };

describe("Deck draw affordance (canDraw contract)", () => {
  it("canDraw: a single 'Draw a card' button, enabled, with TAP TO DRAW", () => {
    const { container } = render(
      <Deck {...props} isPlayerTurn onDeckClick={() => {}} canDraw />
    );
    const btn = screen.getByRole("button", { name: "Draw a card" });
    expect(btn).not.toHaveAttribute("aria-disabled", "true");
    expect(screen.getByText("TAP TO DRAW")).toBeInTheDocument();
    expect(container.querySelector('[data-can-draw="true"]')).not.toBeNull();
  });

  it("canDraw: clicking calls onDeckClick once", () => {
    const onDeckClick = vi.fn();
    render(<Deck {...props} isPlayerTurn onDeckClick={onDeckClick} canDraw />);
    fireEvent.click(screen.getByRole("button", { name: "Draw a card" }));
    expect(onDeckClick).toHaveBeenCalledTimes(1);
  });

  it("not canDraw: aria-disabled, no TAP TO DRAW, no data-can-draw, no click", () => {
    const onDeckClick = vi.fn();
    const { container } = render(
      <Deck {...props} isPlayerTurn onDeckClick={onDeckClick} canDraw={false} />
    );
    const btn = screen.getByRole("button", { name: "Draw a card" });
    expect(btn).toHaveAttribute("aria-disabled", "true");
    expect(screen.queryByText("TAP TO DRAW")).toBeNull();
    expect(container.querySelector('[data-can-draw="true"]')).toBeNull();
    fireEvent.click(btn);
    expect(onDeckClick).not.toHaveBeenCalled();
  });

  it("exactly one element is named like /draw/i", () => {
    render(<Deck {...props} isPlayerTurn onDeckClick={() => {}} canDraw />);
    expect(screen.getAllByRole("button", { name: /draw/i })).toHaveLength(1);
    // the inner face-down card must not also advertise a draw name
    expect(screen.queryAllByLabelText(/draw/i)).toHaveLength(1);
  });
});
