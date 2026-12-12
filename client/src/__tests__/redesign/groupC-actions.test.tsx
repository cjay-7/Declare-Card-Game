import React from "react";
import { render, screen, fireEvent, within } from "@testing-library/react";
import "@testing-library/jest-dom";
import { describe, it, expect, vi } from "vitest";
import DeclareButtonDefault, { DeclareButton } from "../../components/DeclareButton";
import PowerPanelDefault, { PowerPanel } from "../../components/PowerPanel";
import TurnBannerDefault, { TurnBanner } from "../../components/TurnBanner";
import YouLabelDefault, { YouLabel } from "../../components/YouLabel";
import NamePlateDefault, { NamePlate } from "../../components/NamePlate";

describe("DeclareButton", () => {
  it("default and named exports are the same component", () => {
    expect(DeclareButtonDefault).toBe(DeclareButton);
  });

  it.each(["lg", "md", "sm"] as const)("size %s sets data-size", (size) => {
    render(<DeclareButton onDeclare={() => {}} size={size} />);
    expect(screen.getByRole("button", { name: "Declare" })).toHaveAttribute("data-size", size);
  });

  it("enabled click calls onDeclare once", () => {
    const onDeclare = vi.fn();
    render(<DeclareButton onDeclare={onDeclare} size="md" />);
    fireEvent.click(screen.getByRole("button", { name: "Declare" }));
    expect(onDeclare).toHaveBeenCalledTimes(1);
  });

  it("disabled is exposed and does not call onDeclare", () => {
    const onDeclare = vi.fn();
    render(<DeclareButton onDeclare={onDeclare} disabled size="md" />);
    const btn = screen.getByRole("button", { name: "Declare" });
    expect(btn.hasAttribute("disabled") || btn.getAttribute("aria-disabled") === "true").toBe(true);
    fireEvent.click(btn);
    expect(onDeclare).not.toHaveBeenCalled();
  });

  it("no other element is named Declare", () => {
    const { container } = render(<DeclareButton onDeclare={() => {}} size="lg" />);
    expect(screen.getAllByRole("button", { name: /declare/i })).toHaveLength(1);
    expect(within(container).queryAllByLabelText(/declare/i).length).toBeLessThanOrEqual(1);
  });
});

describe("PowerPanel", () => {
  const LABELS = {
    peek: "Peek",
    spy: "Spy",
    skip: "Skip",
    blind: "Blind swap",
    seen: "Seen swap",
    zero: "Zero",
  } as const;

  it("default and named exports are the same component", () => {
    expect(PowerPanelDefault).toBe(PowerPanel);
  });

  for (const power of Object.keys(LABELS) as Array<keyof typeof LABELS>) {
    it(`power=${power}: data-power and visible label`, () => {
      const { container } = render(
        <PowerPanel power={power} rank="7" onUse={() => {}} onSkip={() => {}} />
      );
      expect(container.querySelector(`[data-power="${power}"]`)).not.toBeNull();
      // The label text lives outside the "Skip" button; for power=skip it appears twice.
      expect(screen.getAllByText(LABELS[power]).length).toBeGreaterThanOrEqual(1);
    });
  }

  it("has Use power and Skip buttons wired to callbacks", () => {
    const onUse = vi.fn();
    const onSkip = vi.fn();
    render(<PowerPanel power="peek" rank="7" onUse={onUse} onSkip={onSkip} />);
    fireEvent.click(screen.getByRole("button", { name: "Use power" }));
    expect(onUse).toHaveBeenCalledTimes(1);
    expect(onSkip).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Skip" }));
    expect(onSkip).toHaveBeenCalledTimes(1);
    expect(onUse).toHaveBeenCalledTimes(1);
  });

  it("seen swap and peek use different icons; the button name stays Use power", () => {
    const icon = (power: "peek" | "seen") => {
      const { container, unmount } = render(
        <PowerPanel power={power} rank={power === "peek" ? "7" : "K"} onUse={() => {}} onSkip={() => {}} />
      );
      const svg = container.querySelector(".power-panel__head svg")!.innerHTML;
      expect(screen.getByRole("button", { name: "Use power" })).toBeInTheDocument();
      unmount();
      return svg;
    };
    expect(icon("seen")).not.toBe(icon("peek"));
  });

  it("the skip-power panel still has exactly one Skip button", () => {
    render(<PowerPanel power="skip" rank="J" onUse={() => {}} onSkip={() => {}} />);
    expect(screen.getAllByRole("button", { name: "Skip" })).toHaveLength(1);
  });
});

describe("TurnBanner", () => {
  it("default and named exports are the same component", () => {
    expect(TurnBannerDefault).toBe(TurnBanner);
  });

  it("shows YOUR TURN as a status when it is my turn", () => {
    render(<TurnBanner isMyTurn />);
    expect(screen.getByRole("status")).toHaveTextContent("YOUR TURN");
  });

  it("keeps the status element mounted and empty otherwise", () => {
    render(<TurnBanner isMyTurn={false} />);
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it("only the text changes when the turn arrives (same live-region node)", () => {
    const { rerender } = render(<TurnBanner isMyTurn={false} />);
    const before = screen.getByRole("status");
    rerender(<TurnBanner isMyTurn />);
    const after = screen.getByRole("status");
    expect(after).toBe(before);
    expect(after).toHaveTextContent("YOUR TURN");
    rerender(<TurnBanner isMyTurn={false} />);
    expect(screen.getByRole("status")).toBe(before);
    expect(before).toBeEmptyDOMElement();
  });
});

describe("YouLabel", () => {
  it("default and named exports are the same component", () => {
    expect(YouLabelDefault).toBe(YouLabel);
  });

  it("shows YOU and the plural card count", () => {
    render(<YouLabel cardCount={4} />);
    expect(screen.getByText("YOU")).toBeInTheDocument();
    expect(screen.getByText("4 cards")).toBeInTheDocument();
  });

  it("uses the singular for one card", () => {
    render(<YouLabel cardCount={1} />);
    expect(screen.getByText("1 card")).toBeInTheDocument();
  });

  it("showYou=false keeps only the count (the board shows YOUR TURN instead)", () => {
    render(<YouLabel cardCount={3} showYou={false} />);
    expect(screen.queryByText("YOU")).toBeNull();
    expect(screen.getByText("3 cards")).toBeInTheDocument();
  });

  it("compact hides the count", () => {
    render(<YouLabel cardCount={4} compact />);
    expect(screen.getByText("YOU")).toBeInTheDocument();
    expect(screen.queryByText(/card/i)).toBeNull();
  });

  it("renders a single element", () => {
    const { container } = render(<YouLabel cardCount={4} />);
    expect(container.children).toHaveLength(1);
  });

  it("placed before a hand keeps source order (YOU first)", () => {
    render(
      <div>
        <YouLabel cardCount={4} />
        <div data-testid="hand" />
      </div>
    );
    const you = screen.getByText("YOU");
    const hand = screen.getByTestId("hand");
    expect(you.compareDocumentPosition(hand) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe("NamePlate", () => {
  const accentOf = (el: HTMLElement) => Number(el.getAttribute("data-accent"));
  const expected = (id: string) =>
    [...id].reduce((s, c) => s + c.charCodeAt(0), 0) % 7;

  it("default and named exports are the same component", () => {
    expect(NamePlateDefault).toBe(NamePlate);
  });

  it("renders the name and an uppercase first-letter avatar", () => {
    render(<NamePlate name="alice" playerId="p1" isActive={false} />);
    expect(screen.getByText("alice")).toBeInTheDocument();
    expect(screen.getByTestId("name-plate-avatar")).toHaveTextContent("A");
  });

  it("accent index is (sum of char codes) % 7 and is deterministic", () => {
    for (const id of ["p1", "socket-abc-123"]) {
      const { unmount } = render(<NamePlate name="x" playerId={id} isActive={false} />);
      const first = accentOf(screen.getByTestId("name-plate-avatar"));
      expect(first).toBe(expected(id));
      expect(first).toBeGreaterThanOrEqual(0);
      expect(first).toBeLessThanOrEqual(6);
      unmount();
      const second = render(<NamePlate name="y" playerId={id} isActive />);
      expect(accentOf(screen.getByTestId("name-plate-avatar"))).toBe(first);
      second.unmount();
    }
  });

  it("different ids with different sums get different accents", () => {
    // "a" = 97 % 7 = 6, "b" = 98 % 7 = 0
    const { unmount } = render(<NamePlate name="x" playerId="a" isActive={false} />);
    expect(accentOf(screen.getByTestId("name-plate-avatar"))).toBe(6);
    unmount();
    render(<NamePlate name="x" playerId="b" isActive={false} />);
    expect(accentOf(screen.getByTestId("name-plate-avatar"))).toBe(0);
  });

  it("isActive sets aria-current=true; inactive does not", () => {
    const { container, rerender } = render(
      <NamePlate name="alice" playerId="p1" isActive />
    );
    expect(container.querySelector('[aria-current="true"]')).not.toBeNull();
    rerender(<NamePlate name="alice" playerId="p1" isActive={false} />);
    expect(container.querySelector('[aria-current="true"]')).toBeNull();
  });
});
