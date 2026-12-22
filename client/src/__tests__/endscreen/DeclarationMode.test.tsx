/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { DeclarationMode } from "../../components/HandGrid/DeclarationMode";

const card = (rank: string, suit: string) => ({ id: rank + suit, rank, suit, value: 1, isRevealed: false }) as any;
const hand4 = [card("A", "hearts"), card("2", "clubs"), card("3", "spades"), card("4", "hearts")];

const pick = (label: string) => {
  const btn = [...screen.getByRole("group", { name: "Rank" }).querySelectorAll("button")].find(
    (b) => b.firstElementChild?.textContent === label
  )!;
  fireEvent.click(btn);
};

describe("DeclarationMode dialog", () => {
  it("is a modal dialog with the confirm disabled until every card has a rank", () => {
    render(<DeclarationMode cards={hand4} onConfirm={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.getByRole("dialog")).toHaveAttribute("aria-modal", "true");
    expect(screen.getByRole("button", { name: /Declare \(4 cards\)/ })).toBeDisabled();
    pick("A");
    pick("2");
    pick("3");
    expect(screen.getByRole("button", { name: /Declare \(4 cards\)/ })).toBeDisabled();
    pick("4");
    expect(screen.getByRole("button", { name: /Declare \(4 cards\)/ })).toBeEnabled();
    expect(screen.getByText("Total: 10 points")).toBeInTheDocument();
  });

  it("advances to the next card after each pick and submits ranks in order", () => {
    const onConfirm = vi.fn();
    render(<DeclarationMode cards={hand4} onConfirm={onConfirm} onCancel={vi.fn()} />);
    pick("A");
    pick("2");
    pick("K black");
    pick("K red");
    expect(screen.getByText("Total: 16 points")).toBeInTheDocument(); // 1 + 2 + 13 + 0
    fireEvent.click(screen.getByRole("button", { name: /Declare \(4 cards\)/ }));
    expect(onConfirm).toHaveBeenCalledWith(["A", "2", "K", "K"]);
  });

  it("a hand with a penalty card needs all 5 ranks before Declare works", () => {
    const onConfirm = vi.fn();
    const hand5 = [...hand4, card("9", "clubs")];
    render(<DeclarationMode cards={hand5} onConfirm={onConfirm} onCancel={vi.fn()} />);
    const declare = () => screen.getByRole("button", { name: /Declare \(5 cards\)/ });
    pick("A");
    pick("2");
    pick("3");
    pick("4");
    expect(declare()).toBeDisabled();
    fireEvent.click(declare());
    expect(onConfirm).not.toHaveBeenCalled();
    pick("9");
    expect(declare()).toBeEnabled();
    fireEvent.click(declare());
    expect(onConfirm).toHaveBeenCalledWith(["A", "2", "3", "4", "9"]);
  });

  it("skips eliminated cards", () => {
    const onConfirm = vi.fn();
    render(<DeclarationMode cards={[card("5", "clubs"), null, card("6", "hearts"), null]} onConfirm={onConfirm} onCancel={vi.fn()} />);
    expect(screen.getAllByText("Eliminated")).toHaveLength(2);
    pick("5");
    pick("6");
    fireEvent.click(screen.getByRole("button", { name: /Declare \(2 cards\)/ }));
    expect(onConfirm).toHaveBeenCalledWith(["5", "6"]);
  });

  it("Cancel and Escape both cancel", () => {
    const onCancel = vi.fn();
    render(<DeclarationMode cards={hand4} onConfirm={vi.fn()} onCancel={onCancel} />);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onCancel).toHaveBeenCalledTimes(2);
  });
});
