import { render } from "@testing-library/react";
import "@testing-library/jest-dom";
import { describe, it, expect } from "vitest";
import CardFace, { powerKind, pointsFor, type PowerKind } from "../CardFace";
import type { CardRank, CardSuit } from "../Card";

const SUITS: CardSuit[] = ["hearts", "diamonds", "clubs", "spades"];
const RANKS: CardRank[] = [
  "A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K",
];

const EXPECTED_KIND = (rank: CardRank, suit: CardSuit): PowerKind => {
  if (["A", "2", "3", "4", "5", "6"].includes(rank)) return "plain";
  if (rank === "7" || rank === "8") return "peek";
  if (rank === "9" || rank === "10") return "spy";
  if (rank === "J") return "skip";
  if (rank === "Q") return "blind";
  return suit === "hearts" || suit === "diamonds" ? "zero" : "seen";
};

describe("CardFace", () => {
  it("maps all 52 cards to the right power, label and points", () => {
    const labels: Record<PowerKind, string> = {
      plain: "NO POWER",
      peek: "PEEK YOURS",
      spy: "SPY THEIRS",
      skip: "SKIP NEXT",
      blind: "BLIND SWAP",
      seen: "SEEN SWAP",
      zero: "RED KING",
    };

    let checked = 0;
    for (const suit of SUITS) {
      for (const rank of RANKS) {
        const kind = EXPECTED_KIND(rank, suit);
        expect(powerKind(rank, suit)).toBe(kind);

        const { container, unmount } = render(<CardFace suit={suit} rank={rank} />);
        const face = container.querySelector("[data-power]");
        expect(face).toHaveAttribute("data-power", kind);
        expect(face).toHaveTextContent(labels[kind]);
        expect(face).toHaveTextContent(`${pointsFor(rank, suit)} PTS`);
        unmount();
        checked++;
      }
    }
    expect(checked).toBe(52);
  });

  it("scores red kings 0, black kings 13, and face cards by value", () => {
    expect(pointsFor("K", "hearts")).toBe(0);
    expect(pointsFor("K", "diamonds")).toBe(0);
    expect(pointsFor("K", "spades")).toBe(13);
    expect(pointsFor("K", "clubs")).toBe(13);
    expect(pointsFor("A", "hearts")).toBe(1);
    expect(pointsFor("J", "clubs")).toBe(11);
    expect(pointsFor("Q", "clubs")).toBe(12);
    expect(pointsFor("10", "clubs")).toBe(10);
  });

  it("draws mascot art for powers and a big numeral for A-6", () => {
    const power = render(<CardFace suit="hearts" rank="9" />);
    expect(power.container.querySelector("img.card-face__art")).toBeInTheDocument();
    power.unmount();

    const plain = render(<CardFace suit="hearts" rank="4" />);
    expect(plain.container.querySelector("img.card-face__art")).toBeNull();
    expect(plain.container.querySelector(".card-face__numeral")).toHaveTextContent("4");
  });

  it("keeps the suit glyph as text, not emoji", () => {
    const { container } = render(<CardFace suit="hearts" rank="A" />);
    expect(container.querySelector(".card-face__suit")?.textContent).toBe("♥︎");
  });

  it("is hidden from assistive tech (the wrapper carries the name)", () => {
    const { container } = render(<CardFace suit="spades" rank="K" />);
    expect(container.querySelector("[data-power]")).toHaveAttribute("aria-hidden", "true");
  });
});
