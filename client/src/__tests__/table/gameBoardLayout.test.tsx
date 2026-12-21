import { render, screen, act } from "@testing-library/react";
import "@testing-library/jest-dom";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from "vitest";
import { ctx, setScenario, socketMock, card } from "./harness";
import { SRC_DIR } from "../design/scan";
import { peekBoxSize } from "../../utils/closeUpSize";
import { blockSize, cardH, deckBlockSize, layoutTable, layoutTableAnyCount } from "../../utils/tableLayout";

vi.mock("../../contexts/GameContext", () => ({ useGameContext: () => ctx }));
vi.mock("../../socket", () => ({ default: socketMock }));
vi.mock("../../components/GameEndScreen", () => ({
  default: () => <div>GAME OVER PANEL</div>,
}));

import { GameBoard } from "../../components/GameBoard";

const mount = () => render(<GameBoard initialRoomId="ROOM42" initialPlayerName="Me" onLeave={() => {}} />);

function setViewport(w: number, h: number) {
  Object.defineProperty(window, "innerWidth", { configurable: true, value: w });
  Object.defineProperty(window, "innerHeight", { configurable: true, value: h });
}
const num = (v: string) => Number.parseFloat(v);
const seatBlocks = (c: HTMLElement) => [...c.querySelectorAll<HTMLElement>("[data-seat-block]")];

beforeEach(() => {
  setScenario();
  setViewport(390, 844);
});
afterEach(() => vi.restoreAllMocks());

describe("seats come from layoutTable (no zone grid, no ladder)", () => {
  for (const [W, H] of [[390, 844], [1440, 900], [1024, 600], [360, 640]] as const) {
    for (const n of [2, 3, 4, 5, 6]) {
      it(`${W}x${H} n=${n}: every opponent block sits at its seat with the formula's card width`, () => {
        setViewport(W, H);
        setScenario({ players: n });
        const { container } = mount();
        const r = layoutTable(W, H, n);
        const b = blockSize(r.cardW);
        const blocks = seatBlocks(container);
        expect(blocks).toHaveLength(n - 1);
        blocks.forEach((el, i) => {
          expect(num(el.style.left)).toBeCloseTo(r.seats[i].cx - b.w / 2, 1);
          expect(num(el.style.top)).toBeCloseTo(r.seats[i].cy - b.h / 2, 1);
          expect(num(el.style.getPropertyValue("--card-w"))).toBeCloseTo(r.cardW, 1);
        });
        const own = container.querySelector<HTMLElement>("[data-own-panel]")!;
        expect(num(own.style.left)).toBeCloseTo(r.zone.x, 1);
        expect(num(own.style.top)).toBeCloseTo(r.zone.y, 1);
        expect(num(own.style.width)).toBeCloseTo(r.zone.w, 1);
        expect(num(own.style.getPropertyValue("--card-w"))).toBeCloseTo(r.youCardW, 1);
        const deck = container.querySelector<HTMLElement>("[data-deck-block]")!;
        const d = deckBlockSize(r.deck.cardW);
        expect(num(deck.style.left)).toBeCloseTo(r.deck.cx - d.w / 2, 1);
        expect(num(deck.style.top)).toBeCloseTo(r.deck.cy - d.h / 2, 1);
      });
    }
  }

  it("seats are in turn order after me: seats[0] (my left) is the next player", () => {
    setViewport(1440, 900);
    setScenario({ players: 5 });
    const { container } = mount();
    const blocks = seatBlocks(container);
    expect(blocks[0]).toHaveTextContent("Opp1");
    expect(blocks[3]).toHaveTextContent("Opp4");
    expect(num(blocks[0].style.left)).toBeLessThan(720);
    expect(num(blocks[3].style.left)).toBeGreaterThan(720);
  });

  it("re-lays out on resize", () => {
    setScenario({ players: 4 });
    const { container } = mount();
    const before = seatBlocks(container)[0].style.getPropertyValue("--card-w");
    act(() => {
      setViewport(1440, 900);
      window.dispatchEvent(new Event("resize"));
    });
    const after = seatBlocks(container)[0].style.getPropertyValue("--card-w");
    expect(num(before)).toBe(layoutTable(390, 844, 4).cardW);
    expect(num(after)).toBe(layoutTable(1440, 900, 4).cardW);
  });

  it("7 and 8 players do not break the board (best effort, no fit promised)", () => {
    for (const n of [7, 8]) {
      setScenario({ players: n });
      const { container, unmount } = mount();
      expect(seatBlocks(container)).toHaveLength(n - 1);
      expect(screen.getAllByRole("group", { name: /cards$/ })).toHaveLength(n);
      expect(num(seatBlocks(container)[0].style.getPropertyValue("--card-w"))).toBe(
        layoutTableAnyCount(390, 844, n).cardW
      );
      unmount();
    }
  });
});

describe("turn indicators", () => {
  it("the active opponent's block is marked and their plate is current; chip says they are choosing", () => {
    setScenario({ players: 4, isPlayerTurn: false });
    const { container } = mount();
    const blocks = seatBlocks(container);
    expect(blocks[0]).toHaveAttribute("data-active", "true");
    expect(blocks[1]).not.toHaveAttribute("data-active");
    expect(screen.getByText("Opp1 is choosing…").closest("[data-chip]")).toHaveAttribute("data-chip", "turn");
    expect(container.querySelector("[data-own-panel]")).not.toHaveAttribute("data-active");
  });

  it("their own last action yields to the choosing chip; someone else's event is shown", () => {
    setScenario({ players: 3, isPlayerTurn: false, lastAction: { type: "draw", playerId: "op1", timestamp: 1 } });
    const { unmount } = mount();
    expect(screen.getByText("Opp1 is choosing…")).toBeInTheDocument();
    unmount();
    setScenario({
      players: 3,
      isPlayerTurn: false,
      lastAction: { type: "elimination", playerId: "op2", timestamp: 2, message: "ok" },
    });
    mount();
    expect(screen.getByText("Opp2 eliminated a card")).toBeInTheDocument();
    expect(screen.queryByText(/is choosing/)).toBeNull();
  });

  it("a failed elimination reads 'elimination failed'", () => {
    setScenario({
      players: 3,
      isPlayerTurn: false,
      lastAction: { type: "elimination", playerId: "op2", timestamp: 3, message: "Invalid elimination attempt" },
    });
    mount();
    expect(screen.getByText("Opp2's elimination failed")).toBeInTheDocument();
    expect(screen.queryByText(/missed/i)).toBeNull();
  });

  it("my turn: my panel is active", () => {
    const { container } = mount();
    expect(container.querySelector("[data-own-panel]")).toHaveAttribute("data-active", "true");
  });
});

describe("the step hint is one line under the piles and wins over the event chip, at every size", () => {
  const SIZES = [[360, 640], [390, 700], [800, 480], [1024, 600], [390, 844], [1920, 1080]] as const;
  const lastAction = { type: "discard", playerId: "op1", timestamp: 1 };

  for (const [W, H] of SIZES) {
    it(`${W}x${H}: drawn card -> swap hint inside the deck block`, () => {
      setViewport(W, H);
      setScenario({ players: 6, drawnCard: card("dr", "6"), lastAction });
      const { container } = mount();
      const hint = screen.getByText("Tap a hand card to swap, or tap the discard pile");
      expect(hint.closest("[data-chip]")).toHaveAttribute("data-chip", "hint");
      expect(container.querySelector("[data-deck-block]")!.contains(hint)).toBe(true);
      expect(container.querySelector("[data-event-chip]")).toBeNull();
    });
  }

  it("Queen in use: unseen swap with the n/2 count", () => {
    setScenario({ players: 3, activePower: "Q", usingPower: true });
    ctx.swapSelections = [{ playerId: "op1", cardIndex: 0 }];
    mount();
    expect(screen.getByText("Tap two cards to swap them unseen (1/2 selected)")).toBeInTheDocument();
  });

  it("King in use: says only you see both cards (the server previews to the holder only)", () => {
    setScenario({ players: 3, activePower: "K", usingPower: true });
    mount();
    const hint = screen.getByText("Tap two cards: you see both, then choose to swap (0/2 selected)");
    expect(hint.closest("[data-chip]")).toHaveAttribute("data-power", "seen");
    expect(screen.queryByText(/ALL players/)).toBeNull();
  });

  it("peek powers name the target", () => {
    setScenario({ activePower: "7", usingPower: true });
    const { unmount } = mount();
    expect(screen.getByText("Tap one of your cards to peek at it")).toBeInTheDocument();
    unmount();
    setScenario({ activePower: "10", usingPower: true });
    mount();
    expect(screen.getByText("Tap another player's card to peek at it")).toBeInTheDocument();
  });
});

describe("power available: the PowerPanel sits inside my panel", () => {
  it("renders inside the own panel and the deck stays on the table", () => {
    setScenario({ activePower: "K", topDiscard: card("t", "K", "spades") });
    const { container } = mount();
    const panel = container.querySelector(".power-panel")!;
    expect(container.querySelector("[data-own-panel]")!.contains(panel)).toBe(true);
    expect(panel).toHaveAttribute("data-power", "seen");
    expect(screen.getByRole("button", { name: "Draw a card" })).toHaveAttribute("aria-disabled", "true");
  });
  it("takes the Declare slot and never covers my hand, so eliminations stay open", () => {
    setScenario({ activePower: "9", topDiscard: card("t", "9", "hearts") });
    const { container } = mount();
    const panel = container.querySelector(".power-panel")!;
    const slot = container.querySelector(".own-panel__declare")!;
    expect(slot.contains(panel)).toBe(true);
    expect(panel).toHaveAttribute("data-compact");
    expect(screen.queryByRole("button", { name: "Declare" })).toBeNull();
    // Nothing overlays the hand: the old full-panel cover is gone.
    expect(container.querySelector(".own-panel__power")).toBeNull();
    const hand = container.querySelector(".own-panel__hand")!;
    expect(hand.contains(panel)).toBe(false);
    expect(hand.querySelectorAll("button[aria-label^='Eliminate']").length).toBeGreaterThan(0);
  });
});

describe("round over", () => {
  it("phone: results in a bottom sheet, every hand face up in its seat", () => {
    setScenario({ players: 4, gameStatus: "ended" });
    const { container } = mount();
    expect(container.querySelector(".table-end")).toHaveAttribute("data-mode", "sheet");
    expect(screen.getByText("GAME OVER PANEL")).toBeInTheDocument();
    expect(screen.getAllByRole("group", { name: /cards$/ })).toHaveLength(4);
    expect(seatBlocks(container)).toHaveLength(3);
    expect(screen.queryByRole("button", { name: "Declare" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Draw a card" })).toBeNull();
  });

  it("phone with 6 players: the sheet shrinks so the hands still fit at the round-over floor", () => {
    setViewport(390, 844);
    setScenario({ players: 6, gameStatus: "ended" });
    const { container } = mount();
    const cap = num(container.querySelector<HTMLElement>(".table-end")!.style.maxHeight);
    // 60% of 844 would leave a 338px board, where 6 players overflow even at 20px cards.
    expect(layoutTable(390, 844 - Math.round(844 * 0.6), 6, { minCard: 20 }).fit).toBe("overflow");
    expect(cap).toBeLessThan(Math.round(844 * 0.6));
    expect(cap).toBeGreaterThanOrEqual(Math.round(844 * 0.35));
    expect(layoutTable(390, 844 - cap, 6, { minCard: 20 }).fit).not.toBe("overflow");
  });

  it("phone with 4 players: the sheet keeps its 60% cap", () => {
    setViewport(390, 844);
    setScenario({ players: 4, gameStatus: "ended" });
    const { container } = mount();
    expect(num(container.querySelector<HTMLElement>(".table-end")!.style.maxHeight)).toBe(Math.round(844 * 0.6));
  });

  it("tablet/desktop: results in a side panel; hands are laid out in the remaining width", () => {
    setViewport(1440, 900);
    setScenario({ players: 5, gameStatus: "ended" });
    const { container } = mount();
    const end = container.querySelector<HTMLElement>(".table-end")!;
    expect(end).toHaveAttribute("data-mode", "side");
    const panelW = num(end.style.width);
    expect(panelW).toBe(440);
    const r = layoutTable(1440 - panelW, 900, 5, { minCard: 20 });
    expect(num(seatBlocks(container)[0].style.getPropertyValue("--card-w"))).toBe(r.cardW);
  });
});

describe("one source of truth for the card aspect", () => {
  it("table.css uses the 26 / 18 factor of cardH() and no 1.4 approximation", () => {
    const css = readFileSync(join(SRC_DIR, "table.css"), "utf8");
    expect(cardH(18)).toBe(26);
    expect(css).toContain("* 26 / 18");
    expect(css).not.toMatch(/\*\s*1\.4\b/);
  });
});

describe("beginner hints (on for new players)", () => {
  beforeEach(() => localStorage.setItem("declare.hints", "on"));

  it("my turn: tells me to draw", () => {
    setScenario({ players: 3, isPlayerTurn: true });
    mount();
    expect(screen.getByText(/^Your turn: tap the deck to draw/).closest("[data-chip]")).toHaveAttribute("data-chip", "hint");
  });

  it("someone else's turn: explains the red cross with the top card's rank, instead of 'is choosing'", () => {
    setScenario({ players: 3, isPlayerTurn: false });
    mount();
    expect(screen.getByText("Have a 9? Tap the red cross on it. Wrong card = penalty")).toBeInTheDocument();
    expect(screen.queryByText(/is choosing/)).toBeNull();
  });

  it("news that matters still wins: a failed elimination", () => {
    setScenario({
      players: 3,
      isPlayerTurn: false,
      lastAction: { type: "elimination", playerId: "op2", timestamp: 3, message: "Invalid elimination attempt" },
    });
    mount();
    expect(screen.getByText("Opp2's elimination failed")).toBeInTheDocument();
  });

  it("the menu switches hints off", async () => {
    setScenario({ players: 3, isPlayerTurn: false });
    mount();
    act(() => screen.getByRole("button", { name: "Menu" }).click());
    const item = screen.getByRole("menuitemcheckbox", { name: /Hints: on/ });
    expect(item).toHaveAttribute("aria-checked", "true");
    act(() => item.click());
    expect(localStorage.getItem("declare.hints")).toBe("off");
    expect(screen.queryByText(/red cross/)).toBeNull();
    expect(screen.getByText("Opp1 is choosing…")).toBeInTheDocument();
  });
});

describe("the 9/10 peek callout never covers a hand or its red crosses", () => {
  const passThrough: string[] = [];
  afterAll(() => console.log("peek in the chip line at:", passThrough.join(" | ") || "none"));
  const SIZES = [[1440, 900], [1280, 800], [1024, 600], [820, 1180], [390, 844], [360, 640]] as const;
  for (const [W, H] of SIZES) {
    for (const n of [2, 4, 6]) {
      it(`${W}x${H} n=${n}`, () => {
        setViewport(W, H);
        setScenario({ players: n, isPlayerTurn: false });
        ctx.opponentRevealedCard = { playerId: "op1", cardIndex: 0, card: card("pk", "9", "hearts") };
        const { container } = mount();
        const box = container.querySelector<HTMLElement>("[data-closeup='peek']");
        if (!box) {
          // nowhere clear (phones): no callout; the chip line names the card instead
          passThrough.push(`${W}x${H} n=${n}`);
          expect(screen.getByText("Opp1's card 1: 9 of hearts")).toBeInTheDocument();
          return;
        }
        const r = (el: HTMLElement) => ({ x: num(el.style.left), y: num(el.style.top), w: num(el.style.width), h: num(el.style.height) });
        const cw = num(box.querySelector<HTMLElement>("[data-closeup-card]")!.style.getPropertyValue("--card-w"));
        const size = peekBoxSize(cw);
        const p = { x: num(box.style.left), y: num(box.style.top), w: size.w, h: size.h };
        const blocks = [...seatBlocks(container), container.querySelector<HTMLElement>("[data-own-panel]")!].map(r);
        for (const b of blocks) {
          const hit = p.x < b.x + b.w + 12 && b.x - 12 < p.x + p.w && p.y < b.y + b.h + 12 && b.y - 12 < p.y + p.h;
          expect(hit).toBe(false);
        }
      });
    }
  }
});

describe("a Queen/King swap is shown to everyone", () => {
  it("both slots are marked, and the line under the piles says whose cards traded places", () => {
    setScenario({ players: 3, isPlayerTurn: false });
    ctx.lastSwap = { id: 7, power: "Q", byId: "op1", byName: "Opp1", a: { playerId: "op2", index: 1 }, b: { playerId: ctx.myPlayer.id, index: 2 } };
    const { container } = mount();
    expect(screen.getByText("Opp1 swapped Opp2's card 2 with your card 3")).toBeInTheDocument();
    expect(container.querySelector(`[data-slot-player="op2"][data-slot-index="1"]`)).toHaveAttribute("data-swapped", "blind");
    expect(container.querySelector(`[data-slot-player="${ctx.myPlayer.id}"][data-slot-index="2"]`)).toHaveAttribute("data-swapped", "blind");
    ctx.lastSwap = null;
  });
});
