import { render, screen, fireEvent, within } from "@testing-library/react";
import "@testing-library/jest-dom";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { ctx, setScenario, socketMock, card } from "./harness";

vi.mock("../../contexts/GameContext", () => ({ useGameContext: () => ctx }));
vi.mock("../../socket", () => ({ default: socketMock }));
vi.mock("../../components/GameEndScreen", () => ({
  default: () => <div>GAME OVER PANEL</div>,
}));

import { GameBoard } from "../../components/GameBoard";

const mount = (onLeave?: () => void) =>
  render(<GameBoard initialRoomId="ROOM42" initialPlayerName="Me" onLeave={onLeave} />);

const before = (a: Element, b: Element) =>
  (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

// A tall phone (390x844): every ladder rung is on, so the chrome under test renders.
beforeEach(() => {
  setScenario();
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 });
  Object.defineProperty(window, "innerHeight", { configurable: true, value: 844 });
  window.confirm = vi.fn(() => true);
});
afterEach(() => vi.restoreAllMocks());

describe("(a) the deck is the only draw control; GameBoard owns the gate", () => {
  const rows: Array<[string, Parameters<typeof setScenario>[0], boolean]> = [
    ["my turn, nothing drawn, no power", {}, true],
    ["not my turn", { isPlayerTurn: false }, false],
    ["my turn, card already drawn", { drawnCard: card("dr", "6") }, false],
    ["my turn, a power is pending", { activePower: "9" }, false],
  ];
  for (const [label, scenario, canDraw] of rows) {
    it(`${label} -> canDraw ${canDraw}`, () => {
      setScenario(scenario);
      mount();
      const deck = screen.getByRole("button", { name: "Draw a card" });
      if (canDraw) {
        expect(screen.getByText("TAP TO DRAW")).toBeInTheDocument();
        expect(deck).not.toHaveAttribute("aria-disabled", "true");
        fireEvent.click(deck);
        expect(ctx.handleDrawCard).toHaveBeenCalledTimes(1);
      } else {
        expect(screen.queryByText("TAP TO DRAW")).toBeNull();
        expect(deck).toHaveAttribute("aria-disabled", "true");
        fireEvent.click(deck);
        expect(ctx.handleDrawCard).not.toHaveBeenCalled();
      }
      expect(screen.getAllByRole("button", { name: /^draw/i })).toHaveLength(1);
    });
  }
});

describe("(b) own row: YOU label, hand, Declare in DOM order", () => {
  it("YOU comes before my hand and Declare after it", () => {
    setScenario({ isPlayerTurn: false });
    mount();
    const you = screen.getByText("YOU");
    const myHand = screen.getByRole("group", { name: "Your cards" });
    const declare = screen.getByRole("button", { name: "Declare" });
    expect(before(you, myHand)).toBe(true);
    expect(before(myHand, declare)).toBe(true);
    expect(screen.getByText("4 cards")).toBeInTheDocument();
  });

  it("on my turn the label reads YOUR TURN (not YOU) and keeps the card count", () => {
    mount();
    const banner = screen.getByText("YOUR TURN");
    expect(before(banner, screen.getByRole("group", { name: "Your cards" }))).toBe(true);
    expect(screen.queryByText("YOU")).toBeNull();
    expect(screen.getByText("4 cards")).toBeInTheDocument();
    expect(screen.queryByText(/of 4 known/)).toBeNull();
  });

  it("Declare runs the existing declare flow", () => {
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Declare" }));
    expect(ctx.handleDeclare).toHaveBeenCalledTimes(1);
  });

  it("Declare is disabled when it is not my turn or a card is drawn", () => {
    setScenario({ isPlayerTurn: false });
    const { unmount } = mount();
    expect(screen.getByRole("button", { name: "Declare" })).toBeDisabled();
    unmount();
    setScenario({ drawnCard: card("dr", "6") });
    mount();
    expect(screen.getByRole("button", { name: "Declare" })).toBeDisabled();
  });

  it("only one element on the board is named Declare", () => {
    mount();
    expect(screen.getAllByRole("button", { name: /declare/i })).toHaveLength(1);
  });
});

describe("(c) YOUR TURN banner", () => {
  it("shows on my turn", () => {
    mount();
    expect(screen.getByText("YOUR TURN")).toHaveAttribute("role", "status");
  });
  it("is empty on someone else's turn, but the status element stays mounted", () => {
    setScenario({ isPlayerTurn: false });
    mount();
    expect(screen.queryByText("YOUR TURN")).toBeNull();
    expect(screen.getAllByRole("status").find((el) => el.classList.contains("turn-banner"))).toBeEmptyDOMElement();
  });
});

describe("(d) opponents get a NamePlate", () => {
  for (const n of [2, 4, 6]) {
    it(`${n} players -> ${n - 1} name plates with names`, () => {
      setScenario({ players: n });
      mount();
      for (let i = 1; i < n; i++) expect(screen.getByText(`Opp${i}`)).toBeInTheDocument();
      expect(screen.getAllByTestId("name-plate-avatar")).toHaveLength(n - 1);
      expect(screen.getAllByRole("group", { name: /cards$/ })).toHaveLength(n);
    });
  }
  it("the player whose turn it is gets aria-current", () => {
    setScenario({ players: 3, isPlayerTurn: false });
    mount();
    const plate = screen.getByText("Opp1").closest(".name-plate");
    expect(plate).toHaveAttribute("aria-current", "true");
  });
});

describe("(e) top bar: wordmark, room code, Menu with Leave room", () => {
  it("shows the wordmark and room code, and no floating Leave room button", () => {
    mount(() => {});
    expect(screen.getByText("DECLARE")).toBeInTheDocument();
    expect(screen.getByText(/ROOM42/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Leave room" })).toBeNull();
    expect(screen.queryByRole("menuitem", { name: "Leave room" })).toBeNull();
  });

  it("Menu opens a menu with Leave room; confirm leaves", () => {
    const onLeave = vi.fn();
    const confirm = vi.fn(() => true);
    window.confirm = confirm;
    mount(onLeave);
    const menuBtn = screen.getByRole("button", { name: "Menu" });
    expect(menuBtn).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(menuBtn);
    expect(menuBtn).toHaveAttribute("aria-expanded", "true");
    const menu = screen.getByRole("menu");
    fireEvent.click(within(menu).getByRole("menuitem", { name: "Leave room" }));
    expect(confirm).toHaveBeenCalledWith("Leave this room? You can rejoin with the same room ID.");
    expect(onLeave).toHaveBeenCalledTimes(1);
  });

  it("cancelling the confirm stays in the room", () => {
    const onLeave = vi.fn();
    window.confirm = vi.fn(() => false);
    mount(onLeave);
    fireEvent.click(screen.getByRole("button", { name: "Menu" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Leave room" }));
    expect(onLeave).not.toHaveBeenCalled();
  });

  it("Menu has How to play when onHelp is given, and it opens the help", () => {
    const onHelp = vi.fn();
    render(<GameBoard initialRoomId="ROOM42" initialPlayerName="Me" onLeave={() => {}} onHelp={onHelp} />);
    fireEvent.click(screen.getByRole("button", { name: "Menu" }));
    const menu = screen.getByRole("menu");
    expect(within(menu).getAllByRole("menuitem").map((i) => i.textContent)).toEqual(["How to play", "Card motion: Quick", "Leave room"]);
    fireEvent.click(within(menu).getByRole("menuitem", { name: "How to play" }));
    expect(onHelp).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("without onHelp the menu holds Card motion and Leave room", () => {
    mount(() => {});
    fireEvent.click(screen.getByRole("button", { name: "Menu" }));
    expect(within(screen.getByRole("menu")).getAllByRole("menuitem").map((i) => i.textContent)).toEqual([
      "Card motion: Quick",
      "Leave room",
    ]);
  });

  it("Escape closes the menu", () => {
    mount(() => {});
    fireEvent.click(screen.getByRole("button", { name: "Menu" }));
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
  });
});

describe("(f) power available uses PowerPanel and the existing handlers", () => {
  it("9 -> data-power=spy; Use power / Skip call the context handlers", () => {
    setScenario({ activePower: "9" });
    const { container } = mount();
    expect(container.querySelector('[data-power="spy"]')).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Use power" }));
    expect(ctx.handleActivatePower).toHaveBeenCalledWith("9");
    fireEvent.click(screen.getByRole("button", { name: "Skip" }));
    expect(ctx.handleSkipPower).toHaveBeenCalledWith("9");
  });
  it("no panel while the power is being used or on someone else's turn", () => {
    setScenario({ activePower: "Q", usingPower: true });
    const { container, unmount } = mount();
    expect(container.querySelector(".power-panel")).toBeNull();
    unmount();
    setScenario({ activePower: "Q", isPlayerTurn: false });
    const second = mount();
    expect(second.container.querySelector(".power-panel")).toBeNull();
  });
});

describe("(g) discard pile label", () => {
  it("shows DISCARD", () => {
    mount();
    expect(screen.getByText("DISCARD")).toBeInTheDocument();
  });
});

describe("event chip from the existing lastAction state", () => {
  it("names who acted and carries an icon", () => {
    setScenario({ players: 3, isPlayerTurn: true, lastAction: { type: "draw", playerId: "op2", timestamp: 1 } });
    mount();
    const chip = screen.getByText("Opp2 drew a card").closest("[data-event-chip]");
    expect(chip).not.toBeNull();
    expect(chip!.querySelector("svg")).not.toBeNull();
  });
  it("a discard is tinted by the discarded card's power", () => {
    setScenario({
      players: 3,
      isPlayerTurn: false,
      topDiscard: card("t", "Q", "clubs"),
      lastAction: { type: "discard-drawn", playerId: "op2", timestamp: 1 },
    });
    mount();
    const chip = screen.getByText(/Opp2 discarded a Queen/).closest("[data-event-chip]");
    expect(chip).toHaveAttribute("data-power", "blind");
  });
});

describe("game over keeps the end panel in the board centre", () => {
  it("renders GameEndScreen, every hand, and no deck", () => {
    setScenario({ players: 4, gameStatus: "ended" });
    mount();
    expect(screen.getByText("GAME OVER PANEL")).toBeInTheDocument();
    expect(screen.getAllByRole("group", { name: /cards$/ })).toHaveLength(4);
    expect(screen.queryByRole("button", { name: "Draw a card" })).toBeNull();
  });
});

describe("hands stay 2x2", () => {
  it("every hand grid is two columns with four slots", () => {
    setScenario({ players: 6 });
    mount();
    for (const g of screen.getAllByRole("group", { name: /cards$/ })) {
      expect(g.className).toContain("grid-cols-2");
      expect(g.children.length).toBe(4);
    }
  });
});
