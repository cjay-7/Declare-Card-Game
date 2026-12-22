// Card motion and sound on the real GameBoard: the table menu's Card motion and Sound entries,
// the one FlightLayer, Queen/King swaps (chip, glow, flights; no SwapFlight) and the pile's
// underlay while a card flies onto it.
import { render, screen, act, within } from "@testing-library/react";
import "@testing-library/jest-dom";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { ctx, setScenario, socketMock, card } from "./harness";
import { SRC_DIR } from "../design/scan";
import { MoveBusContext, createMoveBus } from "../../motion/useCardMoves";
import type { MoveBus } from "../../motion/useCardMoves";
import type { Move } from "../../motion/types";

vi.mock("../../contexts/GameContext", () => ({ useGameContext: () => ctx }));
vi.mock("../../socket", () => ({ default: socketMock }));
vi.mock("../../components/GameEndScreen", () => ({ default: () => <div>GAME OVER PANEL</div> }));
vi.mock("../../components/WaitingRoom", () => ({ default: () => <div>WAITING ROOM</div> }));
vi.mock("../../sound/sfx", async (orig) => ({
  ...(await orig<typeof import("../../sound/sfx")>()),
  playSfx: vi.fn(),
}));

import { GameBoard } from "../../components/GameBoard";
import { playSfx } from "../../sound/sfx";

const board = () => <GameBoard initialRoomId="ROOM42" initialPlayerName="Me" onLeave={() => {}} />;
const mountWithBus = (bus: MoveBus = createMoveBus()) => {
  const r = render(<MoveBusContext.Provider value={bus}>{board()}</MoveBusContext.Provider>);
  return {
    ...r,
    bus,
    rerenderBoard: () => r.rerender(<MoveBusContext.Provider value={bus}>{board()}</MoveBusContext.Provider>),
  };
};

/**
 * happy-dom has no layout: give every card box a rect from where it sits (seat, slot, deck, pile),
 * so the planner sees cards that really moved.
 */
function fakeLayout() {
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    let left = 0;
    let top = 0;
    const anchor = this.closest("[data-anchor]")?.getAttribute("data-anchor") ?? "";
    const seat = /^(?:seat|hold):(\d+)$/.exec(anchor);
    if (seat) {
      left = 40 + Number(seat[1]) * 120;
      top = anchor.startsWith("hold") ? 260 : 200;
    } else if (anchor === "deck") [left, top] = [150, 400];
    else if (anchor === "pile") [left, top] = [210, 400];
    const slot = this.closest("[data-slot-index]");
    if (slot) left += Number(slot.getAttribute("data-slot-index")) * 45;
    const r = { left, top, width: 40, height: 58, x: left, y: top, right: left + 40, bottom: top + 58 };
    return { ...r, toJSON: () => r } as DOMRect;
  });
}

let animate: ReturnType<typeof vi.fn>;
const originalAnimate = (Element.prototype as { animate?: unknown }).animate;

beforeEach(() => {
  setScenario();
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 });
  Object.defineProperty(window, "innerHeight", { configurable: true, value: 844 });
  localStorage.removeItem("declare.motion");
  localStorage.removeItem("declare.sound");
  vi.mocked(playSfx).mockClear();
  animate = vi.fn(() => ({ onfinish: null, oncancel: null, cancel: vi.fn() }));
  (Element.prototype as { animate?: unknown }).animate = animate;
});
afterEach(() => {
  (Element.prototype as { animate?: unknown }).animate = originalAnimate;
  vi.restoreAllMocks();
  ctx.lastSwap = null;
});

describe("table menu: Card motion and Sound", () => {
  it("Card motion defaults to Quick, switches to Showy and is saved on this device", () => {
    mountWithBus();
    act(() => screen.getByRole("button", { name: "Menu" }).click());
    const item = screen.getByRole("menuitem", { name: "Card motion: Quick" });
    act(() => item.click());
    expect(localStorage.getItem("declare.motion")).toBe("showy");
    // It changes in place: the menu stays open with the new value
    expect(within(screen.getByRole("menu")).getByRole("menuitem", { name: "Card motion: Showy" })).toBeInTheDocument();
    act(() => screen.getByRole("menuitem", { name: "Card motion: Showy" }).click());
    expect(localStorage.getItem("declare.motion")).toBe("quick");
  });

  it("a saved Showy is what the menu shows next time", () => {
    localStorage.setItem("declare.motion", "showy");
    mountWithBus();
    act(() => screen.getByRole("button", { name: "Menu" }).click());
    expect(screen.getByRole("menuitem", { name: "Card motion: Showy" })).toBeInTheDocument();
  });

  it("Sound is a checkbox item: on by default, off is saved, and the help names the silent switch", () => {
    mountWithBus();
    act(() => screen.getByRole("button", { name: "Menu" }).click());
    const on = screen.getByRole("menuitemcheckbox", { name: "Sound: on" });
    expect(on).toHaveAttribute("aria-checked", "true");
    expect(on.getAttribute("title")).toMatch(/silent switch/i);
    act(() => on.click());
    expect(localStorage.getItem("declare.sound")).toBe("off");
    const off = screen.getByRole("menuitemcheckbox", { name: "Sound: off" });
    expect(off).toHaveAttribute("aria-checked", "false");
    act(() => off.click());
    expect(localStorage.getItem("declare.sound")).toBe("on");
  });

  it("the rules dialog also says the silent switch mutes sound", () => {
    const src = readFileSync(join(SRC_DIR, "components", "GameInstructionsModal.tsx"), "utf8");
    expect(src).toMatch(/silent switch/i);
  });
});

describe("one FlightLayer on the board", () => {
  it("is mounted once at the table, portalled to <body>", () => {
    mountWithBus();
    expect(document.querySelectorAll(".flight-layer")).toHaveLength(1);
    expect(document.querySelector(".flight-layer")!.parentElement).toBe(document.body);
  });

  it("is the same layer from the waiting room to the table (the first deal is not missed)", () => {
    setScenario();
    ctx.gameState.gameStatus = "waiting";
    const { rerenderBoard } = mountWithBus();
    expect(screen.getByText("WAITING ROOM")).toBeInTheDocument();
    const layer = document.querySelector(".flight-layer");
    expect(layer).not.toBeNull();
    ctx.gameState = { ...ctx.gameState, gameStatus: "playing" };
    rerenderBoard();
    expect(screen.queryByText("WAITING ROOM")).toBeNull();
    expect(document.querySelectorAll(".flight-layer")).toHaveLength(1);
    expect(document.querySelector(".flight-layer")).toBe(layer);
  });
});

describe("a Queen/King swap is shown to everyone", () => {
  it("chip says whose cards traded places, both slots glow, and the published swap flies face down", () => {
    fakeLayout();
    setScenario({ players: 3, isPlayerTurn: false });
    const { container, bus, rerenderBoard } = mountWithBus();
    expect(document.querySelector(".swap-ghost")).toBeNull();

    // Opp1 used a Queen on Opp2's card 2 and my card 3
    const opp2 = ctx.gameState.players[2];
    const me = ctx.gameState.players[0];
    const a = opp2.hand[1];
    const b = me.hand[2];
    const moves: Move[] = [
      { kind: "swap", cardId: a.id, from: { seat: 2, slot: 1 }, to: { seat: 0, slot: 2 }, faceUpForMe: false, actorSeat: 1 },
      { kind: "swap", cardId: b.id, from: { seat: 0, slot: 2 }, to: { seat: 2, slot: 1 }, faceUpForMe: false, actorSeat: 1 },
    ];
    act(() => {
      bus.publish(moves);
      const meHand = [...me.hand];
      const oppHand = [...opp2.hand];
      meHand[2] = a;
      oppHand[1] = b;
      ctx.myPlayer = { ...me, hand: meHand };
      ctx.gameState = {
        ...ctx.gameState,
        players: [ctx.myPlayer, ctx.gameState.players[1], { ...opp2, hand: oppHand }],
      };
      ctx.lastSwap = { id: 7, power: "Q", byId: "op1", byName: "Opp1", a: { playerId: "op2", index: 1 }, b: { playerId: "me", index: 2 } };
      rerenderBoard();
    });

    expect(screen.getByText("Opp1 swapped Opp2's card 2 with your card 3")).toBeInTheDocument();
    expect(container.querySelector(`[data-slot-player="op2"][data-slot-index="1"]`)).toHaveAttribute("data-swapped", "blind");
    expect(container.querySelector(`[data-slot-player="me"][data-slot-index="2"]`)).toHaveAttribute("data-swapped", "blind");

    // Two ghosts, both card backs (nobody sees a swapped card's face), and one swap sound
    const ghosts = document.querySelectorAll(".flight-layer .flight-ghost");
    expect(ghosts).toHaveLength(2);
    ghosts.forEach((g) => expect(g.getAttribute("data-ghost")).toBe("back"));
    expect(animate).toHaveBeenCalledTimes(2);
    expect(vi.mocked(playSfx).mock.calls.filter(([n]) => n === "swap")).toHaveLength(1);
    // The real cards wait, hidden but in place, under their ghosts
    expect(container.querySelector(`[data-card-id="${a.id}"]`)).toHaveAttribute("data-flight-hidden");
  });

  it("SwapFlight is gone", () => {
    expect(existsSync(join(SRC_DIR, "components", "SwapFlight.tsx"))).toBe(false);
    const src = readFileSync(join(SRC_DIR, "components", "GameBoard.tsx"), "utf8");
    expect(src).not.toMatch(/SwapFlight/);
  });
});

describe("the pile while a card flies onto it", () => {
  it("only the new top card is hidden: the card under it and the caption still show", () => {
    fakeLayout();
    setScenario({ players: 2, isPlayerTurn: false });
    ctx.gameState.discardPile = [card("old", "4", "clubs"), card("prev", "7", "hearts")];
    const { container, bus, rerenderBoard } = mountWithBus();
    const pile = container.querySelector<HTMLElement>(".pile")!;
    expect(pile).not.toHaveAttribute("data-card-id");

    // Opp1 discards their drawn card (a 9) from their hold onto the pile
    act(() => {
      bus.publish([{ kind: "discard", cardId: "new", from: { hold: 1 }, to: "pile", faceUpForMe: false, actorSeat: 1 }]);
      ctx.gameState = { ...ctx.gameState, discardPile: [...ctx.gameState.discardPile, card("new", "9", "spades")] };
      rerenderBoard();
    });

    const top = container.querySelector<HTMLElement>('.pile__top[data-card-id="new"]')!;
    expect(top).toHaveAttribute("data-flight-hidden");
    expect(pile).not.toHaveAttribute("data-flight-hidden");
    expect(within(pile).getByText("DISCARD")).toBeInTheDocument();
    // The previous top sits right after the hidden top card (table.css shows it only then)
    const under = top.nextElementSibling as HTMLElement;
    expect(under).toHaveClass("pile__under");
    expect(under).toHaveAttribute("aria-hidden", "true");
    expect(under.querySelector("[data-card-id]")).toBeNull();
    expect(under.innerHTML).toMatch(/7|hearts|7H|7h/);
    // A face-down ghost: the 9 turns face up when it lands
    expect(document.querySelector(".flight-ghost")!.getAttribute("data-ghost")).toBe("back");
    expect(vi.mocked(playSfx)).toHaveBeenCalledWith("place");
  });

  it("table.css shows the underlay only while the top card is flight-hidden", () => {
    const css = readFileSync(join(SRC_DIR, "table.css"), "utf8");
    expect(css).toMatch(/\.pile__under\s*\{[^}]*visibility:\s*hidden/);
    expect(css).toMatch(/\.pile__top\[data-flight-hidden\]\s*\+\s*\.pile__under\s*\{\s*visibility:\s*visible/);
  });
});

describe("hold spots", () => {
  it("each opponent block has a card-sized hold spot inside its own rect; mine is at the deck", () => {
    setScenario({ players: 6 });
    const { container } = mountWithBus();
    for (let seat = 1; seat < 6; seat++) {
      const hold = container.querySelector(`[data-anchor="hold:${seat}"]`)!;
      expect(hold).toHaveClass("seat-hold");
      expect(hold.closest("[data-seat-block]")).toHaveAttribute("data-anchor", `seat:${seat}`);
      expect(hold.querySelector("[data-motion-card]")).not.toBeNull();
    }
    const css = readFileSync(join(SRC_DIR, "table.css"), "utf8");
    const rule = /\.seat-hold\s*\{([^}]*)\}/.exec(css)![1];
    expect(rule).toMatch(/position:\s*absolute/);
    expect(rule).toMatch(/bottom:\s*0/);
    expect(rule).toMatch(/width:\s*var\(--card-w\)/);
  });
});
