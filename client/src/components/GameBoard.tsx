// client/src/components/GameBoard.tsx - the game table
//
// Layout (design handoff v2): the board is measured (ResizeObserver, window size as the
// fallback) and handed to layoutTable(width, height, players) on every resize. Players sit
// on a circle with you at the bottom: each opponent block is absolutely positioned at its
// seat centre, the draw + discard piles at deck.cx/cy, your panel at `zone`. There are no
// breakpoints and no zone grid; the formula picks the largest card that fits.
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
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
import { useRoundResults } from "../utils/useRoundResults";
import { Icon, type IconName } from "./Icon";
import {
  blockSize,
  deckBlockSize,
  freeSpan,
  layoutTableAnyCount,
  type Rect,
  type TableLayout,
} from "../utils/tableLayout";
import "../table.css";

interface GameBoardProps {
  initialRoomId: string;
  initialPlayerName: string;
  onLeave?: () => void;
  /** Opens the How to play modal (the floating help button is hidden on the table). */
  onHelp?: () => void;
}

type GamePlayer = NonNullable<ReturnType<typeof useGameContext>["gameState"]>["players"][number];

/** Gap between the cards of an opponent's hand and of yours (tableLayout: blockSize / zoneRect). */
const SEAT_HAND_GAP = 4;
const OWN_HAND_GAP = 8;
/** Round over: hands are display only, so the card floor may drop below the 40px tap size. */
const ENDED_MIN_CARD = 20;
/** Round over on tablets and desktops: results in a side panel this wide (at most 38% of the width). */
const END_PANEL_W = 440;

/** Size of the board element; the window size until it has been measured (tests, first paint). */
function useBoardSize(el: HTMLElement | null): { w: number; h: number } {
  const read = (): { w: number; h: number } => ({
    w: Math.floor(el?.clientWidth || (typeof window === "undefined" ? 0 : window.innerWidth) || 390),
    h: Math.floor(el?.clientHeight || (typeof window === "undefined" ? 0 : window.innerHeight) || 844),
  });
  const [size, setSize] = useState(read);
  useLayoutEffect(() => {
    const update = () =>
      setSize((prev) => {
        const next = read();
        return next.w === prev.w && next.h === prev.h ? prev : next;
      });
    update();
    window.addEventListener("resize", update);
    let ro: ResizeObserver | null = null;
    if (el && typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(update);
      ro.observe(el);
    }
    return () => {
      window.removeEventListener("resize", update);
      ro?.disconnect();
    };
    // read() only depends on el
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [el]);
  return size;
}

/** Height of an element (0 until measured). */
function useHeight(el: HTMLElement | null): number {
  const [h, setH] = useState(0);
  useLayoutEffect(() => {
    if (!el) {
      setH(0);
      return;
    }
    const update = () => setH(Math.ceil(el.getBoundingClientRect().height));
    update();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return h;
}

const px = (n: number) => `${Math.round(n * 100) / 100}px`;

/** An opponent's block: 2x2 hand (glow ring on their turn) and NamePlate, centred on its seat. */
const SeatBlock: React.FC<{
  player: GamePlayer;
  isTheirTurn: boolean;
  revealAll: boolean;
  rect: Rect;
  cardW: number;
}> = ({ player, isTheirTurn, revealAll, rect, cardW }) => {
  // Round over: the revealed hand's total goes on the plate ("Name · 23")
  const results = useRoundResults();
  const handTotal = revealAll ? results?.players.find((p) => p.id === player.id)?.roundScore : undefined;
  return (
  <div
    className="seat-block"
    data-seat-block=""
    data-active={isTheirTurn ? "true" : undefined}
    style={{
      left: px(rect.x),
      top: px(rect.y),
      width: px(rect.w),
      height: px(rect.h),
      ["--card-w" as string]: px(cardW),
      ["--hand-gap" as string]: `${SEAT_HAND_GAP}px`,
    }}
  >
    <div className="seat-block__hand">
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
      handTotal={handTotal}
    />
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
  seen: "crown",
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

/** The one-line instruction for the step in progress on my turn (power in use, or a drawn card). */
function stepHint(args: {
  activePower?: string | null;
  usingPower?: boolean;
  drawnCard?: unknown;
  selectedPower?: string | null;
  swapCount: number;
}): ChipModel | null {
  const { activePower, usingPower, drawnCard, selectedPower, swapCount } = args;
  if (activePower && usingPower) {
    const power = powerColorKey(activePower);
    const icon = POWER_ICON[power];
    switch (activePower) {
      case "7":
      case "8":
        return { text: "Tap one of your cards to peek at it", power, icon };
      case "9":
      case "10":
        return { text: "Tap another player's card to peek at it", power, icon };
      case "Q":
        return { text: `Tap two cards to swap them unseen (${swapCount}/2 selected)`, power, icon };
      case "K":
        return {
          // The server sends the King preview to the power holder only
          // (socket.emit king-power-preview), so the copy promises nothing
          // about other players seeing the cards.
          text: `Tap two cards: you see both, then choose to swap (${swapCount}/2 selected)`,
          power: "seen",
          icon,
        };
      default:
        return { text: `Use your ${activePower} power`, power, icon };
    }
  }
  if (drawnCard) {
    return {
      text: "Tap a hand card to swap, or tap the discard pile",
      power: selectedPower ? powerColorKey(selectedPower) : "plain",
      icon: "swap",
    };
  }
  return null;
}

const Chip: React.FC<ChipModel & { kind: "hint" | "event" | "turn" }> = ({ text, power, icon, kind }) => (
  <span
    className="table-chip"
    data-power={power}
    data-chip={kind}
    data-event-chip={kind === "event" ? "true" : undefined}
  >
    <Icon name={icon} size={14} />
    <span className="table-chip__text">{text}</span>
  </span>
);

/** Top bar menu: a 44px button; its menu holds Leave room (same confirm as the old pill). */
const TableMenu: React.FC<{ onLeave: () => void; onHelp?: () => void }> = ({ onLeave, onHelp }) => {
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
          {onHelp && (
            <button
              ref={firstItemRef}
              type="button"
              role="menuitem"
              className="table-menu__item"
              onClick={() => {
                setOpen(false);
                onHelp();
              }}
            >
              <Icon name="help" size={18} />
              How to play
            </button>
          )}
          <button
            ref={onHelp ? undefined : firstItemRef}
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
  onHelp,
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

  // ---- Turn state ----
  const turnPlayerId = gameState?.players[gameState.currentPlayerIndex]?.id;
  const turnOpponent = !gameEnded ? opponents.find((o) => o.id === turnPlayerId) ?? null : null;
  const activePower = myPlayer?.activePower;
  const usingPower = myPlayer?.usingPower;
  // The draw gate stays here: my turn, nothing drawn yet, no power waiting.
  const canDraw = isPlayerTurn && !drawnCard && !activePower;
  const activeCardCount = myPlayer ? getActiveCardCount(myPlayer) : 0;
  const canDeclare =
    isPlayerTurn && !drawnCard && !(activePower && usingPower) && activeCardCount > 0;
  const powerAvailable = !gameEnded && isPlayerTurn && !!activePower && !usingPower;
  const powerKind = activePower ? powerColorKey(activePower) : "plain";

  // One chip line under the piles: the step hint on my turn wins (it must stay visible at
  // every height), then "{name} is choosing..." for the active opponent, then the last event.
  const hint = gameEnded || !isPlayerTurn
    ? null
    : stepHint({ activePower, usingPower, drawnCard, selectedPower, swapCount: swapSelections.length });
  const event = gameEnded ? null : eventChip(lastAction, allPlayers, myPlayer?.id, topDiscardCard);
  const chip: (ChipModel & { kind: "hint" | "event" | "turn" }) | null = hint
    ? { ...hint, kind: "hint" }
    : turnOpponent && (!event || !lastAction || lastAction.playerId === turnOpponent.id)
      ? { text: `${turnOpponent.name} is choosing…`, power: "plain", icon: "hourglass", kind: "turn" }
      : event
        ? { ...event, kind: "event" }
        : null;

  // ---- Layout: measure the board, then seat everyone with the formula ----
  const [rootEl, setRootEl] = useState<HTMLDivElement | null>(null);
  const [endEl, setEndEl] = useState<HTMLDivElement | null>(null);
  const viewport = useBoardSize(rootEl);
  const endH = useHeight(endEl);
  const playerCount = Math.max(2, opponents.length + 1);
  // Round over: results in a side panel (>= 768px wide) or a bottom sheet; hands use the rest.
  const endMode: "side" | "sheet" | null = gameEnded ? (viewport.w >= 768 ? "side" : "sheet") : null;
  const endPanelW = endMode === "side" ? Math.min(END_PANEL_W, Math.round(viewport.w * 0.38)) : 0;
  // The sheet may take up to 60% of the height, but never so much that the
  // hands stop fitting at the round-over floor: then it shrinks (down to 35%)
  // and scrolls inside. 6 players on a 390x844 phone need a ~388px board.
  const sheetCap = useMemo(() => {
    if (endMode !== "sheet") return 0;
    const H = viewport.h;
    const fits = (bh: number) =>
      layoutTableAnyCount(viewport.w, bh, playerCount, { minCard: ENDED_MIN_CARD }).fit !== "overflow";
    let lo = H - Math.round(H * 0.6); // largest sheet
    if (fits(lo)) return H - lo;
    let hi = H - Math.round(H * 0.35); // smallest sheet
    if (!fits(hi)) return H - hi;
    while (hi - lo > 4) {
      const mid = Math.round((lo + hi) / 2);
      if (fits(mid)) hi = mid;
      else lo = mid;
    }
    return H - hi;
  }, [endMode, viewport.w, viewport.h, playerCount]);
  const sheetH = endMode === "sheet" ? Math.min(endH, sheetCap) : 0;
  const boardW = viewport.w - endPanelW;
  const boardH = viewport.h - sheetH;
  const layout: TableLayout = useMemo(
    () => layoutTableAnyCount(boardW, boardH, playerCount, gameEnded ? { minCard: ENDED_MIN_CARD } : {}),
    [boardW, boardH, playerCount, gameEnded]
  );
  const block = blockSize(layout.cardW);
  const seatRects: Rect[] = layout.seats.map((s) => ({
    x: s.cx - block.w / 2,
    y: s.cy - block.h / 2,
    w: block.w,
    h: block.h,
  }));
  const deckBox = deckBlockSize(layout.deck.cardW);
  const deckRect: Rect = {
    x: layout.deck.cx - deckBox.w / 2,
    y: layout.deck.cy - deckBox.h / 2,
    w: deckBox.w,
    h: deckBox.h,
  };
  // The chip may be wider than the piles, as far as the seats beside it allow.
  const chipMaxW = Math.min(
    520,
    freeSpan(layout.deck.cx, deckRect.y + deckRect.h - 30, deckRect.y + deckRect.h, boardW, 8, [
      ...seatRects,
      layout.zone,
    ])
  );
  const zone = layout.zone;
  const ownHandW = 2 * layout.youCardW + OWN_HAND_GAP;
  // Side columns of your panel (label | hand | Declare): 20px gaps, 2px borders.
  const sideCol = (zone.w - 4 - ownHandW - 40) / 2;
  const declareSize = sideCol >= 80 ? "lg" : sideCol >= 64 ? "md" : "sm";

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
  console.log(`[${currentPlayerId}] GameBoard render - gameStatus:`, gameState?.gameStatus);

  const discardTarget = drawnCard && isPlayerTurn ? handleDiscardDrawnCard : undefined;

  return (
    <div
      ref={setRootEl}
      className="table-root"
      data-flank={layout.flank ? "true" : undefined}
      data-fit={layout.fit}
      data-ended={gameEnded ? endMode ?? "true" : undefined}
    >
      {/* Top bar: wordmark, room code, menu (Leave room lives in the menu) */}
      <header className="table-topbar" style={{ right: px(endPanelW) }}>
        <Wordmark size="sm" showMark={false} />
        <div className="table-topbar__right">
          <span className="table-topbar__room">Room {initialRoomId}</span>
          {onLeave && <TableMenu onLeave={onLeave} onHelp={onHelp} />}
        </div>
      </header>

      <div className="table-board" style={{ width: px(boardW), height: px(boardH) }}>
        {/* Opponents, in turn order after me: seats[0] sits on my left */}
        {opponents.map((opp, i) =>
          seatRects[i] ? (
            <SeatBlock
              key={opp.id}
              player={opp}
              isTheirTurn={!gameEnded && turnPlayerId === opp.id}
              revealAll={gameEnded}
              rect={seatRects[i]}
              cardW={layout.cardW}
            />
          ) : null
        )}
        {opponents.length === 0 && (
          <div className="table-waiting">
            <div className="text-lg">Waiting for another player...</div>
            <div className="text-sm">Share room ID: {initialRoomId}</div>
          </div>
        )}

        {/* Draw + discard, centred on the formula's deck point, with the one-line chip under them */}
        {!gameEnded && (
          <div
            className="table-deck"
            data-deck-block=""
            style={{
              left: px(deckRect.x),
              top: px(deckRect.y),
              width: px(deckRect.w),
              height: px(deckRect.h),
              ["--card-w" as string]: px(layout.deck.cardW),
            }}
          >
            <div className="table-piles">
              <Deck
                cardsRemaining={deckSize}
                onDeckClick={canDraw ? handleDrawCard : undefined}
                canDraw={canDraw}
                drawnCard={drawnCard}
                onDrawnCardSwipe={isPlayerTurn && canDiscardDrawnCard ? handleDiscardDrawnCard : undefined}
                canDiscardDrawnCard={canDiscardDrawnCard}
                isPlayerTurn={isPlayerTurn}
              />
              <DiscardPile
                topCard={topDiscardCard}
                count={gameState?.discardPile.length || 0}
                onDiscardClick={discardTarget}
              />
            </div>
            <div className="table-chipline" style={{ width: px(Math.max(deckRect.w, chipMaxW)) }}>
              {chip && <Chip {...chip} />}
            </div>
          </div>
        )}

        {/* My panel: [YOUR TURN / YOU] [2x2 hand] [Declare] */}
        <div
          className="own-panel"
          data-own-panel=""
          data-active={!gameEnded && isPlayerTurn ? "true" : undefined}
          style={{
            left: px(zone.x),
            top: px(zone.y),
            width: px(zone.w),
            height: px(zone.h),
            ["--card-w" as string]: px(layout.youCardW),
            ["--hand-gap" as string]: `${OWN_HAND_GAP}px`,
          }}
        >
          <div className="own-panel__label">
            <TurnBanner isMyTurn={!gameEnded && isPlayerTurn} />
            <YouLabel cardCount={activeCardCount} showYou={gameEnded || !isPlayerTurn} />
          </div>
          <div className="own-panel__hand">
            {myHand.length > 0 && (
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
            )}
          </div>
          <div className="own-panel__declare">
            {!gameEnded && (
              <DeclareButton onDeclare={handleDeclare} disabled={!canDeclare} size={declareSize} />
            )}
          </div>
          {/* Power available: the decision covers my panel (the hand is not needed until Use power) */}
          {powerAvailable && activePower && (
            <div className="own-panel__power">
              <PowerPanel
                power={(powerKind === "plain" ? "seen" : powerKind) as PowerKind}
                rank={activePower}
                onUse={() => handleActivatePower(activePower)}
                onSkip={() => handleSkipPower(activePower)}
              />
            </div>
          )}
        </div>
      </div>

      {/* Round over: results beside the table (side panel) or under it (bottom sheet) */}
      {gameEnded && (
        <div ref={setEndEl} className="table-end" data-mode={endMode ?? undefined} style={endMode === "side" ? { width: px(endPanelW) } : endMode === "sheet" ? { maxHeight: px(sheetCap) } : undefined}>
          <GameEndScreen onPlayAgain={handlePlayAgain} onReturnToLobby={handleReturnToLobby} />
        </div>
      )}
    </div>
  );
};
