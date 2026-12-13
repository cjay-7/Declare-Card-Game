import { render } from "@testing-library/react";
import "@testing-library/jest-dom";
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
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

  describe("v3 face", () => {
    const css = readFileSync(resolve(__dirname, "../../index.css"), "utf8");
    const compactBlock = (() => {
      const start = css.indexOf("@container (max-width: 7.5rem)");
      expect(start).toBeGreaterThan(-1);
      let depth = 0;
      for (let i = css.indexOf("{", start); i < css.length; i++) {
        if (css[i] === "{") depth++;
        if (css[i] === "}" && --depth === 0) return css.slice(start, i + 1);
      }
      return "";
    })();

    it("frames the card by suit: charcoal for clubs/spades, suit-red for hearts/diamonds", () => {
      const expected: Record<CardSuit, [string, string]> = {
        clubs: ["charcoal", "var(--card-charcoal)"],
        spades: ["charcoal", "var(--card-charcoal)"],
        hearts: ["red", "var(--suit-red)"],
        diamonds: ["red", "var(--suit-red)"],
      };
      for (const suit of SUITS) {
        const { container, unmount } = render(<CardFace suit={suit} rank="7" />);
        const face = container.querySelector<HTMLElement>("[data-power]")!;
        expect(face).toHaveAttribute("data-frame", expected[suit][0]);
        expect(face.style.getPropertyValue("--card-frame")).toBe(expected[suit][1]);
        unmount();
      }
      expect(css).toMatch(/\.card-face\s*\{[^}]*background:\s*var\(--card-frame[,)]/);
    });

    it("draws red suit symbols in the darker --suit-red-on-field while the frame stays bright red", () => {
      for (const suit of ["hearts", "diamonds"] as CardSuit[]) {
        const { container, unmount } = render(<CardFace suit={suit} rank="Q" />);
        const glyph = container.querySelector<HTMLElement>(".card-face__suit")!;
        expect(glyph.style.color).toBe("var(--suit-red-on-field)");
        const face = container.querySelector<HTMLElement>("[data-power]")!;
        expect(face.style.getPropertyValue("--card-frame")).toBe("var(--suit-red)");
        unmount();
      }
    });

    it("keeps the club and spade symbols ink (--suit-black), not the charcoal frame", () => {
      for (const suit of ["clubs", "spades"] as CardSuit[]) {
        const { container, unmount } = render(<CardFace suit={suit} rank="5" />);
        const glyph = container.querySelector<HTMLElement>(".card-face__suit")!;
        expect(glyph.style.color).toBe("var(--suit-black)");
        unmount();
      }
    });

    it("draws the suit as a bare glyph in the suit colour, sized exactly like the rank", () => {
      for (const suit of SUITS) {
        const { container, unmount } = render(<CardFace suit={suit} rank="Q" />);
        const glyph = container.querySelector<HTMLElement>(".card-face__suit")!;
        const red = suit === "hearts" || suit === "diamonds";
        expect(glyph.style.color).toBe(red ? "var(--suit-red-on-field)" : "var(--suit-black)");
        expect(glyph.className).not.toMatch(/circle|rounded|border|bg-/);
        unmount();
      }
      const own = css.match(/\.card-face__suit\s*\{([^}]*)\}/);
      if (own) expect(own[1]).not.toMatch(/border|background|(^|[\s;])(width|height)\s*:/);
      // one shared rule gives rank and suit the same font-size
      expect(css).toMatch(
        /\.card-face__rank,\s*\.card-face__suit\s*\{[^}]*font-size:\s*var\(--card-rank-size\)/,
      );
      // compact only changes the shared variable, never one of the two
      expect(compactBlock).not.toMatch(/\.card-face__suit\s*\{[^}]*font-size/);
      expect(compactBlock).not.toMatch(/\.card-face__rank\s*\{[^}]*font-size/);
      expect(compactBlock).toMatch(/--card-rank-size:\s*3\.6em/);
    });

    it("shows label and points on every card, and compact never hides them", () => {
      for (const suit of SUITS) {
        for (const rank of RANKS) {
          const { container, unmount } = render(<CardFace suit={suit} rank={rank} />);
          expect(container.querySelector(".card-face__label")).toHaveTextContent(/\S/);
          expect(container.querySelector(".card-face__pts")).toHaveTextContent(/PTS$/);
          unmount();
        }
      }
      expect(compactBlock).not.toMatch(/display:\s*none/);
      expect(compactBlock).not.toMatch(/visibility:\s*hidden|clip:|sr-only/);
      expect(compactBlock).toMatch(/\.card-face__label\s*\{[^}]*font-size:\s*1\.6em/);
      expect(compactBlock).toMatch(/\.card-face__pts\s*\{[^}]*font-size:\s*1\.5em/);
      expect(compactBlock).toMatch(/\.card-face__art\s*\{[^}]*9\.5em/);
      expect(compactBlock).toMatch(/\.card-face__numeral\s*\{[^}]*6em/);
    });

    it("keeps label on one line at 0.08em tracking", () => {
      expect(css).toMatch(/\.card-face__label\s*\{[^}]*letter-spacing:\s*0\.08em[^}]*white-space:\s*nowrap/);
    });
  });
});

describe("powerless (a card in a hand)", () => {
  it("crosses out an action power: label struck, art slashed", () => {
    const { container } = render(<CardFace suit="spades" rank="Q" powerless />);
    const face = container.querySelector(".card-face")!;
    expect(face).toHaveAttribute("data-powerless");
    expect(container.querySelector(".card-face__slash")).not.toBeNull();
  });
  it("leaves plain cards and the red king's zero alone", () => {
    for (const [suit, rank] of [["hearts", "5"], ["diamonds", "K"]] as const) {
      const { container, unmount } = render(<CardFace suit={suit} rank={rank} powerless />);
      expect(container.querySelector(".card-face")).not.toHaveAttribute("data-powerless");
      expect(container.querySelector(".card-face__slash")).toBeNull();
      unmount();
    }
  });
  it("a drawn or discarded card keeps its power", () => {
    const { container } = render(<CardFace suit="clubs" rank="J" />);
    expect(container.querySelector(".card-face")).not.toHaveAttribute("data-powerless");
    expect(container.querySelector(".card-face__slash")).toBeNull();
  });
});
