import { render, screen, within } from "@testing-library/react";
import "@testing-library/jest-dom";
import { describe, it, expect, beforeEach } from "vitest";
import Card from "../../components/Card";
import { SkinProvider } from "../../skins/SkinContext";

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState({}, "", "/");
});

type Kind = "peek" | "spy" | "skip" | "blind" | "seen" | "zero";
const LABELS: Record<Kind, string> = {
  peek: "Peek",
  spy: "Spy",
  skip: "Skip",
  blind: "Blind swap",
  seen: "Seen swap",
  zero: "Zero",
};

describe("Card selected state (new)", () => {
  it("selected -> aria-pressed true and data-selected true", () => {
    render(<Card suit="hearts" rank="7" isRevealed selected onClick={() => {}} />);
    const card = screen.getByRole("button");
    expect(card).toHaveAttribute("aria-pressed", "true");
    expect(card).toHaveAttribute("data-selected", "true");
  });

  it("not selected -> no data-selected and aria-pressed is false/absent", () => {
    render(<Card suit="hearts" rank="7" isRevealed />);
    const card = screen.getByRole("img");
    expect(card).not.toHaveAttribute("data-selected", "true");
    expect(card.getAttribute("aria-pressed") ?? "false").toBe("false");
  });

  it("selected also applies to face-down cards", () => {
    render(<Card selected onClick={() => {}} />);
    const card = screen.getByRole("button");
    expect(card).toHaveAttribute("aria-pressed", "true");
    expect(card).toHaveAttribute("data-selected", "true");
  });
});

describe("Card powerTarget (new)", () => {
  for (const kind of Object.keys(LABELS) as Kind[]) {
    it(`powerTarget="${kind}" sets data-power-target and shows "${LABELS[kind]}"`, () => {
      render(<Card suit="hearts" rank="7" isRevealed powerTarget={kind} />);
      const card = screen.getByRole("img");
      expect(card).toHaveAttribute("data-power-target", kind);
      expect(within(card).getByText(LABELS[kind])).toBeVisible();
    });
  }

  it("without powerTarget there is no attribute and no label", () => {
    render(<Card suit="hearts" rank="7" isRevealed />);
    const card = screen.getByRole("img");
    expect(card).not.toHaveAttribute("data-power-target");
    for (const label of Object.values(LABELS)) {
      expect(within(card).queryByText(label)).toBeNull();
    }
  });

  it("Classic skin never shows the power-target label", () => {
    render(
      <SkinProvider initialSkin="classic">
        <Card suit="hearts" rank="7" isRevealed powerTarget="peek" />
      </SkinProvider>
    );
    const card = screen.getByRole("img");
    expect(within(card).queryByText("Peek")).toBeNull();
  });

  it("Declare skin (explicit) does show the label", () => {
    render(
      <SkinProvider initialSkin="declare">
        <Card suit="hearts" rank="7" isRevealed powerTarget="peek" />
      </SkinProvider>
    );
    expect(within(screen.getByRole("img")).getByText("Peek")).toBeVisible();
  });
});

describe("Card accessible names (contract)", () => {
  it("revealed card is named with rank and suit in words", () => {
    render(<Card suit="hearts" rank="K" isRevealed />);
    expect(screen.getByRole("img", { name: "King of hearts" })).toBeInTheDocument();
  });

  it("spells out other ranks (Ace, Queen, Jack, 10)", () => {
    const cases: Array<["A" | "Q" | "J" | "10", string]> = [
      ["A", "Ace of spades"],
      ["Q", "Queen of spades"],
      ["J", "Jack of spades"],
      ["10", "10 of spades"],
    ];
    for (const [rank, name] of cases) {
      const { unmount } = render(<Card suit="spades" rank={rank} isRevealed />);
      expect(screen.getByRole("img", { name })).toBeInTheDocument();
      unmount();
    }
  });

  it("face-down card is named exactly 'Face-down card'", () => {
    render(<Card isRevealed={false} />);
    expect(screen.getByRole("img", { name: "Face-down card" })).toBeInTheDocument();
  });
});
