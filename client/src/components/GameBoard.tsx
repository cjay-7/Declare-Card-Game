// client/src/components/GameBoard.tsx - the game table
//
// Layout (plan R3): the board is a CSS grid whose tracks are fr or fixed chrome,
// never sized by the cards. Each seat zone MEASURES its hand slot
// (useFitCardWidth) and writes the solved card width as --card-w on it, so no
// card is clipped and nothing scrolls. Seating comes from seatPlan(); chrome is
// dropped rung by rung by tableLadder() as the viewport runs out of room.
import React, { useCallback, useEffect, useRef, useState } from "react";
import socket from "../socket";
import { useGameContext } from "../contexts/GameContext";
import Deck from "./Deck";
import DiscardPile from "./DiscardPile";
import { powerColorKey, type PowerColorKey } from "../utils/powerColors";
import { getActiveCardCount } from "../utils/gameLogic";
import GameEndScreen from "./GameEndScreen";
import HandGrid from "./HandGrid";
import PlayerInfo from "./PlayerInfo";
import DeclareButton from "./DeclareButton";
import PowerPanel, { type PowerKind } from "./PowerPanel";
import TurnBanner from "./TurnBanner";
import YouLabel from "./YouLabel";
import Wordmark from "./Wordmark";
import { Icon, type IconName } from "./Icon";
import { CARD_ASPECT, seatModeForWidth, seatPlan, useFitCardWidth } from "../layout";
import {
  LADDER,
  pileCardWidth,
  tableGeometry,
  tableLadder,
  type DeclareSize,
  type Ladder,
} from "../layout/tableLadder";
import "../table.css";

interface GameBoardProps {
  initialRoomId: string;
  initialPlayerName: string;
  onLeave?: () => void;
}

/** Gap between the cards of a hand, as a fraction of the card width (table.css: .hand-grid). */
const HAND_GAP_RATIO = 0.12;
/** Gap between the two piles, as a fraction of the card width (table.css: .table-piles). */
const PILE_GAP_RATIO = 0.14;
/** Height of a pile caption incl. its margin (table.css: .pile-caption) plus the glow padding. */
const PILE_CHROME_H = 20 + 8;
/** Horizontal glow padding of the piles row (table.css: .table-piles padding). */
const PILE_CHROME_W = 8;

const HAND_FIT = { cols: 2, rows: 2, gapRatio: HAND_GAP_RATIO, fixedW: 0, fixedH: 0, aspect: CARD_ASPECT };

type GamePlayer = NonNullable<ReturnType<typeof useGameContext>["gameState"]>["players"][number];

/** Viewport size; phone-sized when there is no window (SSR, tests without layout). */
function useViewport(): { w: number; h: number } {
  const read = () =>
    typeof window === "undefined"
      ? { w: 390, h: 844 }
      : { w: window.innerWidth || 390, h: window.innerHeight || 844 };
  const [vp, setVp] = useState(read);
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onResize = () => setVp(read());
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return vp;
}

/** An opponent's zone: measured hand slot plus a NamePlate. */
const SeatZone: React.FC<{
  player: GamePlayer;
  isTheirTurn: boolean;
  revealAll: boolean;
  area?: string;
  plateBeside?: boolean;
  /** Shared opponent card width; the zone's own fit is used until it is known. */
  cardW: number | null;
  onFit: (id: string, width: number | null) => void;
}> = ({ player, isTheirTurn, revealAll, area, plateBeside, cardW, onFit }) => {
  const slotRef = useRef<HTMLDivElement>(null);
  const fit = useFitCardWidth(slotRef, HAND_FIT);
  const measured = fit.box ? fit.width : null;
  useEffect(() => {
    onFit(player.id, measured);
  }, [player.id, measured, onFit]);
  useEffect(() => () => onFit(player.id, null), [player.id, onFit]);
  const width = cardW !== null ? Math.min(cardW, fit.width) : fit.width;

  return (
    <div
      className="seat-zone rounded-2xl overflow-hidden"
      data-active={isTheirTurn ? "true" : undefined}
      data-plate={plateBeside ? "side" : undefined}
      style={area ? { gridArea: area } : undefined}
    >
      <div
        ref={slotRef}
        className="seat-zone__hand"
        style={{ ["--card-w" as string]: `${width}px` }}
      >
        {player.hand.length > 0 && (
          <HandGrid
            cards={player.hand}
            playerId={player.id}
            isCurrentPlayer={false}
            isPlayerTurn={false}
            revealAll={revealAll}
            label={`${player.name}'s cards`}
          />
        )}
      </div>
      <PlayerInfo
        name={player.name}
        playerId={player.id}
        isHost={player.isHost || false}
        isCurrentTurn={isTheirTurn}
        isCurrentPlayer={false}
      />
    </div>
  );
};

/** The local player's row: YOU label, hand, Declare (in this DOM order). */
const OwnZone: React.FC<{
  isActive: boolean;
  cardCount: number;
  youCompact: boolean;
  declareSize: DeclareSize;
  showDeclare: boolean;
  canDeclare: boolean;
  onDeclare: () => void;
  onFit: (width: number | null) => void;
  children: React.ReactNode;
}> = ({ isActive, cardCount, youCompact, declareSize, showDeclare, canDeclare, onDeclare, onFit, children }) => {
  const slotRef = useRef<HTMLDivElement>(null);
  const fit = useFitCardWidth(slotRef, HAND_FIT);
  const measured = fit.box ? fit.width : null;
  useEffect(() => onFit(measured), [measured, onFit]);
  return (
    <div
      className="seat-zone seat-zone--own rounded-2xl overflow-hidden"
      data-active={isActive ? "true" : undefined}
      style={{ gridArea: "own" }}
    >
      <YouLabel cardCount={cardCount} compact={youCompact} />
      <div ref={slotRef} className="seat-zone__hand" style={{ ["--card-w" as string]: `${fit.width}px` }}>
        {children}
      </div>
      {showDeclare && <DeclareButton onDeclare={onDeclare} disabled={!canDeclare} size={declareSize} />}
    </div>
  );
};

/** Draw pile + discard pile, sized to the centre cell and capped by the hand cards (ladder rung 8). */
const TablePiles: React.FC<{
  handW: number | null;
  showCaptions: boolean;
  children: React.ReactNode;
}> = ({ handW, showCaptions, children }) => {
  const ref = useRef<HTMLDivElement>(null);
  const fit = useFitCardWidth(ref, {
    cols: 2,
    rows: 1,
    gapRatio: PILE_GAP_RATIO,
    fixedW: PILE_CHROME_W,
    fixedH: showCaptions ? PILE_CHROME_H : 8,
    aspect: CARD_ASPECT,
  });
  const width = pileCardWidth(fit.width, handW);
  return (
    <div ref={ref} className="table-piles" style={{ ["--card-w" as string]: `${width}px` }}>
      {children}
    </div>
  );
};

const RANK_WORD: Record<string, string> = { A: "an Ace", "8": "an 8", J: "a Jack", Q: "a Queen", K: "a King" };
const POWER_ICON: Record<PowerColorKey, IconName> = {
  plain: "arrow-right",
  peek: "eye",
  spy: "target",
  skip: "skip",
  blind: "swap",
  seen: "eye",
  zero: "check",
};

interface ChipModel {
  text: string;
  power: PowerColorKey;
  icon: IconName;
}

/** One-line event text from the existing lastAction state (no new state). */
function eventChip(
  lastAction: { type: string; playerId: string; message?: string } | null | undefined,
  players: GamePlayer[],
  myId: string | undefined,
  topDiscard: { rank: string; suit: string } | null
): ChipModel | null {
  if (!lastAction) return null;
  const who =
    lastAction.playerId === myId
      ? "You"
      : players.find((p) => p.id === lastAction.playerId)?.name ?? "Someone";
  switch (lastAction.type) {
    case "draw":
      return { text: `${who} drew a card`, power: "plain", icon: "play" };
    case "replace":
    case "replace-with-drawn":
      return { text: `${who} swapped in the drawn card`, power: "plain", icon: "swap" };
    case "discard":
    case "discard-drawn": {
      if (!topDiscard) return { text: `${who} discarded`, power: "plain", icon: "arrow-right" };
      const power = powerColorKey(topDiscard.rank, topDiscard.suit);
      const card = RANK_WORD[topDiscard.rank] ?? `a ${topDiscard.rank}`;
      return { text: `${who} discarded ${card}`, power, icon: POWER_ICON[power] };
    }
    case "elimination":
      return lastAction.message?.startsWith("Invalid")
        ? { text: `${who} missed an elimination`, power: "skip", icon: "warning" }
        : { text: `${who} eliminated a card`, power: "plain", icon: "cross" };
    case "elimination-transfer":
      return lastAction.message
        ? { text: lastAction.message, power: "plain", icon: "swap" }
        : null;
    case "declare":
      return { text: `${who} declared`, power: "plain", icon: "bolt" };
    default:
      return null;
  }
}

const Chip: React.FC<ChipModel & { event?: boolean }> = ({ text, power, icon, event }) => (
  <span className="table-chip" data-power={power} data-event-chip={event ? "true" : undefined}>
    <Icon name={icon} size={14} />
    <span className="table-chip__text">{text}</span>
  </span>
);

/** Top bar menu: a 44px button; its menu holds Leave room (same confirm as the old pill). */
const TableMenu: React.FC<{ onLeave: () => void }> = ({ onLeave }) => {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const firstItemRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    firstItemRef.current?.focus();
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("touchstart", onDown);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("touchstart", onDown);
    };
  }, [open]);

  const close = () => {
    setOpen(false);
    btnRef.current?.focus();
  };

  return (
    <div className="table-menu" ref={wrapRef}>
      <button
        ref={btnRef}
        type="button"
        className="table-menu__btn"
        aria-label="Menu"
        aria-haspopup="menu"
        aria-expanded={open ? "true" : "false"}
        onClick={() => setOpen((o) => !o)}
      >
        <Icon name="menu" size={22} />
      </button>
      {open && (
        <div
          role="menu"
          aria-label="Game menu"
          className="table-menu__list"
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              close();
            }
          }}
        >
          <button
            ref={firstItemRef}
            type="button"
            role="menuitem"
            className="table-menu__item"
            onClick={() => {
              setOpen(false);
              // Leave room: clears the saved session so a reload won't rejoin
              if (window.confirm("Leave this room? You can rejoin with the same room ID.")) onLeave();
            }}
          >
            <Icon name="logout" size={18} />
            Leave room
          </button>
        </div>
      )}
    </div>
  );
};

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
    lastAction,
    swapSelections,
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

  // Every player that's not the current player, in turn order after me
  const allPlayers = gameState?.players || [];
  const myIndex = allPlayers.findIndex((p) => p.id === myPlayer?.id);
  const opponents =
    myIndex >= 0
      ? [...allPlayers.slice(myIndex + 1), ...allPlayers.slice(0, myIndex)]
      : allPlayers.filter((p) => p.id !== myPlayer?.id);

  // ---- Layout inputs: viewport -> seat mode, geometry and ladder rungs ----
  const viewport = useViewport();
  const playerCount = opponents.length + 1;
  const ladder: Ladder = tableLadder({ width: viewport.w, height: viewport.h, players: playerCount });
  const geometry = tableGeometry(viewport.w, viewport.h);
  // Game over on a portrait phone: the result panel needs the full width, so everyone sits on top.
  // (Landscape keeps the side seats: the panel is no shorter when wider, and the sides use spare width.)
  const seatMode = gameEnded && geometry === "portrait" ? "tiny" : seatModeForWidth(viewport.w);
  const plan = seatPlan(playerCount, seatMode);
  const topOpponents = plan.top.map((i) => opponents[i]).filter(Boolean);
  const leftOpponent = plan.left.length ? opponents[plan.left[0]] ?? null : null;
  const rightOpponent = plan.right.length ? opponents[plan.right[0]] ?? null : null;
  // Game over: never wrap (the result panel already takes the height a second row would need).
  const wrapTop = ladder.wrapTop && !gameEnded && topOpponents.length > 2;
  const topRows = wrapTop ? 2 : 1;
  const topCols = Math.max(1, Math.ceil(topOpponents.length / topRows));
  // Name plate beside the hand (not above it) when a top zone is wide and short: a lone top seat,
  // or game over with room per zone, so the short top row spends its height on cards.
  const plateBesideTop =
    topOpponents.length === 1 ||
    (gameEnded && viewport.w / Math.max(1, topCols) >= LADDER.ENDED_PLATE_BESIDE_MIN_ZONE_W);
  const layout = leftOpponent
    ? geometry === "landscape"
      ? "landscape-sides"
      : "portrait-sides"
    : "stack";

  // ---- Measured card widths: every opponent shares the smallest fit; the own hand has its own ----
  const [oppFits, setOppFits] = useState<Record<string, number>>({});
  const onOppFit = useCallback((id: string, width: number | null) => {
    setOppFits((prev) => {
      if (width === null) {
        if (!(id in prev)) return prev;
        const next = { ...prev };
        delete next[id];
        return next;
      }
      return prev[id] === width ? prev : { ...prev, [id]: width };
    });
  }, []);
  const measuredOpp = opponents.map((o) => oppFits[o.id]).filter((w): w is number => w !== undefined);
  const oppCardW = measuredOpp.length ? Math.min(...measuredOpp) : null;
  const [ownCardW, setOwnCardW] = useState<number | null>(null);

  // ---- Turn state ----
  const turnPlayerId = gameState?.players[gameState.currentPlayerIndex]?.id;
  const activePower = myPlayer?.activePower;
  const usingPower = myPlayer?.usingPower;
  // The draw gate stays here: my turn, nothing drawn yet, no power waiting.
  const canDraw = isPlayerTurn && !drawnCard && !activePower;
  const activeCardCount = myPlayer ? getActiveCardCount(myPlayer) : 0;
  const canDeclare =
    isPlayerTurn && !drawnCard && !(activePower && usingPower) && activeCardCount > 0;
  const powerAvailable = !gameEnded && isPlayerTurn && !!activePower && !usingPower;
  const powerKind = activePower ? powerColorKey(activePower) : "plain";

  // Hint for the step in progress (drawn card / power in use), shown in the banner line.
  const hint: ChipModel | null = gameEnded
    ? null
    : activePower && usingPower && isPlayerTurn
      ? {
          // The context's instructions already carry the Q/K "n/2 selected" count.
          text:
            powerInstructions ||
            `Use your ${activePower} power` +
              (["Q", "K"].includes(activePower) ? ` (${swapSelections.length}/2)` : ""),
          power: powerKind,
          icon: POWER_ICON[powerKind],
        }
      : drawnCard && isPlayerTurn
        ? {
            text: "Tap a hand card to swap, or tap the discard pile",
            power: selectedPower ? powerColorKey(selectedPower) : "plain",
            icon: "swap",
          }
        : null;
  const event = gameEnded
    ? null
    : eventChip(lastAction, allPlayers, myPlayer?.id, topDiscardCard);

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
        label="Your cards"
      />
    );
  };

  const renderSeat = (opp: GamePlayer, area?: string, plateBeside = false) => (
    <SeatZone
      key={opp.id}
      player={opp}
      isTheirTurn={!gameEnded && turnPlayerId === opp.id}
      revealAll={gameEnded}
      area={area}
      plateBeside={plateBeside}
      cardW={oppCardW}
      onFit={onOppFit}
    />
  );

  if (!gameStarted) {
    return (
      <div className="min-h-screen p-6 text-on-surface" style={{ backgroundColor: "var(--page-background)" }}>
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
                            player.isHost ? "text-warning" : "text-on-surface"
                          }`}
                        >
                          {player.name}
                          {player.isHost && (
                            <>
                              {" "}
                              <Icon name="crown" size={14} title="Host" />
                            </>
                          )}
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

  const discardTarget = drawnCard && isPlayerTurn ? handleDiscardDrawnCard : undefined;

  return (
    <div className="table-root">
      {/* Top bar: wordmark, room code, menu (Leave room lives in the menu) */}
      <header className="table-topbar">
        <Wordmark size="sm" showMark={false} />
        <div className="table-topbar__right">
          <span className="table-topbar__room">Room {initialRoomId}</span>
          {onLeave && <TableMenu onLeave={onLeave} />}
        </div>
      </header>

      <div
        className="table-board"
        data-layout={layout}
        data-sides={leftOpponent ? (rightOpponent ? "both" : "left") : undefined}
        data-wrap={wrapTop ? "true" : undefined}
        data-ended={gameEnded ? "true" : undefined}
      >
        {/* SIDE SEATS */}
        {leftOpponent && renderSeat(leftOpponent, "left")}
        {rightOpponent && renderSeat(rightOpponent, "right")}

        {/* TOP SEAT(S) */}
        {topOpponents.length > 0 ? (
          <div
            className="table-top"
            style={{
              ["--top-cols" as string]: topCols,
              ["--top-rows" as string]: topRows,
            }}
          >
            {topOpponents.map((opp) => renderSeat(opp, undefined, plateBesideTop))}
          </div>
        ) : (
          <div className="table-waiting">
            <div className="text-lg">Waiting for another player...</div>
            <div className="text-sm">Share room ID: {initialRoomId}</div>
          </div>
        )}

        {/* CENTRE: piles, or the result panel once the round is over */}
        {gameEnded ? (
          <div className="table-center table-center--ended">
            <div className="table-center__end">
              <GameEndScreen onPlayAgain={handlePlayAgain} onReturnToLobby={handleReturnToLobby} />
            </div>
          </div>
        ) : (
          <div className="table-center">
            <TablePiles
              handW={oppCardW ?? ownCardW}
              showCaptions={ladder.showDrawCaption || ladder.showDiscardLabel}
            >
              <Deck
                cardsRemaining={deckSize}
                onDeckClick={canDraw ? handleDrawCard : undefined}
                canDraw={canDraw}
                showCaption={ladder.showDrawCaption}
                drawnCard={drawnCard}
                onDrawnCardSwipe={isPlayerTurn && canDiscardDrawnCard ? handleDiscardDrawnCard : undefined}
                canDiscardDrawnCard={canDiscardDrawnCard}
                isPlayerTurn={isPlayerTurn}
              />
              <DiscardPile
                topCard={topDiscardCard}
                count={gameState?.discardPile.length || 0}
                onDiscardClick={discardTarget}
                showLabel={ladder.showDiscardLabel}
              />
            </TablePiles>
          </div>
        )}

        {/* STATUS: YOUR TURN / step hint, event chip, and the power-available panel */}
        {!gameEnded && (
          <div className="table-status" data-banner={ladder.banner}>
            {ladder.banner !== "none" && (
              <div className="table-status__line">
                {hint ? <Chip {...hint} /> : <TurnBanner isMyTurn={isPlayerTurn} />}
              </div>
            )}
            {ladder.showChip && (
              <div className="table-status__chipline">{event && <Chip {...event} event />}</div>
            )}
            {powerAvailable && activePower && (
              <div className="table-status__power">
                <PowerPanel
                  power={(powerKind === "plain" ? "seen" : powerKind) as PowerKind}
                  rank={activePower}
                  onUse={() => handleActivatePower(activePower)}
                  onSkip={() => handleSkipPower(activePower)}
                />
              </div>
            )}
          </div>
        )}

        {/* OWN ROW: YOU, hand, Declare */}
        <OwnZone
          isActive={!gameEnded && isPlayerTurn}
          cardCount={activeCardCount}
          youCompact={ladder.youCompact}
          declareSize={ladder.declareSize}
          showDeclare={!gameEnded}
          canDeclare={canDeclare}
          onDeclare={handleDeclare}
          onFit={setOwnCardW}
        >
          {renderMyHand()}
        </OwnZone>
      </div>
    </div>
  );
};
