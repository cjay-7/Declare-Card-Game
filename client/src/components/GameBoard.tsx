// client/src/components/GameBoard.tsx - Updated with player switching
import React, { useEffect, useRef, useState } from "react";
import socket from "../socket";
import { useGameContext } from "../contexts/GameContext";
import Deck from "./Deck";
import DiscardPile from "./DiscardPile";
import ActionPanel from "./ActionPanel";
import GameEndScreen from "./GameEndScreen";
import HandGrid from "./HandGrid";
import PlayerInfo from "./PlayerInfo";

interface GameBoardProps {
  initialRoomId: string;
  initialPlayerName: string;
  onLeave?: () => void;
}

function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() =>
    typeof window !== "undefined" && window.matchMedia ? window.matchMedia(query).matches : true
  );
  useEffect(() => {
    if (!window.matchMedia) return;
    const mql = window.matchMedia(query);
    const onChange = () => setMatches(mql.matches);
    onChange();
    mql.addEventListener("change", onChange);
    return () => mql.removeEventListener("change", onChange);
  }, [query]);
  return matches;
}

export const GameBoard: React.FC<GameBoardProps> = ({
  initialRoomId,
  initialPlayerName,
  onLeave,
}) => {
  const {
    setPlayerName,
    setRoomId,
    gameState,
    isPlayerTurn,
    myPlayer,
    handleDrawCard,
    handleDeclare,
    handleConfirmDeclare,
    handleDiscardDrawnCard,
    drawnCard,
    selectedPower,
    powerInstructions,
    showDeclareModal,
    setShowDeclareModal,
    canDiscardDrawnCard,
    currentPlayerId,
    refreshPlayerData,
    handleActivatePower,
    handleSkipPower,
  } = useGameContext();

  const [hasJoined, setHasJoined] = useState(false);

  // Listen for player switches and rejoin if necessary (only for mock mode)
  useEffect(() => {
    // Only handle player switching in mock mode
    if (socket.getMode() !== "mock") return;

    const handlePlayerSwitch = () => {
      console.log(`GameBoard: Player switched to ${socket.getCurrentPlayer()}`);
      refreshPlayerData();

      // If we've already joined, rejoin as the new player WITHOUT leaving first
      if (hasJoined) {
        const newPlayerName =
          socket.getCurrentPlayer() === "player1" ? "Player 1" : "Player 2";
        console.log(`Rejoining as ${newPlayerName} (without leaving)`);

        socket.emit("join-room", {
          roomId: initialRoomId,
          playerName: newPlayerName,
        });

        setPlayerName(newPlayerName);
      }
    };

    window.addEventListener("player-switched", handlePlayerSwitch);

    return () => {
      window.removeEventListener("player-switched", handlePlayerSwitch);
    };
  }, [hasJoined, initialRoomId, setPlayerName, refreshPlayerData]);

  useEffect(() => {
    // Set player name and room ID in context
    setPlayerName(initialPlayerName);
    setRoomId(initialRoomId);

    // Join the room
    console.log(
      `[${currentPlayerId}] Joining room ${initialRoomId} as ${initialPlayerName}`
    );
    
    // Ensure socket is connected before joining
    let cleanupConnect = () => {};
    if (socket.getMode() === "real") {
      const joinRoom = () => {
        console.log(`[${currentPlayerId}] Emitting join-room:`, {
          roomId: initialRoomId,
          playerName: initialPlayerName,
        });
        socket.emit("join-room", {
          roomId: initialRoomId,
          playerName: initialPlayerName,
        });
      };

      // Rejoin on every (re)connect so a dropped connection gets the seat back
      const onConnect = () => {
        console.log(`[${currentPlayerId}] Socket connected, joining room now`);
        joinRoom();
      };
      socket.on("connect", onConnect);
      cleanupConnect = () => socket.off("connect", onConnect);

      const socketId = socket.getId();
      if (!socketId) {
        console.warn(`[${currentPlayerId}] Socket not connected yet, waiting for connection...`);
        
        // Also try after delays as fallback (Socket.io should auto-queue, but just in case)
        const retryDelays = [2000, 5000, 10000];
        retryDelays.forEach((delay) => {
          setTimeout(() => {
            const currentSocketId = socket.getId();
            if (currentSocketId) {
              console.log(`[${currentPlayerId}] Socket connected (delayed check at ${delay}ms), joining room`);
              joinRoom();
            } else {
              console.warn(`[${currentPlayerId}] Socket still not connected after ${delay}ms`);
            }
          }, delay);
        });
      } else {
        // Already connected, join immediately
        joinRoom();
      }
    } else {
      socket.emit("join-room", {
        roomId: initialRoomId,
        playerName: initialPlayerName,
      });
    }

    setHasJoined(true);

    // Don't leave room on unmount - let players stay in room when switching
    return () => {
      // Only leave if component is actually being unmounted (not just player switching)
      console.log(`GameBoard unmounting for ${currentPlayerId}`);
      cleanupConnect();
    };
  }, [
    initialPlayerName,
    initialRoomId,
    setPlayerName,
    setRoomId,
    currentPlayerId,
  ]);

  const handleStartGame = () => {
    console.log(`[${currentPlayerId}] Starting game in room ${initialRoomId}`);
    socket.emit("start-game", { roomId: initialRoomId });
  };

  const handlePlayAgain = () => {
    // Reset the game and restart
    console.log(
      `[${currentPlayerId}] Restarting game in room ${initialRoomId}`
    );
    socket.emit("start-game", { roomId: initialRoomId });
  };

  const handleReturnToLobby = () => {
    // Reset the game state to waiting (lobby) without starting a new game
    console.log(
      `[${currentPlayerId}] Returning to lobby in room ${initialRoomId}`
    );
    socket.emit("return-to-lobby", { roomId: initialRoomId });
  };

  // Get current player's hand from game state
  const myHand = myPlayer?.hand || [];

  // Get top card from discard pile
  const topDiscardCard = gameState?.discardPile.length
    ? gameState.discardPile[gameState.discardPile.length - 1]
    : null;

  // Check if current player is host
  const currentSocketId = socket.getId();
  const isHost =
    gameState?.players.find((p) => p.id === currentSocketId)?.isHost || false;

  console.log(
    `Host check: Current socket ID: ${currentSocketId}, Is host: ${isHost}`
  );
  console.log(
    `All players:`,
    gameState?.players.map((p) => ({
      id: p.id,
      name: p.name,
      isHost: p.isHost,
    }))
  );

  // Check if game has started (playing or ended)
  const gameStarted = gameState?.gameStatus === "playing" || gameState?.gameStatus === "ended";

  // Check if game has ended
  const gameEnded = gameState?.gameStatus === "ended";

  // Get remaining deck size
  const deckSize = gameState?.deck.length || 0;

  // Every player that's not the current player
  const opponents =
    gameState?.players.filter((p) => p.id !== myPlayer?.id) || [];

  // Table seating on wide screens: 2nd player across the top, 3rd on the left, 4th on the
  // right, any further players share the top row. Below 1024px there is no room for side
  // columns, so every opponent sits in the top row.
  const wideTable = useMediaQuery("(min-width: 1024px)");
  const leftOpponent = wideTable ? opponents[1] || null : null;
  const rightOpponent = wideTable ? opponents[2] || null : null;
  const topOpponents = (
    wideTable ? [opponents[0], ...opponents.slice(3)] : opponents
  ).filter((o): o is (typeof opponents)[number] => Boolean(o));

  // Card size: the smaller of what the height allows and what the width allows, so every
  // hand fits on screen with no scrolling. Rem math mirrors the paddings/gaps below.
  const topCols = Math.max(topOpponents.length, 1);
  const stackedTop = topCols > 1; // name plate sits above the hand instead of beside it
  const sideCount = (leftOpponent ? 1 : 0) + (rightOpponent ? 1 : 0);
  // A hand is two cards plus a gap of a quarter card: 2.25 card widths. Side seats are exactly
  // as wide as a hand needs plus the rotated name plate and padding.
  const sideColumn = "calc(2.25 * var(--card-w) + 6rem)";
  // Solve each row's width constraint for the card width (rem; V = viewport width):
  //   top row hand : 2.25w <= column width - zone padding (1.5) - name plate beside the hand (11)
  //   own hand     : 2.25w <= center width - zone padding (1.5) - name plate (11) - padding (1.5)
  const topPad = stackedTop ? 1.5 : 12.5;
  const fixedTop = 6.5 * sideCount + 1.5 + 0.5 * (topCols - 1) + topCols * topPad;
  const fixedOwn = 6.5 * sideCount + 1.5 + 14;
  const widthLimit = `min(calc((100vw - ${fixedTop}rem) / ${2.25 * (sideCount + topCols)}), calc((100vw - ${fixedOwn}rem) / ${2.25 * (sideCount + 1)}))`;
  // Once the game is over, the result panel is measured so the hands get exactly what is left.
  const centerRef = useRef<HTMLDivElement>(null);
  const [centerHeight, setCenterHeight] = useState(320);
  useEffect(() => {
    const el = centerRef.current;
    if (!gameEnded || !el || typeof ResizeObserver === "undefined") return;
    const update = () => {
      const h = Math.ceil(el.getBoundingClientRect().height);
      if (h > 0) setCenterHeight(h);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [gameEnded]);
  const headerRem = wideTable ? 0 : 1.75; // narrow screens have the slim Leave-room strip
  const nameRowRem = stackedTop ? 3.25 : 0; // name plate above each top-row hand
  const heightLimit = gameEnded
    ? // two hands (2.8w + paddings each) + measured result panel + board padding/gaps
      `calc((100dvh - ${centerHeight}px - ${2 * (2 + nameRowRem) + 2.5 + headerRem}rem) / 5.6)`
    : `calc((100dvh - ${10 + 2 * nameRowRem + headerRem}rem) / 7)`;
  const cardWidth = `clamp(1rem, min(${heightLimit}, ${widthLimit}), 6rem)`;

  // Side seat: narrow vertical panel, upright 2x2 hand, name plate rotated and
  // placed on the edge facing the table.
  const renderSideZone = (
    opp: (typeof opponents)[number],
    side: "left" | "right"
  ) => {
    const isTheirTurn =
      gameState?.players[gameState.currentPlayerIndex]?.id === opp.id;

    return (
      <div
        key={opp.id}
        className={`transition-all duration-300 min-w-0 min-h-0 rounded-2xl p-2 overflow-hidden flex items-center justify-center gap-2 ${
          side === "right" ? "flex-row-reverse" : ""
        } ${isTheirTurn ? "border border-primary" : "border border-white/10"}`}
        style={{
          gridRow: "1 / -1",
          gridColumn: side === "left" ? 1 : 3,
          ...(isTheirTurn
            ? {
                backgroundColor: "rgba(245, 158, 11, 0.10)",
                boxShadow:
                  side === "left"
                    ? "inset -2px 0 0 0 var(--primary), inset -24px 0 32px -24px rgba(245, 158, 11, 0.25)"
                    : "inset 2px 0 0 0 var(--primary), inset 24px 0 32px -24px rgba(245, 158, 11, 0.25)",
              }
            : { backgroundColor: "rgba(0, 0, 0, 0.28)" }),
        }}
      >
        <div className="min-w-0">
          {opp.hand.length > 0 && (
            <HandGrid
              cards={opp.hand}
              playerId={opp.id}
              isCurrentPlayer={false}
              isPlayerTurn={false}
              revealAll={gameEnded}
            />
          )}
        </div>
        <div className="shrink-0">
          <PlayerInfo
            name={opp.name}
            isHost={opp.isHost || false}
            isCurrentTurn={isTheirTurn}
            isCurrentPlayer={false}
            vertical={side === "left" ? "down" : "up"}
          />
        </div>
      </div>
    );
  };

  // Top row panels: one per top-seat opponent, side by side.
  const renderOpponentZone = (opp: (typeof opponents)[number]) => {
    const isTheirTurn =
      gameState?.players[gameState.currentPlayerIndex]?.id === opp.id;
    const stacked = topOpponents.length > 1;

    return (
      <div
        key={opp.id}
        className={`transition-all duration-300 min-w-0 ${
          isTheirTurn ? "border border-primary" : "border border-white/10"
        } rounded-2xl p-2 md:p-3 overflow-hidden`}
        style={
          isTheirTurn
            ? {
                backgroundColor: "rgba(245, 158, 11, 0.10)",
                boxShadow:
                  "inset 0 -2px 0 0 var(--primary), inset 0 -24px 32px -24px rgba(245, 158, 11, 0.25)",
              }
            : { backgroundColor: "rgba(0, 0, 0, 0.28)" }
        }
      >
        <div
          className={
            stacked
              ? "flex flex-col items-center gap-2"
              : "max-w-4xl mx-auto flex items-start gap-3 md:gap-4"
          }
        >
          <div className="shrink-0 max-w-full md:max-w-[10rem]">
            <PlayerInfo
              name={opp.name}
              isHost={opp.isHost || false}
              isCurrentTurn={isTheirTurn}
              isCurrentPlayer={false}
            />
          </div>
          <div className={stacked ? "w-full min-w-0" : "flex-1 min-w-0"}>
            {opp.hand.length > 0 && (
              <HandGrid
                cards={opp.hand}
                playerId={opp.id}
                isCurrentPlayer={false}
                isPlayerTurn={false}
                revealAll={gameEnded}
              />
            )}
          </div>
        </div>
      </div>
    );
  };

  const renderMyHand = () => {
    if (!myHand.length) return null;

    // Return our HandGrid component for player cards
    return (
      <HandGrid
        cards={myHand}
        playerId={myPlayer?.id || ""}
        isCurrentPlayer={true}
        isPlayerTurn={isPlayerTurn}
        isDeclarationMode={showDeclareModal}
        onConfirmDeclaration={handleConfirmDeclare}
        onCancelDeclaration={() => setShowDeclareModal(false)}
        revealAll={gameEnded}
      />
    );
  };


  if (!gameStarted) {
    return (
      <div className="min-h-screen p-6 text-white" style={{ backgroundColor: "var(--page-background)" }}>
        <div className="max-w-4xl mx-auto">
          <div className="flex justify-between items-center mb-6">
            <div>
              <h1 className="text-3xl font-bold">Room: {initialRoomId}</h1>
              <h2 className="text-lg">You: {initialPlayerName}</h2>
              <div className="text-sm text-on-surface-variant mt-1">
                Playing as:{" "}
                {currentPlayerId === "player1" ? "Player 1" : "Player 2"}
              </div>
            </div>
            <div>
              {isHost &&
                gameState?.players &&
                gameState.players.length >= 2 && (
                  <button
                    onClick={handleStartGame}
                    className="px-6 py-3 bg-success-strong rounded-lg hover:bg-success-strong-hover font-semibold"
                  >
                    Start Game
                  </button>
                )}
              {!isHost && (
                <div className="text-on-surface-variant text-sm">
                  Waiting for host to start...
                </div>
              )}
              {gameState?.players && gameState.players.length < 2 && (
                <div className="text-warning text-sm">
                  Need at least 2 players to start
                </div>
              )}
            </div>
          </div>

          <div className="p-6 rounded-lg text-center border border-outline" style={{ backgroundColor: "var(--page-background)" }}>
            <h2 className="text-xl font-bold mb-2">
              {isHost
                ? "You are the host! Click 'Start Game' when ready!"
                : "Waiting for host to start the game..."}
            </h2>
            <p className="text-on-surface mb-4">
              Players: {gameState?.players.length || 0}/8
            </p>

            {/* Host indicator */}
            {gameState?.players && gameState.players.length > 0 && (
              <div className="mb-4">
                <p className="text-sm text-warning">
                  Host:{" "}
                  {gameState.players.find((p) => p.isHost)?.name || "Unknown"}
                </p>
              </div>
            )}

            {gameState?.players && gameState.players.length > 0 && (
              <div className="mt-4">
                <h3 className="font-semibold mb-3">Players in Room:</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-w-md mx-auto">
                  {gameState.players.map((player) => (
                    <div
                      key={player.id}
                      className={`p-3 rounded-lg border ${player.id === currentSocketId ? "border-info-strong" : "border-outline"}`}
                      style={{ backgroundColor: "var(--page-background)" }}
                    >
                      <div className="flex items-center justify-center gap-2">
                        <div className="w-8 h-8 bg-surface-container rounded-full flex items-center justify-center">
                          {player.name.charAt(0).toUpperCase()}
                        </div>
                        <span
                          className={`font-medium ${
                            player.isHost ? "text-warning" : "text-white"
                          }`}
                        >
                          {player.name}
                          {player.isHost && " 👑"}
                          {player.id === currentSocketId && " (You)"}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Instructions for 2-player mode */}
            <div className="mt-6 p-4 rounded-lg border border-outline" style={{ backgroundColor: "var(--page-background)" }}>
              <h3 className="text-sm font-bold text-info mb-2">
                2-Player Mode Instructions
              </h3>
              <div className="text-xs text-info space-y-1">
                <div>
                  • Use the player switcher (top right) to alternate between
                  players
                </div>
                <div>
                  • Both players join the same room with different names
                </div>
                <div>
                  • Switch perspectives when it's the other player's turn
                </div>
                <div>
                  • Current player:{" "}
                  <span className="font-bold">
                    {currentPlayerId === "player1" ? "Player 1" : "Player 2"}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Debug logging for game end state
  console.log(`[${currentPlayerId}] GameBoard render - gameState:`, gameState);
  console.log(`[${currentPlayerId}] GameBoard render - gameStatus:`, gameState?.gameStatus);
  console.log(`[${currentPlayerId}] GameBoard render - gameEnded:`, gameEnded);
  
  return (
    <div
      className="min-h-screen text-white"
      style={{
        background: "radial-gradient(ellipse at center, var(--table) 0%, var(--table-edge) 100%)",
        display: "grid",
        gridTemplateRows: wideTable ? "minmax(0, 1fr)" : "1.75rem minmax(0, 1fr)",
        gridTemplateColumns: "1fr",
        height: "100dvh",
        ["--card-w" as string]: cardWidth,
      }}
    >
      {/* Narrow screens: a slim strip of its own so the button never covers a card */}
      {!wideTable && <div aria-hidden="true" />}
      {/* Leave room: clears the saved session so a reload won't rejoin */}
      {onLeave && (
        <button
          type="button"
          onClick={() => {
            if (window.confirm("Leave this room? You can rejoin with the same room ID.")) onLeave();
          }}
          className="fixed top-1 right-2 z-40 rounded-full border border-outline px-3 py-0.5 text-xs bg-surface-container-high text-on-surface hover:bg-surface-container-highest"
        >
          Leave room
        </button>
      )}

      {/* Top Header Bar */}
      {/* <div className="bg-surface-container border-b border-outline px-4 py-2 flex justify-between items-center">
        <div>
          <h4 className="text-lg font-bold">Room: {initialRoomId}</h4>
          <div className="text-xs text-on-surface-variant">
            Round {gameState?.roundNumber || 1}
          </div>
        </div>
        <div className="text-right">
          <p className="text-sm font-semibold">
            {isPlayerTurn ? (
              <span className="text-success-fg animate-soft-pulse">🟢 Your Turn</span>
            ) : (
              <span className="text-on-surface-variant">
                ⏳ {gameState?.players[gameState.currentPlayerIndex]?.name || "Unknown"}'s Turn
              </span>
            )}
          </p>
        </div>
      </div> */}

      {/* Main Game Board - Split Screen Layout */}
      <div className="grid gap-2 p-2 md:p-3 overflow-hidden min-h-0 h-full"
           style={{
             gridTemplateRows: "minmax(0, 1fr) auto minmax(0, 1fr)",
             gridTemplateColumns: `${leftOpponent ? sideColumn + " " : ""}minmax(0, 1fr)${rightOpponent ? " " + sideColumn : ""}`,
           }}>
        {/* SIDE SEATS (3rd player left, 4th player right) */}
        {leftOpponent && renderSideZone(leftOpponent, "left")}
        {rightOpponent && renderSideZone(rightOpponent, "right")}

        {/* TOP SEAT(S) */}
        {topOpponents.length > 0 ? (
          <div
            className="grid gap-2 min-h-0 overflow-hidden"
            style={{
              gridRow: 1,
              gridColumn: leftOpponent ? 2 : 1,
              gridTemplateColumns: `repeat(${topOpponents.length}, minmax(${
                "0"
              }, 1fr))`,
            }}
          >
            {topOpponents.map((opp) => renderOpponentZone(opp))}
          </div>
        ) : (
          <div
            className="rounded-2xl border border-white/10 p-3 flex flex-col items-center justify-center text-on-surface-variant"
            style={{ backgroundColor: "rgba(0, 0, 0, 0.28)", gridRow: 1, gridColumn: 1 }}
          >
            <div className="text-lg mb-2">Waiting for another player...</div>
            <div className="text-sm">Share room ID: {initialRoomId}</div>
          </div>
        )}

        {/* CENTER ZONE */}
        <div ref={centerRef} className="px-3 py-1" style={{ gridRow: 2, gridColumn: leftOpponent ? 2 : 1 }}>
          <div className="max-w-4xl mx-auto">
            {gameEnded ? (
              <GameEndScreen onPlayAgain={handlePlayAgain} onReturnToLobby={handleReturnToLobby} />
            ) : (
            <div className="grid grid-cols-3 gap-4 items-center">
              {/* Deck */}
              <div className="flex flex-col items-center relative">
                <h3 className="text-sm font-semibold mb-1 text-on-surface w-full text-center">Deck</h3>
                <div className="relative flex items-center justify-center w-full">
                  <Deck
                    cardsRemaining={deckSize}
                    onDeckClick={
                      isPlayerTurn && 
                      !drawnCard && 
                      !myPlayer?.activePower
                        ? handleDrawCard
                        : undefined
                    }
                    drawnCard={drawnCard}
                    onDrawnCardSwipe={isPlayerTurn && canDiscardDrawnCard ? handleDiscardDrawnCard : undefined}
                    canDiscardDrawnCard={canDiscardDrawnCard}
                    isPlayerTurn={isPlayerTurn}
                  />
                </div>
                <div className="text-center mt-1 text-xs text-on-surface w-full">
                  {drawnCard ? (
                    selectedPower ? (
                      <span className="text-power">Power: {selectedPower} (activates when discarded)</span>
                    ) : null
                  ) : isPlayerTurn && !myPlayer?.activePower ? (
                    <span className="text-success-fg font-semibold">Click to draw</span>
                  ) : myPlayer?.activePower ? (
                    <span className="text-power">Resolve {myPlayer.activePower} power first</span>
                  ) : (
                    `${deckSize} cards`
                  )}
                </div>
              </div>

              {/* Power choice + turn actions (Declare) - middle, next to the deck */}
              <div className="flex flex-col items-center justify-center gap-3">
                {(() => {
                  const currentPlayer = gameState?.players.find((p) => p.id === myPlayer?.id);
                  const activePower = currentPlayer?.activePower;
                  const usingPower = currentPlayer?.usingPower;
                  if (!activePower || usingPower || !isPlayerTurn) return null;
                  return (
                    <div className="p-3 rounded-lg border border-power-strong text-center" style={{ backgroundColor: "var(--page-background)" }}>
                      <div className="text-xs text-power mb-2">Power Available</div>
                      <div className="flex flex-col sm:flex-row gap-2 justify-center">
                        <button
                          onClick={() => handleActivatePower(activePower)}
                          className="px-4 py-2.5 bg-success-strong hover:bg-success-strong-hover text-white font-semibold rounded-lg text-sm whitespace-nowrap"
                        >
                          ⚡ Use {activePower} Power
                        </button>
                        <button
                          onClick={() => handleSkipPower(activePower)}
                          className="px-4 py-2.5 bg-surface-container-highest hover:bg-surface-container-high text-white font-medium rounded-lg text-sm"
                        >
                          ❌ Skip
                        </button>
                      </div>
                    </div>
                  );
                })()}
                <div className="w-full max-w-xs">
                  <ActionPanel
                    isPlayerTurn={isPlayerTurn}
                    onDeclare={handleDeclare}
                    drawnCard={drawnCard}
                  />
                </div>
              </div>

              {/* Discard Pile */}
              <div className="flex flex-col items-center relative">
                <h3 className="text-sm font-semibold mb-1 text-on-surface w-full text-center">Discard</h3>
                <div 
                  className="relative flex items-center justify-center w-full"
                  onClick={
                    drawnCard && isPlayerTurn
                      ? handleDiscardDrawnCard
                      : undefined
                  }
                >
                  <DiscardPile
                    topCard={topDiscardCard}
                    count={gameState?.discardPile.length || 0}
                    onDiscardClick={
                      drawnCard && isPlayerTurn
                        ? handleDiscardDrawnCard
                        : undefined
                    }
                  />
                </div>
                <div className="text-center mt-1 text-xs text-on-surface w-full">
                  {/* {drawnCard && isPlayerTurn ? (
                    <span className="text-success-fg font-semibold">
                      Click to discard
                    </span>
                  ) : null} */}
                  {topDiscardCard ? (
                    `Top: ${topDiscardCard.rank}${
                      topDiscardCard.suit === "hearts"
                        ? "♥"
                        : topDiscardCard.suit === "diamonds"
                        ? "♦"
                        : topDiscardCard.suit === "clubs"
                        ? "♣"
                        : "♠"
                    }`
                  ) : (
                    "Empty"
                  )}
                </div>
              </div>
            </div>
            )}

          </div>
        </div>

        {/* PLAYER ZONE (Bottom) */}
        <div
          className={`transition-all duration-300 ${
            isPlayerTurn
              ? "border border-primary"
              : "border border-white/10"
          } rounded-2xl p-2 md:p-3 overflow-hidden`}
          style={{
            gridRow: 3,
            gridColumn: leftOpponent ? 2 : 1,
            ...(isPlayerTurn
              ? {
                  backgroundColor: "rgba(245, 158, 11, 0.10)",
                  boxShadow: "inset 0 2px 0 0 var(--primary), inset 0 24px 32px -24px rgba(245, 158, 11, 0.25)",
                }
              : { backgroundColor: "rgba(0, 0, 0, 0.28)" }),
          }}
        >
          <div className="max-w-4xl mx-auto h-full flex flex-col">
            <div className="flex items-start gap-3 md:gap-4">
              <div className="shrink-0 max-w-[6.5rem] md:max-w-[10rem]">
                <PlayerInfo
                  name={myPlayer?.name || initialPlayerName}
                  isHost={isHost}
                  isCurrentTurn={isPlayerTurn}
                  isCurrentPlayer={true}
                />
              </div>
              <div className="flex-1 min-w-0">{renderMyHand()}</div>
            </div>

            {/* Special Power Instructions */}
            {powerInstructions && (
              <div className="mt-4 p-3 rounded-lg border border-power-strong" style={{ backgroundColor: "var(--page-background)" }}>
                <h3 className="text-sm font-bold text-center mb-1 text-power">
                  Special Power Active
                </h3>
                <p className="text-center text-xs text-power">{powerInstructions}</p>
              </div>
            )}

          </div>
        </div>
      </div>
    </div>
  );
};
