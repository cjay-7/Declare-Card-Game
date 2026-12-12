/* eslint-disable @typescript-eslint/no-explicit-any */
// Shared GameBoard test harness: a mutable GameContext value the tests edit
// before rendering. Each test file mocks the modules itself (vi.mock is hoisted
// per file) and points the mock at `ctx`.
import { vi } from "vitest";

export const card = (id: string, rank: string, suit = "spades") => ({
  id,
  rank,
  suit,
  value: 1,
  isRevealed: false,
});

export const hand = (prefix: string) => [
  card(`${prefix}-1`, "2"),
  card(`${prefix}-2`, "3"),
  card(`${prefix}-3`, "4"),
  card(`${prefix}-4`, "5"),
];

export interface Scenario {
  players?: number;
  isPlayerTurn?: boolean;
  drawnCard?: any;
  activePower?: string;
  usingPower?: boolean;
  gameStatus?: "playing" | "ended";
  lastAction?: any;
  topDiscard?: any;
}

export const ctx: any = {};

/** Fill `ctx` for an n-player game where "me" is player 0. */
export function setScenario(s: Scenario = {}): void {
  const n = s.players ?? 2;
  const me = {
    id: "me",
    name: "Me",
    hand: hand("me"),
    isHost: true,
    activePower: s.activePower,
    usingPower: s.usingPower ?? false,
  };
  const opponents = Array.from({ length: n - 1 }, (_, i) => ({
    id: `op${i + 1}`,
    name: `Opp${i + 1}`,
    hand: hand(`op${i + 1}`),
    isHost: false,
  }));
  const players = [me, ...opponents];
  const isPlayerTurn = s.isPlayerTurn ?? true;
  Object.assign(ctx, {
    setPlayerName: vi.fn(),
    setRoomId: vi.fn(),
    gameState: {
      gameStatus: s.gameStatus ?? "playing",
      players,
      currentPlayerIndex: isPlayerTurn ? 0 : 1,
      deck: Array.from({ length: 30 }, (_, i) => card(`d${i}`, "A")),
      discardPile: [s.topDiscard ?? card("top", "9", "hearts")],
      eliminationUsedThisRound: false,
      firstCardDrawn: true,
    },
    isPlayerTurn,
    myPlayer: me,
    handleDrawCard: vi.fn(),
    handleDeclare: vi.fn(),
    handleConfirmDeclare: vi.fn(),
    handleDiscardDrawnCard: vi.fn(),
    drawnCard: s.drawnCard ?? null,
    selectedPower: null,
    powerInstructions: null,
    showDeclareModal: false,
    setShowDeclareModal: vi.fn(),
    canDiscardDrawnCard: !!s.drawnCard,
    currentPlayerId: "player1",
    refreshPlayerData: vi.fn(),
    handleActivatePower: vi.fn(),
    handleSkipPower: vi.fn(),
    selectedCard: null,
    temporaryRevealedCards: [],
    opponentRevealedCard: null,
    swapSelections: [],
    eliminationCardSelection: null,
    handleSelectCard: vi.fn(),
    handleCardClick: vi.fn(),
    handleEliminateCard: vi.fn(),
    handleEliminationCardSelected: vi.fn(),
    lastAction: s.lastAction ?? null,
  });
}

export const socketMock = {
  getId: () => "me",
  getMode: () => "real",
  getCurrentPlayer: () => "player1",
  emit: vi.fn(),
  on: vi.fn(),
  off: vi.fn(),
};
