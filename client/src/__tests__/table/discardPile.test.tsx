import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import DiscardPile from "../../components/DiscardPile";

describe("DiscardPile (empty)", () => {
  it("is a keyboard-reachable button when a discard is possible", () => {
    const onDiscard = vi.fn();
    render(<DiscardPile topCard={null} count={0} onDiscardClick={onDiscard} />);
    const pile = screen.getByRole("button", { name: "Discard pile, empty" });
    expect(pile).toHaveAttribute("tabindex", "0");
    fireEvent.keyDown(pile, { key: "Enter" });
    fireEvent.click(pile);
    expect(onDiscard).toHaveBeenCalledTimes(2);
  });

  it("is not a button when nothing can be discarded", () => {
    render(<DiscardPile topCard={null} count={0} />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText("DISCARD")).toBeInTheDocument();
  });
});
