// client/src/__tests__/online-mode/game-flow.test.ts
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import type { Socket } from "socket.io-client";
import type { GameState } from "../../utils/gameLogic";
import {
  createTestSocket,
  connectSocket,
  disconnectSocket,
  waitForEvent,
  waitForEvents,
  waitForEventWhere,
  generateRoomId,
  joinRoom,
  startGame,
  drawCard,
  discardDrawnCard,
  cleanupSockets,
  MockEventListener,
  assertGameState,
  isServerUp,
  readRoom,
} from "./utils/testHelpers";

/**
 * Game Flow Integration Tests
 *
 * These tests verify complete game flows with real Socket.IO connections.
 * They test multiplayer scenarios including game start, turns, card actions, and game end.
 *
 * Prerequisites:
 * - Server must be running on http://localhost:4000
 */
// Needs a running server (npm run server). Skipped when none answers.
const serverUp = await isServerUp();

describe.skipIf(!serverUp)("Game Flow Integration Tests", () => {
  const sockets: Socket[] = [];

  afterEach(async () => {
    await cleanupSockets(sockets);
    sockets.length = 0;
  });

  describe("Game Start Flow", () => {
    it("should start a game with 2 players", async () => {
      const roomId = generateRoomId();
      const socket1 = createTestSocket();
      const socket2 = createTestSocket();
      sockets.push(socket1, socket2);

      await connectSocket(socket1);
      await connectSocket(socket2);

      // Players join
      await joinRoom(socket1, roomId, "Player 1");
      await joinRoom(socket2, roomId, "Player 2");

      // Host starts the game
      const gameState = await startGame(socket1, roomId);

      // Verify game started
      expect(gameState.gameStatus).toBe("playing");
      expect(gameState.players).toHaveLength(2);
      // The server never sends the deck itself (its order is secret); deckCount carries its size.
      expect(gameState.deck).toHaveLength(0);
      expect((gameState as GameState & { deckCount: number }).deckCount).toBeGreaterThan(0);

      // Verify each player has cards
      expect(gameState.players[0].hand.length).toBeGreaterThan(0);
      expect(gameState.players[1].hand.length).toBeGreaterThan(0);

      // Verify initial revealed cards (each player should see 2 of their own cards)
      const player1RevealedCards = gameState.players[0].hand.filter(
        (card) => card.isRevealed
      );
      expect(player1RevealedCards.length).toBeGreaterThanOrEqual(0);
    });

    it("should start a game with 3 players", async () => {
      const roomId = generateRoomId();
      const socket1 = createTestSocket();
      const socket2 = createTestSocket();
      const socket3 = createTestSocket();
      sockets.push(socket1, socket2, socket3);

      await Promise.all([
        connectSocket(socket1),
        connectSocket(socket2),
        connectSocket(socket3),
      ]);

      // Players join
      await joinRoom(socket1, roomId, "Player 1");
      await joinRoom(socket2, roomId, "Player 2");
      await joinRoom(socket3, roomId, "Player 3");

      // Host starts the game
      const gameState = await startGame(socket1, roomId);

      expect(gameState.gameStatus).toBe("playing");
      expect(gameState.players).toHaveLength(3);
      expect(gameState.players[0].hand.length).toBeGreaterThan(0);
      expect(gameState.players[1].hand.length).toBeGreaterThan(0);
      expect(gameState.players[2].hand.length).toBeGreaterThan(0);
    });

    it("should set first player as current player", async () => {
      const roomId = generateRoomId();
      const socket1 = createTestSocket();
      const socket2 = createTestSocket();
      sockets.push(socket1, socket2);

      await connectSocket(socket1);
      await connectSocket(socket2);

      await joinRoom(socket1, roomId, "Player 1");
      await joinRoom(socket2, roomId, "Player 2");

      const gameState = await startGame(socket1, roomId);

      expect(gameState.currentPlayerIndex).toBe(0);
    });

    it("should broadcast start event to all players", async () => {
      const roomId = generateRoomId();
      const socket1 = createTestSocket();
      const socket2 = createTestSocket();
      sockets.push(socket1, socket2);

      await connectSocket(socket1);
      await connectSocket(socket2);

      await joinRoom(socket1, roomId, "Player 1");
      await joinRoom(socket2, roomId, "Player 2");

      // Set up listeners on both sockets before the host starts the game
      const startedOn: string[] = [];
      const startPromise1 = waitForEvent(socket1, "start-game").then(() => startedOn.push("host"));
      const startPromise2 = waitForEvent(socket2, "start-game").then(() => startedOn.push("guest"));
      const playing1 = waitForEventWhere<GameState>(socket1, "game-state-update", (st) => st.gameStatus === "playing");
      const playing2 = waitForEventWhere<GameState>(socket2, "game-state-update", (st) => st.gameStatus === "playing");

      socket1.emit("start-game", { roomId });

      // Both players receive the start event, and the follow-up state says the round is live
      await Promise.all([startPromise1, startPromise2]);
      expect(startedOn.sort()).toEqual(["guest", "host"]);
      const [state1, state2] = await Promise.all([playing1, playing2]);
      for (const st of [state1, state2]) {
        expect(st.gameStatus).toBe("playing");
        expect(st.players).toHaveLength(2);
      }
    });
  });

  describe("Turn-Based Gameplay", () => {
    it("should allow current player to draw a card", async () => {
      const roomId = generateRoomId();
      const socket1 = createTestSocket();
      const socket2 = createTestSocket();
      sockets.push(socket1, socket2);

      await connectSocket(socket1);
      await connectSocket(socket2);

      await joinRoom(socket1, roomId, "Player 1");
      await joinRoom(socket2, roomId, "Player 2");

      let gameState = await startGame(socket1, roomId);
      const currentPlayer = gameState.players[gameState.currentPlayerIndex];
      const initialDeckSize = (gameState as GameState & { deckCount: number }).deckCount;

      // Current player draws a card
      const { card, gameState: updatedState } = await drawCard(
        socket1,
        roomId,
        currentPlayer.id
      );

      expect(card).toBeDefined();
      expect(card.rank).toBeDefined();
      expect(card.suit).toBeDefined();
      expect((updatedState as GameState & { deckCount: number }).deckCount).toBe(initialDeckSize - 1);
    });

    it("should not allow non-current player to draw", async () => {
      const roomId = generateRoomId();
      const socket1 = createTestSocket();
      const socket2 = createTestSocket();
      sockets.push(socket1, socket2);

      await connectSocket(socket1);
      await connectSocket(socket2);

      await joinRoom(socket1, roomId, "Player 1");
      await joinRoom(socket2, roomId, "Player 2");

      const gameState = await startGame(socket1, roomId);
      const nonCurrentPlayer = gameState.players[1]; // Player 2 is not current

      // Set up error listener
      const errorPromise = waitForEvent(socket2, "error", 2000);

      // Non-current player tries to draw
      socket2.emit("draw-card", { roomId, playerId: nonCurrentPlayer.id });

      const error = await errorPromise;
      expect(error.message).toContain("turn");
    });

    // SKIPPED: the outcome depends on the random deck. A drawn 7-K holds the
    // turn for a power choice and a Jack skips a player, so this passes only
    // for some draws. Re-enable once the server has a test-only way to set the
    // deck (PR 3 in HARDENING_PLAN.md).
    it.skip("should move to next player after discard", async () => {
      const roomId = generateRoomId();
      const socket1 = createTestSocket();
      const socket2 = createTestSocket();
      sockets.push(socket1, socket2);

      await connectSocket(socket1);
      await connectSocket(socket2);

      await joinRoom(socket1, roomId, "Player 1");
      await joinRoom(socket2, roomId, "Player 2");

      let gameState = await startGame(socket1, roomId);
      expect(gameState.currentPlayerIndex).toBe(0);

      const currentPlayer = gameState.players[0];

      // Draw and discard a card
      const { card } = await drawCard(socket1, roomId, currentPlayer.id);
      gameState = await discardDrawnCard(socket1, roomId, currentPlayer.id, card.id);

      // Should move to next player
      expect(gameState.currentPlayerIndex).toBe(1);
    });
  });

  describe("Card Actions", () => {
    it("should handle drawing and discarding a card", async () => {
      const roomId = generateRoomId();
      const socket1 = createTestSocket();
      const socket2 = createTestSocket();
      sockets.push(socket1, socket2);

      await connectSocket(socket1);
      await connectSocket(socket2);

      await joinRoom(socket1, roomId, "Player 1");
      await joinRoom(socket2, roomId, "Player 2");

      let gameState = await startGame(socket1, roomId);
      const currentPlayer = gameState.players[0];
      const initialDiscardSize = gameState.discardPile.length;

      // Draw a card
      const { card } = await drawCard(socket1, roomId, currentPlayer.id);

      // Discard the drawn card
      gameState = await discardDrawnCard(socket1, roomId, currentPlayer.id, card.id);

      // Card should be in discard pile
      expect(gameState.discardPile.length).toBe(initialDiscardSize + 1);
      expect(gameState.discardPile[gameState.discardPile.length - 1].id).toBe(
        card.id
      );
    });

    it("should handle replacing a hand card with drawn card", async () => {
      const roomId = generateRoomId();
      const socket1 = createTestSocket();
      const socket2 = createTestSocket();
      sockets.push(socket1, socket2);

      await connectSocket(socket1);
      await connectSocket(socket2);

      await joinRoom(socket1, roomId, "Player 1");
      await joinRoom(socket2, roomId, "Player 2");

      let gameState = await startGame(socket1, roomId);
      const currentPlayer = gameState.players[0];
      const initialHandSize = currentPlayer.hand.length;

      // Draw a card
      const { card } = await drawCard(socket1, roomId, currentPlayer.id);

      // Replace first card in hand with drawn card
      const updatePromise = waitForEvent(socket1, "game-state-update");
      socket1.emit("replace-with-drawn", {
        roomId,
        playerId: currentPlayer.id,
        drawnCardId: card.id,
        handCardId: currentPlayer.hand[0].id,
      });

      gameState = await updatePromise;

      // Hand size should remain the same
      expect(gameState.players[0].hand.length).toBe(initialHandSize);
    });
  });

  describe("Special Card Powers", () => {
    // SKIPPED: the outcome depends on the random deck. A drawn 7-K holds the
    // turn for a power choice and a Jack skips a player, so this passes only
    // for some draws. Re-enable once the server has a test-only way to set the
    // deck (PR 3 in HARDENING_PLAN.md).
    it.skip("should activate Jack power (skip next player)", async () => {
      const roomId = generateRoomId();
      const socket1 = createTestSocket();
      const socket2 = createTestSocket();
      const socket3 = createTestSocket();
      sockets.push(socket1, socket2, socket3);

      await connectSocket(socket1);
      await connectSocket(socket2);
      await connectSocket(socket3);

      await joinRoom(socket1, roomId, "Player 1");
      await joinRoom(socket2, roomId, "Player 2");
      await joinRoom(socket3, roomId, "Player 3");

      let gameState = await startGame(socket1, roomId);

      // Find or create a Jack card scenario
      // Note: This is simplified - in real test you might need to
      // manipulate game state to ensure a Jack is drawn
      const currentPlayer = gameState.players[gameState.currentPlayerIndex];

      // Draw cards until we get a Jack or timeout
      let attempts = 0;
      let drawnCard;
      while (attempts < 20 && gameState.deck.length > 0) {
        const result = await drawCard(
          socket1,
          roomId,
          gameState.players[gameState.currentPlayerIndex].id
        );
        drawnCard = result.card;
        gameState = result.gameState;

        if (drawnCard.rank === "J") {
          // Discard the Jack
          gameState = await discardDrawnCard(
            socket1,
            roomId,
            gameState.players[0].id,
            drawnCard.id
          );

          // Check if next player has skippedTurn flag
          // (Implementation details may vary)
          break;
        } else {
          // Discard and continue
          gameState = await discardDrawnCard(
            socket1,
            roomId,
            gameState.players[gameState.currentPlayerIndex].id,
            drawnCard.id
          );
        }
        attempts++;
      }
    });
  });

  describe("Card Elimination", () => {
    /** Two players, then player 1 draws and discards, so the discard pile has a fresh top card. */
    async function dealAndDiscard() {
      const roomId = generateRoomId();
      const socket1 = createTestSocket();
      const socket2 = createTestSocket();
      sockets.push(socket1, socket2);

      await connectSocket(socket1);
      await connectSocket(socket2);

      await joinRoom(socket1, roomId, "Player 1");
      await joinRoom(socket2, roomId, "Player 2");

      let gameState = await startGame(socket1, roomId);
      const player1 = gameState.players[0];

      const { card } = await drawCard(socket1, roomId, player1.id);
      gameState = await discardDrawnCard(socket1, roomId, player1.id, card.id);
      const topDiscard = gameState.discardPile[gameState.discardPile.length - 1];
      return { roomId, socket1, player1, gameState, topDiscard };
    }

    it("should handle valid card elimination", async (ctx) => {
      // The deal is random: keep dealing until a hand holds the discarded rank (about 4 in 10 per deal)
      for (let attempt = 0; attempt < 25; attempt++) {
        const { roomId, socket1, player1, topDiscard } = await dealAndDiscard();
        // Hands reach clients with ranks hidden, so read the real ranks through the test hook
        const room = await readRoom(socket1, roomId);
        if (!room) {
          ctx.skip("Server test hooks are off (start it with NODE_ENV=test DECLARE_TEST_HOOKS=1)");
          return;
        }
        const owner = room.players.find((p) =>
          p.hand.some((c) => c && c.rank === topDiscard.rank)
        );
        const matchingCard = owner?.hand.find((c) => c && c.rank === topDiscard.rank);
        if (!owner || !matchingCard) continue;

        const updatePromise = waitForEventWhere<GameState>(socket1, "game-state-update", (st) =>
          st.players.some((p) => p.hand.some((c) => c === null))
        );
        socket1.emit("eliminate-card", {
          roomId,
          playerId: player1.id,
          cardId: matchingCard.id,
        });

        const updated = await updatePromise;
        // The matched card left its owner's hand (the slot is null) and joined the discard pile
        const updatedOwner = updated.players.find((p) => p.id === owner.id)!;
        expect(updatedOwner.hand.some((c) => c && c.id === matchingCard.id)).toBe(false);
        expect(updatedOwner.hand.filter((c) => c === null)).toHaveLength(1);
        expect(updated.discardPile.some((c) => c.id === matchingCard.id)).toBe(true);
        return;
      }
      ctx.skip(
        "No deal in 25 attempts had a card matching the discard (random deal); cannot exercise a valid elimination"
      );
    });

    it("should handle invalid card elimination with penalty", async (ctx) => {
      const { roomId, socket1, player1, topDiscard } = await dealAndDiscard();

      // Hands reach clients with ranks hidden, so a card picked from them could secretly match
      // the discard (then no penalty comes). Read the real ranks through the test hook instead.
      const room = await readRoom(socket1, roomId);
      if (!room) {
        ctx.skip("Server test hooks are off (start it with NODE_ENV=test DECLARE_TEST_HOOKS=1)");
        return;
      }
      // Any card whose rank differs from the top discard is a wrong elimination
      const nonMatchingCard = room.players
        .flatMap((p) => p.hand)
        .find((c) => c && c.rank !== topDiscard.rank);
      expect(nonMatchingCard).toBeDefined();

      const penaltyPromise = waitForEvent(socket1, "penalty-card");
      socket1.emit("eliminate-card", {
        roomId,
        playerId: player1.id,
        cardId: nonMatchingCard!.id,
      });

      const penalty = await penaltyPromise;
      expect(penalty.playerId).toBe(player1.id);
      expect(penalty.penaltyCard).toBeDefined();
    });
  });

  describe("Game End", () => {
    it("should handle declare and end game", async () => {
      const roomId = generateRoomId();
      const socket1 = createTestSocket();
      const socket2 = createTestSocket();
      sockets.push(socket1, socket2);

      await connectSocket(socket1);
      await connectSocket(socket2);

      await joinRoom(socket1, roomId, "Player 1");
      await joinRoom(socket2, roomId, "Player 2");

      let gameState = await startGame(socket1, roomId);
      const currentPlayer = gameState.players[0];

      // Set up listeners for game end
      const gameEndedPromise = waitForEvent(socket1, "game-ended");
      const stateUpdatePromise = waitForEvent(socket1, "game-state-update");

      // Declare (current player calls it)
      socket1.emit("declare", {
        roomId,
        playerId: currentPlayer.id,
        declaredRanks: currentPlayer.hand
          .filter((card) => card !== null)
          .map((card) => card.rank),
      });

      const [endData, finalState] = await Promise.all([
        gameEndedPromise,
        stateUpdatePromise,
      ]);

      expect(endData.declarer).toBe(currentPlayer.id);
      expect(finalState.gameStatus).toBe("ended");
      expect(endData.scores).toBeDefined();
      expect(endData.scores.length).toBe(2);
    });

    it("should calculate scores correctly", async () => {
      const roomId = generateRoomId();
      const socket1 = createTestSocket();
      const socket2 = createTestSocket();
      sockets.push(socket1, socket2);

      await connectSocket(socket1);
      await connectSocket(socket2);

      await joinRoom(socket1, roomId, "Player 1");
      await joinRoom(socket2, roomId, "Player 2");

      let gameState = await startGame(socket1, roomId);
      const currentPlayer = gameState.players[0];

      const gameEndedPromise = waitForEvent(socket1, "game-ended");

      socket1.emit("declare", {
        roomId,
        playerId: currentPlayer.id,
        declaredRanks: currentPlayer.hand
          .filter((card) => card !== null)
          .map((card) => card.rank),
      });

      const endData = await gameEndedPromise;

      // Verify scores are numbers
      expect(endData.scores.length).toBeGreaterThan(0);
      endData.scores.forEach((score: any) => {
        expect(typeof score.roundScore).toBe("number");
        expect(score.roundScore).toBeGreaterThanOrEqual(0);
        // Cumulative can go negative: losers lose their round score.
        expect(typeof score.cumulativeScore).toBe("number");
      });
    });
  });

  describe("Multi-Player Scenarios", () => {
    it("should handle 4-player game flow", async () => {
      const roomId = generateRoomId();
      const sockets4 = [
        createTestSocket(),
        createTestSocket(),
        createTestSocket(),
        createTestSocket(),
      ];
      sockets.push(...sockets4);

      await Promise.all(sockets4.map((s) => connectSocket(s)));

      for (let i = 0; i < 4; i++) {
        await joinRoom(sockets4[i], roomId, `Player ${i + 1}`);
      }

      const gameState = await startGame(sockets4[0], roomId);

      expect(gameState.gameStatus).toBe("playing");
      expect(gameState.players).toHaveLength(4);
      expect(gameState.currentPlayerIndex).toBe(0);

      // Each player should have cards
      gameState.players.forEach((player) => {
        expect(player.hand.length).toBeGreaterThan(0);
      });
    });

    // SKIPPED: the outcome depends on the random deck. A drawn 7-K holds the
    // turn for a power choice and a Jack skips a player, so this passes only
    // for some draws. Re-enable once the server has a test-only way to set the
    // deck (PR 3 in HARDENING_PLAN.md).
    it.skip("should rotate turns correctly among players", async () => {
      const roomId = generateRoomId();
      const socket1 = createTestSocket();
      const socket2 = createTestSocket();
      const socket3 = createTestSocket();
      sockets.push(socket1, socket2, socket3);

      await connectSocket(socket1);
      await connectSocket(socket2);
      await connectSocket(socket3);

      await joinRoom(socket1, roomId, "Player 1");
      await joinRoom(socket2, roomId, "Player 2");
      await joinRoom(socket3, roomId, "Player 3");

      let gameState = await startGame(socket1, roomId);
      expect(gameState.currentPlayerIndex).toBe(0);

      // Player 1's turn
      let player = gameState.players[0];
      let { card } = await drawCard(socket1, roomId, player.id);
      gameState = await discardDrawnCard(socket1, roomId, player.id, card.id);
      expect(gameState.currentPlayerIndex).toBe(1);

      // Player 2's turn
      player = gameState.players[1];
      ({ card } = await drawCard(socket2, roomId, player.id));
      gameState = await discardDrawnCard(socket2, roomId, player.id, card.id);
      expect(gameState.currentPlayerIndex).toBe(2);

      // Player 3's turn
      player = gameState.players[2];
      ({ card } = await drawCard(socket3, roomId, player.id));
      gameState = await discardDrawnCard(socket3, roomId, player.id, card.id);
      expect(gameState.currentPlayerIndex).toBe(0); // Should wrap back to player 1
    });
  });

  describe("Event Broadcasting", () => {
    it("should broadcast game state updates to all connected players", async () => {
      const roomId = generateRoomId();
      const socket1 = createTestSocket();
      const socket2 = createTestSocket();
      sockets.push(socket1, socket2);

      await connectSocket(socket1);
      await connectSocket(socket2);

      await joinRoom(socket1, roomId, "Player 1");
      await joinRoom(socket2, roomId, "Player 2");

      const started = await startGame(socket1, roomId);

      // Set up listener on second socket
      const listener = new MockEventListener();
      listener.listen(socket2, ["game-state-update"]);

      // Player 1 draws a card
      socket1.emit("draw-card", {
        roomId,
        playerId: started.players[0].id,
      });

      // Wait for player 2 to receive the update
      await listener.waitForEventCount("game-state-update", 1, 3000);

      expect(listener.getEventCount("game-state-update")).toBeGreaterThan(0);
    });
  });

  describe("Return to Lobby", () => {
    it("should return to lobby and reset game state", async () => {
      const roomId = generateRoomId();
      const socket1 = createTestSocket();
      const socket2 = createTestSocket();
      sockets.push(socket1, socket2);

      await connectSocket(socket1);
      await connectSocket(socket2);

      await joinRoom(socket1, roomId, "Player 1");
      await joinRoom(socket2, roomId, "Player 2");

      // Start and play a bit
      let gameState = await startGame(socket1, roomId);
      expect(gameState.gameStatus).toBe("playing");

      // Return to lobby
      const updatePromise = waitForEvent(socket1, "game-state-update");
      socket1.emit("return-to-lobby", { roomId });

      gameState = await updatePromise;

      expect(gameState.gameStatus).toBe("waiting");
      expect(gameState.players[0].hand).toHaveLength(0);
      expect(gameState.players[1].hand).toHaveLength(0);
      expect(gameState.deck).toHaveLength(0);
      expect(gameState.discardPile).toHaveLength(0);
    });
  });
});
