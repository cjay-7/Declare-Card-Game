// The server sends face-down cards without rank or suit (only id and position). Peeks, the
// drawn card and the King preview arrive in one-off events. These tests drive the real
// GameProvider with such payloads and check what the table renders.
import { render, screen, within, act } from "@testing-library/react";
import "@testing-library/jest-dom";
import { describe, it, expect, vi, beforeEach } from "vitest";

const { handlers, fakeSocket, emitted } = vi.hoisted(() => {
  const handlers = new Map<string, (data: unknown) => void>();
  const emitted: Array<[string, Record<string, unknown>]> = [];
  const fakeSocket = {
    on: (ev: string, fn: (data: unknown) => void) => handlers.set(ev, fn),
    off: (ev: string) => handlers.delete(ev),
    emit: (ev: string, data: Record<string, unknown>) => emitted.push([ev, data]),
    getId: () => "me",
    getCurrentPlayer: () => "me",
    getMode: () => "real",
  };
  return { handlers, fakeSocket, emitted };
});
vi.mock("../../socket", () => ({ default: fakeSocket }));

import { GameProvider, useGameContext } from "../../contexts/GameContext";
import HandGrid from "../../components/HandGrid";
import Deck from "../../components/Deck";

const face = (id: string, rank: string, suit: string, value = 1) => ({ id, rank, suit, value, isRevealed: false });
const down = (id: string, position: number) => ({ id, position, isRevealed: false });

/** A redacted state as the server sends it to "me". */
function stateFor({ firstCardDrawn = true, gameStatus = "playing", myHand, opHand }: {
  firstCardDrawn?: boolean;
  gameStatus?: string;
  myHand?: unknown[];
  opHand?: unknown[];
} = {}) {
  return {
    players: [
      { id: "me", name: "Me", isHost: true, hand: myHand ?? [0, 1, 2, 3].map((i) => down(`m${i}`, i)), knownCards: [] },
      { id: "op", name: "Opp", isHost: false, hand: opHand ?? [0, 1, 2, 3].map((i) => down(`o${i}`, i)), knownCards: [] },
    ],
    deck: [],
    deckCount: 37,
    discardPile: [face("top", "5", "clubs")],
    gameStatus,
    currentPlayerIndex: 0,
    firstCardDrawn,
    eliminationUsedThisRound: false,
    drawnCard: null,
    lastAction: null,
    turnTimer: null,
  };
}

function Table() {
  const { gameState, drawnCard, setRoomId, handleConfirmKingPowerSwap } = useGameContext();
  if (!gameState) return null;
  const ended = gameState.gameStatus === "ended";
  const [me, op] = gameState.players;
  return (
    <>
      <HandGrid cards={me.hand} playerId="me" isCurrentPlayer label="Your cards" revealAll={ended} />
      <HandGrid cards={op.hand} playerId="op" isCurrentPlayer={false} label="Opp's cards" revealAll={ended} />
      <button type="button" onClick={() => { setRoomId("R1"); }}>set room</button>
      <button type="button" onClick={handleConfirmKingPowerSwap}>confirm king</button>
      <Deck cardsRemaining={(gameState as { deckCount?: number }).deckCount ?? 0} drawnCard={drawnCard} />
    </>
  );
}

const fire = (ev: string, data: unknown) =>
  act(() => {
    handlers.get(ev)!(data);
  });

const names = (label: string) =>
  within(screen.getByRole("group", { name: label }))
    .getAllByRole("img")
    .map((el) => el.getAttribute("aria-label"));

beforeEach(() => {
  handlers.clear();
  emitted.length = 0;
  render(
    <GameProvider>
      <Table />
    </GameProvider>
  );
});

describe("table renders from redacted state and one-off events", () => {
  it("face-down cards without rank or suit render face down (never as an empty slot)", () => {
    fire("game-state-update", stateFor());
    expect(names("Your cards")).toEqual(Array(4).fill("Face-down card"));
    expect(names("Opp's cards")).toEqual(Array(4).fill("Face-down card"));
  });

  it("before the first draw my cards 3 and 4 show from the state; the opponent's stay down", () => {
    fire(
      "game-state-update",
      stateFor({
        firstCardDrawn: false,
        myHand: [down("m0", 0), down("m1", 1), face("m2", "4", "hearts"), face("m3", "K", "spades")],
      })
    );
    expect(names("Your cards")).toEqual(["Face-down card", "Face-down card", "4 of hearts", "King of spades"]);
    expect(names("Opp's cards")).toEqual(Array(4).fill("Face-down card"));
  });

  it("a 7/8 peek shows my card from the event payload, then hides it again", () => {
    vi.useFakeTimers();
    try {
      fire("game-state-update", stateFor());
      fire("power-peek-result", { card: face("m1", "7", "diamonds"), targetPlayer: "Me (You)", cardIndex: 1 });
      expect(names("Your cards")).toEqual(["Face-down card", "7 of diamonds", "Face-down card", "Face-down card"]);
      expect(names("Opp's cards")).toEqual(Array(4).fill("Face-down card"));
      act(() => {
        vi.advanceTimersByTime(5100);
      });
      expect(names("Your cards")).toEqual(Array(4).fill("Face-down card"));
    } finally {
      vi.useRealTimers();
    }
  });

  it("a 9/10 peek shows the opponent's card from the event payload", () => {
    fire("game-state-update", stateFor());
    fire("power-peek-result", { card: face("o2", "Q", "hearts"), targetPlayer: "Opp", targetPlayerId: "op", cardIndex: 2 });
    expect(names("Opp's cards")).toEqual(["Face-down card", "Face-down card", "Queen of hearts", "Face-down card"]);
    expect(names("Your cards")).toEqual(Array(4).fill("Face-down card"));
  });

  it("the drawn card renders from card-drawn; the deck count from deckCount", () => {
    fire("game-state-update", stateFor());
    fire("card-drawn", face("d1", "9", "clubs"));
    expect(screen.getByRole("img", { name: /9 of clubs/ })).toBeInTheDocument();
    expect(document.querySelector("[data-count]")).toHaveAttribute("data-count", "37");
  });

  it("the end-of-round state reveals every hand", () => {
    fire("game-state-update", stateFor());
    fire(
      "game-state-update",
      stateFor({
        gameStatus: "ended",
        myHand: [face("m0", "A", "hearts"), null, face("m2", "4", "hearts"), face("m3", "K", "spades")],
        opHand: [face("o0", "2", "clubs"), face("o1", "3", "clubs"), face("o2", "Q", "hearts"), face("o3", "J", "spades")],
      })
    );
    expect(names("Your cards")).toEqual(["Ace of hearts", "4 of hearts", "King of spades"]);
    expect(names("Opp's cards")).toEqual(["2 of clubs", "3 of clubs", "Queen of hearts", "Jack of spades"]);
  });

  it("confirming a King swap sends the previewed pair at the top level", () => {
    fire("game-state-update", stateFor());
    act(() => screen.getByRole("button", { name: "set room" }).click());
    const swapData = { card1PlayerId: "op", card1Index: 1, card2PlayerId: "me", card2Index: 0 };
    fire("king-power-preview", {
      powerUserId: "me",
      powerUserName: "Me",
      card1: { card: face("o1", "Q", "hearts"), playerId: "op", playerName: "Opp", cardIndex: 1 },
      card2: { card: face("m0", "3", "clubs"), playerId: "me", playerName: "Me", cardIndex: 0 },
      message: "swap?",
      swapData,
    });
    act(() => screen.getByRole("button", { name: "confirm king" }).click());
    const sent = emitted.find(([ev]) => ev === "confirm-king-power-swap")?.[1];
    expect(sent).toMatchObject({ roomId: "R1", ...swapData });
  });
});
