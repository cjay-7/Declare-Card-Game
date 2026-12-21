// GameContext wiring for card motion: the diff in the game-state-update handler, the move
// queue, the functional update-players fix, reveals keyed by card id, the pending drawn card.
import { render, screen, within, act } from "@testing-library/react";
import "@testing-library/jest-dom";
import { describe, it, expect, vi, beforeEach } from "vitest";

const { handlers, fakeSocket } = vi.hoisted(() => {
  const handlers = new Map<string, (data: unknown) => void>();
  const fakeSocket = {
    on: (ev: string, fn: (data: unknown) => void) => handlers.set(ev, fn),
    off: (ev: string) => handlers.delete(ev),
    emit: vi.fn(),
    getId: () => "me",
    getCurrentPlayer: () => "me",
    getMode: () => "real",
  };
  return { handlers, fakeSocket };
});
vi.mock("../../socket", () => ({ default: fakeSocket }));

import { GameProvider, useGameContext } from "../../contexts/GameContext";
import HandGrid from "../../components/HandGrid";
import Deck from "../../components/Deck";
import { useCardMoves } from "../useCardMoves";
import type { MoveBatch } from "../types";

const face = (id: string, rank: string, suit: string) => ({ id, rank, suit, value: 1, isRevealed: false });
const down = (id: string) => ({ id, isRevealed: false });

function state({ myHand, opHand, pile, drawnCard = null, drawnCardPlayer = null, gameStatus = "playing", deckCount = 37 }: {
  myHand?: unknown[];
  opHand?: unknown[];
  pile?: unknown[];
  drawnCard?: unknown;
  drawnCardPlayer?: string | null;
  gameStatus?: string;
  deckCount?: number;
} = {}) {
  return {
    players: [
      { id: "me", name: "Me", isHost: true, hand: myHand ?? ["m0", "m1", "m2", "m3"].map(down), knownCards: [] },
      { id: "op", name: "Opp", isHost: false, hand: opHand ?? ["o0", "o1", "o2", "o3"].map(down), knownCards: [] },
    ],
    deck: [],
    deckCount,
    discardPile: pile ?? [face("top", "5", "clubs")],
    gameStatus,
    currentPlayerIndex: 0,
    firstCardDrawn: true,
    eliminationUsedThisRound: false,
    drawnCard,
    drawnCardPlayer,
    lastAction: null,
    turnTimer: null,
  };
}

const batches: MoveBatch[] = [];
let ctxRef: ReturnType<typeof useGameContext> | null = null;

function Table() {
  const ctx = useGameContext();
  ctxRef = ctx;
  useCardMoves((b) => batches.push(b));
  const { gameState, drawnCard, pendingDrawnCard } = ctx;
  if (!gameState) return null;
  const [me, op] = gameState.players;
  return (
    <>
      <span data-testid="status">{gameState.gameStatus}</span>
      <span data-testid="deck">{String((gameState as { deckCount?: number }).deckCount)}</span>
      <HandGrid cards={me.hand} playerId="me" isCurrentPlayer label="Your cards" />
      {op && <HandGrid cards={op.hand} playerId="op" isCurrentPlayer={false} label="Opp's cards" />}
      <Deck cardsRemaining={0} drawnCard={drawnCard} pendingCard={pendingDrawnCard} />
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
  batches.length = 0;
  ctxRef = null;
  render(
    <GameProvider>
      <Table />
    </GameProvider>
  );
});

describe("move queue from game-state-update", () => {
  it("publishes the diff with increasing seq; unchanged updates publish nothing", () => {
    fire("game-state-update", state({ gameStatus: "waiting", myHand: [], opHand: [], pile: [] }));
    fire("game-state-update", state({ pile: [] }));
    expect(batches).toHaveLength(1);
    expect(batches[0].seq).toBe(1);
    expect(batches[0].moves.every((m) => m.kind === "deal")).toBe(true);

    fire("game-state-update", state({ pile: [] })); // timer tick, nothing moved
    expect(batches).toHaveLength(1);

    fire("game-state-update", state({ pile: [], drawnCardPlayer: "op" }));
    expect(batches).toHaveLength(2);
    expect(batches[1]).toMatchObject({ seq: 2, moves: [{ kind: "draw", cardId: null, to: { hold: 1 } }] });
  });

  it("the elimination's double emit yields one batch", () => {
    fire("game-state-update", state());
    const after = state({ myHand: [down("m0"), null, down("m2"), down("m3")], pile: [face("top", "5", "clubs"), face("m1", "5", "spades")] });
    fire("game-state-update", after);
    fire("game-state-update", { ...after, lastAction: { type: "elimination", playerId: "me", timestamp: 1 } });
    expect(batches.map((b) => b.moves.map((m) => m.kind))).toEqual([["eliminate"]]);
  });

  it("a swap event is used as the actor hint for the next diff", () => {
    fire("game-state-update", state());
    fire("power-swap-completed", {
      powerUserId: "op",
      powerUserName: "Opp",
      power: "Q",
      swapDetails: { player1Name: "Me", player2Name: "Opp", card1PlayerId: "me", card1Index: 0, card2PlayerId: "op", card2Index: 0 },
    });
    fire("game-state-update", state({ myHand: ["o0", "m1", "m2", "m3"].map(down), opHand: ["m0", "o1", "o2", "o3"].map(down) }));
    expect(batches[0].moves.map((m) => [m.kind, m.actorSeat])).toEqual([
      ["swap", 1],
      ["swap", 1],
    ]);
  });
});

describe("update-players never spreads a stale state", () => {
  it("keeps the latest game state's fields and only replaces players", () => {
    fire("game-state-update", state({ deckCount: 21 }));
    const renamed = state().players.map((p) => ({ ...p, name: p.name + "!" }));
    fire("update-players", renamed);
    expect(screen.getByTestId("status")).toHaveTextContent("playing");
    expect(screen.getByTestId("deck")).toHaveTextContent("21");
    expect(ctxRef!.gameState!.players[1].name).toBe("Opp!");
  });

  it("with no state yet it starts from the default state", () => {
    fire("update-players", state().players);
    expect(screen.getByTestId("status")).toHaveTextContent("waiting");
  });
});

describe("reveals are keyed by card id", () => {
  it("a 7/8 peek ends when its card moves; the card moved into the slot stays face down", () => {
    fire("game-state-update", state());
    fire("power-peek-result", { card: face("m1", "7", "diamonds"), targetPlayer: "Me (You)", cardIndex: 1 });
    expect(names("Your cards")[1]).toBe("7 of diamonds");
    // A Queen swap moves m1 to the opponent and o2 into my slot 1
    fire("game-state-update", state({ myHand: ["m0", "o2", "m2", "m3"].map(down), opHand: ["o0", "o1", "m1", "o3"].map(down) }));
    expect(names("Your cards")).toEqual(Array(4).fill("Face-down card"));
    expect(names("Opp's cards")).toEqual(Array(4).fill("Face-down card"));
    expect(ctxRef!.temporaryRevealedCards).toEqual([]);
  });

  it("a 9/10 peek ends when its card moves", () => {
    fire("game-state-update", state());
    fire("power-peek-result", { card: face("o2", "Q", "hearts"), targetPlayer: "Opp", targetPlayerId: "op", cardIndex: 2 });
    expect(names("Opp's cards")[2]).toBe("Queen of hearts");
    fire("game-state-update", state({ opHand: ["o0", "o1", "x9", "o3"].map(down), pile: [face("top", "5", "clubs"), face("o2", "Q", "hearts")], drawnCardPlayer: null }));
    expect(names("Opp's cards")).toEqual(Array(4).fill("Face-down card"));
    expect(ctxRef!.opponentRevealedCard).toBeNull();
  });

  it("a peek survives updates that do not move its card", () => {
    fire("game-state-update", state());
    fire("power-peek-result", { card: face("o2", "Q", "hearts"), targetPlayer: "Opp", targetPlayerId: "op", cardIndex: 2 });
    fire("game-state-update", state({ drawnCardPlayer: "op" }));
    expect(names("Opp's cards")[2]).toBe("Queen of hearts");
  });

  it("the starting look reveals my cards 3 and 4 by id", () => {
    fire("game-state-update", { ...state(), firstCardDrawn: false });
    act(() => ctxRef!.handleViewBottomCards());
    expect(ctxRef!.temporaryRevealedCards).toEqual(["m2", "m3"]);
  });
});

describe("pending drawn card", () => {
  it("stays shown (pending, not swipeable) until the server's state no longer holds it", () => {
    fire("game-state-update", state({ drawnCard: face("d1", "9", "clubs"), drawnCardPlayer: "me" }));
    act(() => ctxRef!.setRoomId("R1"));
    fire("card-drawn", face("d1", "9", "clubs"));
    act(() => ctxRef!.handleDiscardDrawnCard());
    expect(fakeSocket.emit).toHaveBeenCalledWith("discard-drawn-card", expect.objectContaining({ cardId: "d1" }));
    expect(ctxRef!.drawnCard).toBeNull();
    const shown = document.querySelector("[data-card-id='d1']");
    expect(shown).toHaveAttribute("data-pending", "true");
    expect(screen.getByRole("img", { name: /9 of clubs/ })).toBeInTheDocument();

    // An unrelated update while the request is in flight: still pending
    fire("game-state-update", state({ drawnCard: face("d1", "9", "clubs"), drawnCardPlayer: "me", deckCount: 36 }));
    expect(document.querySelector("[data-card-id='d1'][data-pending]")).not.toBeNull();

    // The server's answer: the card is on the pile
    fire("game-state-update", state({ pile: [face("top", "5", "clubs"), face("d1", "9", "clubs")] }));
    expect(ctxRef!.pendingDrawnCard).toBeNull();
    expect(document.querySelector("[data-pending]")).toBeNull();
    expect(batches.at(-1)!.moves).toEqual([
      { kind: "discard", cardId: "d1", from: { hold: 0 }, to: "pile", faceUpForMe: true, actorSeat: 0 },
    ]);
  });
});

describe("anchors", () => {
  it("hand slots carry data-card-id next to the existing slot attributes", () => {
    fire("game-state-update", state());
    const slot = document.querySelector("[data-card-id='o2']")!;
    expect(slot).toHaveAttribute("data-slot-player", "op");
    expect(slot).toHaveAttribute("data-slot-index", "2");
    expect(document.querySelector("[data-anchor='deck']")).not.toBeNull();
  });
});
