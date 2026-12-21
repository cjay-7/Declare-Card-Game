import { useCallback, useEffect, useRef, useState } from "react";
import type { IconName } from "../components/Icon";

/**
 * Beginner hints: one line under the piles that says what to tap right now,
 * in the order a first game goes (look at your two cards, draw, discard,
 * eliminate, declare). On for a player's first few rounds, then off by itself;
 * the table menu switches it on or off for good.
 *
 * The text never depends on what is in the player's hand: an elimination hint
 * names the top card's rank, never whether the player holds one.
 */
export interface CoachInput {
  isMyTurn: boolean;
  /** Any player has drawn this round (the two starting cards flip face down then). */
  firstCardDrawn: boolean;
  hasDrawnCard: boolean;
  activePower?: string | null;
  usingPower?: boolean;
  /** Rank of the top discard card, if any. */
  topDiscardRank?: string | null;
  /** An elimination is still open on the current top card. */
  eliminationOpen: boolean;
  canDeclare: boolean;
  /** Name of the player whose turn it is, when it isn't mine. */
  turnPlayerName?: string | null;
}

export interface CoachHint {
  text: string;
  icon: IconName;
}

const RANK_NAME: Record<string, string> = { A: "Ace", J: "Jack", Q: "Queen", K: "King" };
export const rankName = (rank: string) => RANK_NAME[rank] ?? rank;

/**
 * The hint for this moment, or null when the game's own step hint already
 * covers it (a drawn card, a power in use) or there is nothing to teach.
 */
export function coachHint(s: CoachInput): CoachHint | null {
  // Mid-turn steps already have their own instruction (stepHint in GameBoard).
  if (s.isMyTurn && (s.hasDrawnCard || (s.activePower && s.usingPower))) return null;

  if (!s.firstCardDrawn) {
    return s.isMyTurn
      ? { text: "Remember your 2 face-up cards, then tap the deck to draw", icon: "eye" }
      : { text: "Remember your 2 face-up cards: they hide after the first draw", icon: "eye" };
  }

  if (s.isMyTurn && s.activePower && !s.usingPower) {
    return { text: `Your ${rankName(s.activePower)} has a power: tap Use, or Skip`, icon: "bolt" };
  }

  // My turn: drawing is the step to learn. (An elimination is open almost all the
  // time, so it is taught between turns, when the player is otherwise waiting.)
  if (s.isMyTurn) {
    return s.canDeclare
      ? { text: "Your turn: tap the deck to draw (or Declare if you're lowest)", icon: "play" }
      : { text: "Your turn: tap the deck to draw a card", icon: "play" };
  }

  if (s.eliminationOpen && s.topDiscardRank) {
    const r = rankName(s.topDiscardRank);
    return { text: `Have a ${r}? Tap the red cross on it. Wrong card = penalty`, icon: "cross" };
  }

  if (s.turnPlayerName) {
    return { text: `${s.turnPlayerName}'s turn (gold glow). Lowest total wins`, icon: "hourglass" };
  }
  return null;
}

const PREF_KEY = "declare.hints"; // "on" | "off", set only by the menu switch
const ROUNDS_KEY = "declare.roundsPlayed";
/** Hints switch off by themselves after this many finished rounds, unless chosen in the menu. */
export const AUTO_HINT_ROUNDS = 3;

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* private mode: hints just follow the default */
  }
}

export function hintsDefaultOn(): boolean {
  const pref = read(PREF_KEY);
  if (pref === "on") return true;
  if (pref === "off") return false;
  return Number(read(ROUNDS_KEY) ?? 0) < AUTO_HINT_ROUNDS;
}

/** Hint on/off state; counts finished rounds so beginners' hints fade out by themselves. */
export function useCoachHints(gameEnded: boolean): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(hintsDefaultOn);
  const wasEnded = useRef(gameEnded);
  useEffect(() => {
    if (gameEnded && !wasEnded.current) {
      write(ROUNDS_KEY, String(Number(read(ROUNDS_KEY) ?? 0) + 1));
    }
    // A new round starts: pick up the auto switch-off (an explicit choice still wins).
    if (!gameEnded && wasEnded.current) setOn(hintsDefaultOn());
    wasEnded.current = gameEnded;
  }, [gameEnded]);
  const set = useCallback((next: boolean) => {
    write(PREF_KEY, next ? "on" : "off");
    setOn(next);
  }, []);
  return [on, set];
}
