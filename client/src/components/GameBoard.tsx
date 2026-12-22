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
import type { TurnTimerInfo, WithTurnTimer } from "../models/Game";
import { timeUpText } from "../utils/turnTimerText";
import YouLabel from "./YouLabel";
import Wordmark from "./Wordmark";
import WaitingRoom from "./WaitingRoom";
import { useRoundResults } from "../utils/useRoundResults";
import { Icon, type IconName } from "./Icon";
import { HandCloseUpDialog, PeekCloseUp } from "./CardCloseUp";
import { handCloseUpCardW, peekPlacement, spoken } from "../utils/closeUpSize";
import {
  blockSize,
  deckBlockSize,
  freeSpan,
  chipLines,
  layoutTableAnyCount,
  ownCardWidth,
  viewParams,
  TAP,
  type Rect,
  type TableLayout,
} from "../utils/tableLayout";
import { handColumns } from "../utils/handGrid";
import { coachHint, useCoachHints } from "../utils/coachHint";
import { swapText } from "../utils/swapText";
import { holdAnchor, seatAnchor } from "../motion/types";
import type { MotionPreset } from "../motion/types";
import { FlightLayer } from "../motion/FlightLayer";
import { PRESETS, dealStaggerMs } from "../motion/presets";
import { useMotionPreset } from "../motion/motionSetting";
import { createMoveSoundPlayer, useTableSounds } from "../sound/tableSounds";
import { useSoundMuted } from "../sound/useSoundMuted";
import { unlockAudio } from "../sound/sfx";
import "../table.css";

interface GameBoardProps {
  initialRoomId: string;
  initialPlayerName: string;
  onLeave?: () => void;
  /** Opens the How to play modal (the floating help button is hidden on the table). */
  onHelp?: () => void;
}

type GamePlayer = NonNullable<ReturnType<typeof useGameContext>["gameState"]>["players"][number];

/** Gap between the cards of an opponent's hand (tableLayout: blockSize). Yours: ownCardWidth. */
const SEAT_HAND_GAP = 4;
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
  timer?: TurnTimerInfo | null;
  /** Round over: opens this hand large (HandCloseUpDialog). */
  onZoom?: () => void;
  /** The block was widened for penalty columns: they keep full size instead of squeezing in. */
  grow?: boolean;
  /** This player's index in gameState.players (card-motion anchors address seats by index). */
  seat: number;
}> = ({ player, isTheirTurn, revealAll, rect, cardW, timer, onZoom, grow = false, seat }) => {
  // Round over: the revealed hand's total goes on the plate ("Name · 23")
  const results = useRoundResults();
  const handTotal = revealAll ? results?.players.find((p) => p.id === player.id)?.roundScore : undefined;
  return (
  <div
    className="seat-block"
    data-seat-block=""
    data-anchor={seatAnchor(seat)}
    data-active={isTheirTurn ? "true" : undefined}
    style={{
      left: px(rect.x),
      top: px(rect.y),
      width: px(rect.w),
      height: px(rect.h),
      ["--card-w" as string]: px(cardW),
      ["--hand-gap" as string]: `${SEAT_HAND_GAP}px`,
      ["--hand-card-w" as string]: px(cardW),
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
          grow={grow}
        />
      )}
      {revealAll && onZoom && player.hand.length > 0 && (
        <button
          type="button"
          className="seat-block__zoom"
          aria-label={`Show ${player.name}'s cards larger`}
          aria-haspopup="dialog"
          onClick={onZoom}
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
      timer={timer}
    />
    {/* Hold spot: where this player's drawn card lands (face down). A card-sized box inside the
        block's own rect, over the name plate, so it never covers another seat. */}
    <div className="seat-hold" data-anchor={holdAnchor(seat)} aria-hidden="true">
      <div className="seat-hold__card" data-motion-card="" />
    </div>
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
  lastAction: { type: string; playerId: string; message?: string; auto?: boolean } | null | undefined,
  players: GamePlayer[],
  myId: string | undefined,
  topDiscard: { rank: string; suit: string } | null
): ChipModel | null {
  if (!lastAction) return null;
  const who =
    lastAction.playerId === myId
      ? "You"
      : players.find((p) => p.id === lastAction.playerId)?.name ?? "Someone";
  // The turn clock ran out and the server acted (TurnTimer); same card info as the normal text
  if (lastAction.auto) {
    const top = lastAction.type === "discard-drawn" ? topDiscard : null;
    const text = timeUpText(lastAction.type, who, top ? RANK_WORD[top.rank] ?? `a ${top.rank}` : null);
    if (text) return { text, power: top ? powerColorKey(top.rank, top.suit) : "plain", icon: "hourglass" };
  }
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
        ? {
            text: `${who === "You" ? "Your" : `${who}'s`} elimination failed`,
            power: "skip",
            icon: "warning",
          }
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

const MOTION_LABEL: Record<MotionPreset, string> = { quick: "Quick", showy: "Showy" };

/**
 * Top bar menu: a 44px button; its menu holds How to play, Hints, Card motion (Quick/Showy),
 * Sound (on/off) and Leave room (same confirm as the old pill). Card motion and Sound change in
 * place (the menu stays open); the others close it.
 */
const TableMenu: React.FC<{
  onLeave: () => void;
  onHelp?: () => void;
  hintsOn?: boolean;
  onToggleHints?: (on: boolean) => void;
}> = ({ onLeave, onHelp, hintsOn, onToggleHints }) => {
  // Card motion feel and sound: saved on this device (localStorage), shared by every table
  const [motion, setMotion] = useMotionPreset();
  const [muted, setMuted] = useSoundMuted();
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
          {onToggleHints && (
            <button
              type="button"
              role="menuitemcheckbox"
              aria-checked={!!hintsOn}
              className="table-menu__item"
              onClick={() => {
                setOpen(false);
                onToggleHints(!hintsOn);
              }}
            >
              <Icon name="info" size={18} />
              Hints: {hintsOn ? "on" : "off"}
            </button>
          )}
          <button
            type="button"
            role="menuitem"
            className="table-menu__item"
            data-menu="motion"
            title="How cards fly between the deck, the pile and the hands. Quick is snappy; Showy is slower, with an arc and a tilt."
            onClick={() => setMotion(motion === "quick" ? "showy" : "quick")}
          >
            <Icon name="swap" size={18} />
            Card motion: {MOTION_LABEL[motion]}
          </button>
          <button
            type="button"
            role="menuitemcheckbox"
            aria-checked={!muted}
            className="table-menu__item"
            data-menu="sound"
            title="Table sounds on this device. On iPhone and iPad the silent switch mutes them too."
            onClick={() => { unlockAudio(); setMuted(!muted); }}
          >
            <Icon name={muted ? "sound-off" : "sound"} size={18} />
            Sound: {muted ? "off" : "on"}
          </button>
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
    pendingDrawnCard,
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
    opponentRevealedCard,
    kingPowerReveal,
    eliminationCardSelection,
    lastSwap,
  } = useGameContext();

  // Beginner hints (first rounds, or switched on in the menu)
  const [hintsOn, setHintsOn] = useCoachHints(gameState?.gameStatus === "ended");

  const [hasJoined, setHasJoined] = useState(false);
  // Round over: the opponent whose hand is open large (HandCloseUpDialog)
  const [zoomId, setZoomId] = useState<string | null>(null);

  // Listen for player switches and rejoin if necessary (only for mock mode)
  useEffect(() => {
    // Only handle player switching in mock mode
    if (socket.getMode() !== "mock") return;

    const handlePlayerSwitch = () => {
      refreshPlayerData();

      // If we've already joined, rejoin as the new player WITHOUT leaving first
      if (hasJoined) {
        const newPlayerName =
          socket.getCurrentPlayer() === "player1" ? "Player 1" : "Player 2";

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
    
    // Ensure socket is connected before joining
    let cleanupConnect = () => {};
    if (socket.getMode() === "real") {
      const joinRoom = () => {
        socket.emit("join-room", {
          roomId: initialRoomId,
          playerName: initialPlayerName,
        });
      };

      // Rejoin on every (re)connect so a dropped connection gets the seat back
      const onConnect = () => {
        joinRoom();
      };
      socket.on("connect", onConnect);
      cleanupConnect = () => socket.off("connect", onConnect);

      const socketId = socket.getId();
      if (!socketId) {
        
        // Also try after delays as fallback (Socket.io should auto-queue, but just in case)
        const retryDelays = [2000, 5000, 10000];
        retryDelays.forEach((delay) => {
          setTimeout(() => {
            const currentSocketId = socket.getId();
            if (currentSocketId) {
              joinRoom();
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
    socket.emit("start-game", { roomId: initialRoomId });
  };

  const handlePlayAgain = () => {
    // Reset the game and restart
    socket.emit("start-game", { roomId: initialRoomId });
  };

  const handleReturnToLobby = () => {
    // Reset the game state to waiting (lobby) without starting a new game
    socket.emit("return-to-lobby", { roomId: initialRoomId });
  };

  // Get current player's hand from game state
  const myHand = myPlayer?.hand || [];
  // Columns of your hand: 2, plus one per two penalty cards (they open columns on the right).
  const ownCols = handColumns(myHand.length);

  // Get top card from discard pile
  const topDiscardCard = gameState?.discardPile.length
    ? gameState.discardPile[gameState.discardPile.length - 1]
    : null;

  // Check if current player is host
  const currentSocketId = socket.getId();
  const isHost =
    gameState?.players.find((p) => p.id === currentSocketId)?.isHost || false;


  // Check if game has started (playing or ended)
  const gameStarted = gameState?.gameStatus === "playing" || gameState?.gameStatus === "ended";

  // Check if game has ended
  const gameEnded = gameState?.gameStatus === "ended";

  // Remaining deck size: the server sends deckCount (the deck itself is never sent)
  const deckCount = (gameState as { deckCount?: number } | null)?.deckCount;
  const deckSize = typeof deckCount === "number" ? deckCount : gameState?.deck.length || 0;

  // Every player that's not the current player, in turn order after me
  const allPlayers = gameState?.players || [];
  const myIndex = allPlayers.findIndex((p) => p.id === myPlayer?.id);
  const opponents =
    myIndex >= 0
      ? [...allPlayers.slice(myIndex + 1), ...allPlayers.slice(0, myIndex)]
      : allPlayers.filter((p) => p.id !== myPlayer?.id);
  // Card-motion anchors name seats by their index in gameState.players
  const seatIndex = (id: string) => allPlayers.findIndex((p) => p.id === id);
  const mySeat = myIndex;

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
  // The server's clock for the current phase (TurnTimer shows it on the banner or a plate)
  const turnTimer = gameEnded ? null : (gameState as WithTurnTimer | null)?.turnTimer ?? null;

  // One chip line under the piles: the step hint on my turn wins (it must stay visible at
  // every height), then "{name} is choosing..." for the active opponent, then the last event.
  const hint = gameEnded || !isPlayerTurn
    ? null
    : stepHint({ activePower, usingPower, drawnCard, selectedPower, swapCount: swapSelections.length });
  const event = gameEnded ? null : eventChip(lastAction, allPlayers, myPlayer?.id, topDiscardCard);
  // Beginner hint: what to tap now. Never depends on what is in my hand.
  const coach =
    hintsOn && !gameEnded && gameState?.gameStatus === "playing"
      ? coachHint({
          isMyTurn: isPlayerTurn,
          firstCardDrawn: !!(gameState as { firstCardDrawn?: boolean } | null)?.firstCardDrawn,
          hasDrawnCard: !!drawnCard,
          activePower,
          usingPower,
          topDiscardRank: topDiscardCard?.rank ?? null,
          eliminationOpen:
            !!topDiscardCard &&
            !(gameState as { eliminationUsedThisRound?: boolean } | null)?.eliminationUsedThisRound &&
            !drawnCard &&
            !(activePower && usingPower) &&
            !eliminationCardSelection?.isActive &&
            activeCardCount > 0,
          canDeclare,
          turnPlayerName: turnOpponent?.name ?? null,
        })
      : null;
  // News that matters (time ran out, an elimination, a declare) still beats the beginner hint;
  // routine draws/discards and "{name} is choosing" give way to it.
  const notable =
    !!event &&
    !!lastAction &&
    (!!(lastAction as { auto?: boolean }).auto ||
      ["elimination", "elimination-transfer", "declare"].includes(lastAction.type));
  const chip: (ChipModel & { kind: "hint" | "event" | "turn" }) | null = hint
    ? { ...hint, kind: "hint" }
    : coach && !notable
    ? { text: coach.text, icon: coach.icon, power: "plain", kind: "hint" }
    : turnOpponent && (!event || !lastAction || (lastAction.playerId === turnOpponent.id && !(lastAction as { auto?: boolean }).auto))
      ? { text: `${turnOpponent.name} is choosing…`, power: "plain", icon: "hourglass", kind: "turn" }
      : event
        ? { ...event, kind: "event" }
        : null;

  // ---- Layout: measure the board, then seat everyone with the formula ----
  const [rootEl, setRootEl] = useState<HTMLDivElement | null>(null);
  const [endEl, setEndEl] = useState<HTMLDivElement | null>(null);
  const viewport = useBoardSize(rootEl);
  const roundResults = useRoundResults();
  const endH = useHeight(endEl);
  const playerCount = Math.max(2, opponents.length + 1);
  // Opponents' penalty columns: their blocks widen so their cards keep the table's size.
  const seatColsKey = opponents.map((o) => handColumns(o.hand.length)).join(",");
  const seatCols = useMemo(() => seatColsKey.split(",").filter(Boolean).map(Number), [seatColsKey]);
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
      layoutTableAnyCount(viewport.w, bh, playerCount, { minCard: ENDED_MIN_CARD, ownCols, seatCols }).fit !== "overflow";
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
  }, [endMode, viewport.w, viewport.h, playerCount, ownCols, seatCols]);
  const sheetH = endMode === "sheet" ? Math.min(endH, sheetCap) : 0;
  const boardW = viewport.w - endPanelW;
  const boardH = viewport.h - sheetH;
  const layout: TableLayout = useMemo(
    () => layoutTableAnyCount(boardW, boardH, playerCount, gameEnded ? { minCard: ENDED_MIN_CARD, ownCols, seatCols } : { ownCols, seatCols }),
    [boardW, boardH, playerCount, gameEnded, ownCols, seatCols]
  );
  const seatRects: Rect[] = layout.seats.map((s, i) => {
    const block = blockSize(layout.cardW, layout.seatCols?.[i] ?? 2);
    return { x: s.cx - block.w / 2, y: s.cy - block.h / 2, w: block.w, h: block.h };
  });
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
  // A narrow chip may wrap past 2 lines into free space below its row (never over a seat).
  const chipW = Math.max(deckRect.w, chipMaxW);
  const chipTop = deckRect.y + deckRect.h - 30;
  const chipLineCount = chipLines(
    layout.deck.cx - chipW / 2,
    layout.deck.cx + chipW / 2,
    chipTop,
    boardH,
    [...seatRects, layout.zone]
  );
  const chipTall = chipLineCount > 2 ? "" : undefined;
  const chipStyle = { width: px(chipW), ["--chip-lines" as string]: chipLineCount } as React.CSSProperties;
  const zone = layout.zone;
  // Penalty columns: landscape panels widened for them; on phones the cards shrink to fit.
  const own = ownCardWidth(layout, ownCols);
  const ownHandW = ownCols * own.w + (ownCols - 1) * own.gap;
  // Side columns of your panel (label | hand | Declare): 20px gaps, 2px borders.
  const sideCol = (zone.w - 4 - ownHandW - 40) / 2;
  const declareSize = sideCol >= 80 ? "lg" : sideCol >= 64 ? "md" : "sm";

  // ---- Close-ups: the cards you must read, shown large (CardCloseUp) ----
  // A 9/10 peek at an opponent's card: the same card the seat shows face up, as a callout centred
  // on the piles (they cannot be used while a power is in play), kept inside the board. The King
  // dialog already shows its two cards large, so it wins.
  const peekOwner = opponentRevealedCard ? opponents.find((o) => o.id === opponentRevealedCard.playerId) : undefined;
  const peek =
    !gameEnded && !kingPowerReveal && opponentRevealedCard && peekOwner
      ? {
          ownerName: peekOwner.name,
          playerId: peekOwner.id,
          cardIndex: opponentRevealedCard.cardIndex,
          card: opponentRevealedCard.card,
        }
      : null;
  const boardTop = viewParams(boardW, boardH).top;
  const peekCardW = Math.max(
    2 * TAP,
    Math.min(140, Math.round(boardW * 0.3), Math.floor(((boardH - boardTop - 120) * 18) / 26))
  );
  // It stays up 5s, while everyone may eliminate the 9/10 just discarded: never over a hand.
  const peekSpot = useMemo(
    () =>
      peek
        ? peekPlacement({
            maxCardW: peekCardW,
            minCardW: Math.min(peekCardW, Math.max(layout.cardW + 4, 48)), // still bigger than the seat's own card
            center: { x: layout.deck.cx, y: layout.deck.cy },
            bounds: { x: 8, y: boardTop, w: boardW - 16, h: boardH - 8 - boardTop },
            avoid: [...seatRects, layout.zone],
          })
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [peek?.playerId, peek?.cardIndex, peekCardW, boardW, boardH, boardTop, layout]
  );
  // No room for the callout without covering a hand (phones): the seat already shows the card
  // face up, and the chip line names it.
  // A Queen/King swap is news for every player (the cards fly; this line says whose they were).
  const swapChip: typeof chip =
    lastSwap && !gameEnded
      ? {
          text: swapText(lastSwap, myPlayer?.id, (id) => allPlayers.find((p) => p.id === id)?.name ?? "Someone"),
          power: lastSwap.power === "K" ? "seen" : "blind",
          icon: "swap",
          kind: "event",
        }
      : null;
  const lineChip: typeof chip =
    peek && peekSpot && !peekSpot.clear
      ? { text: `${peek.ownerName}'s card ${peek.cardIndex + 1}: ${spoken(peek.card)}`, power: "spy", icon: "eye", kind: "hint" }
      : hint
        ? chip
        : swapChip ?? chip;
  const zoomPlayer = gameEnded && zoomId ? opponents.find((o) => o.id === zoomId) : undefined;

  // ---- Card motion and sound ----
  // Every card move flies (FlightLayer), with its sound; your turn, the last 5 seconds of your
  // clock and the round's result sound on their own (useTableSounds).
  const [cardMotion] = useMotionPreset();
  const planOptions = useMemo(() => ({ staggerMs: dealStaggerMs(PRESETS[cardMotion]) }), [cardMotion]);
  const [moveSound] = useState(() => createMoveSoundPlayer());
  const myResult = roundResults?.players.find((p) => p.id === myPlayer?.id);
  useTableSounds({
    playing: gameState?.gameStatus === "playing",
    isMyTurn: isPlayerTurn,
    myId: myPlayer?.id,
    timer: turnTimer,
    ended: gameEnded,
    iWon: gameEnded && roundResults && roundResults.winnerIds.length > 0 && myResult ? myResult.isWinner : null,
  });
  // Mounted once, in the same place for the waiting room and the table, so the first deal
  // (published while the waiting room is still on screen) is not missed.
  const flights = (
    <FlightLayer preset={cardMotion} stateKey={gameState} onFlightStart={moveSound} planOptions={planOptions} />
  );

  if (!gameStarted) {
    return (
      <>
      {flights}
      <WaitingRoom
        roomId={initialRoomId}
        players={allPlayers}
        myId={currentSocketId}
        isHost={isHost}
        onStart={handleStartGame}
        menu={onLeave ? <TableMenu onLeave={onLeave} onHelp={onHelp} hintsOn={hintsOn} onToggleHints={setHintsOn} /> : undefined}
      />
      </>
    );
  }

  const discardTarget = drawnCard && isPlayerTurn ? handleDiscardDrawnCard : undefined;

  return (
    <>
    {flights}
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
          {onLeave && <TableMenu onLeave={onLeave} onHelp={onHelp} hintsOn={hintsOn} onToggleHints={setHintsOn} />}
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
              timer={turnTimer}
              onZoom={gameEnded ? () => setZoomId(opp.id) : undefined}
              grow={(layout.seatCols?.[i] ?? 2) > 2}
              seat={seatIndex(opp.id)}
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
                pendingCard={pendingDrawnCard}
                onDrawnCardSwipe={isPlayerTurn && canDiscardDrawnCard ? handleDiscardDrawnCard : undefined}
                canDiscardDrawnCard={canDiscardDrawnCard}
                isPlayerTurn={isPlayerTurn}
              />
              <DiscardPile
                topCard={topDiscardCard}
                underCard={gameState && gameState.discardPile.length > 1 ? gameState.discardPile[gameState.discardPile.length - 2] : null}
                count={gameState?.discardPile.length || 0}
                onDiscardClick={discardTarget}
              />
            </div>
            <div
              className="table-chipline"
              role="status"
              aria-live="polite"
              data-lines={chipLineCount}
              data-tall={chipTall}
              style={chipStyle}
            >
              {lineChip && <Chip {...lineChip} />}
            </div>
          </div>
        )}

        {/* My panel: [YOUR TURN / YOU] [2x2 hand] [Declare] */}
        <div
          className="own-panel"
          data-own-panel=""
          data-anchor={seatAnchor(mySeat)}
          data-active={!gameEnded && isPlayerTurn ? "true" : undefined}
          style={{
            left: px(zone.x),
            top: px(zone.y),
            width: px(zone.w),
            height: px(zone.h),
            ["--card-w" as string]: px(own.w),
            ["--hand-gap" as string]: `${own.gap}px`,
            ["--hand-card-w" as string]: px(own.w),
          }}
        >
          <div className="own-panel__label" data-anchor={holdAnchor(mySeat)}>
            <TurnBanner isMyTurn={!gameEnded && isPlayerTurn} timer={turnTimer} myId={myPlayer?.id} />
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
                grow
              />
            )}
          </div>
          {/* Power available: Use / Skip take the Declare slot, so my hand stays open for eliminations. */}
          <div className="own-panel__declare" data-power-slot={powerAvailable && activePower ? "" : undefined}>
            {powerAvailable && activePower ? (
              <PowerPanel
                compact
                power={(powerKind === "plain" ? "seen" : powerKind) as PowerKind}
                rank={activePower}
                onUse={() => handleActivatePower(activePower)}
                onSkip={() => handleSkipPower(activePower)}
                timer={turnTimer}
              />
            ) : (
              !gameEnded && <DeclareButton onDeclare={handleDeclare} disabled={!canDeclare} size={declareSize} />
            )}
          </div>
        </div>
      </div>

      {peekSpot?.clear && <PeekCloseUp peek={peek} left={peekSpot.left} top={peekSpot.top} cardW={peekSpot.cardW} />}

      {/* Round over: results beside the table (side panel) or under it (bottom sheet) */}
      {gameEnded && (
        <div ref={setEndEl} className="table-end" data-mode={endMode ?? undefined} style={endMode === "side" ? { width: px(endPanelW) } : endMode === "sheet" ? { maxHeight: px(sheetCap) } : undefined}>
          <GameEndScreen onPlayAgain={handlePlayAgain} onReturnToLobby={handleReturnToLobby} isHost={isHost} />
        </div>
      )}
      {zoomPlayer && (
        <HandCloseUpDialog
          ownerName={zoomPlayer.name}
          total={roundResults?.players.find((p) => p.id === zoomPlayer.id)?.roundScore}
          cards={zoomPlayer.hand}
          cardW={handCloseUpCardW(viewport.w, viewport.h)}
          onClose={() => setZoomId(null)}
        />
      )}
    </div>
    </>
  );
};
