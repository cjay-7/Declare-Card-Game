import type { Card as CardType } from "./cardUtils";

/** Points a declarer adds to their own round score for a wrong declaration. */
export const INVALID_DECLARE_PENALTY = 20;

export interface CardPoints {
  label: string; // e.g. "K♠"
  points: number;
  eliminated: boolean;
}

export interface PlayerRoundResult {
  id: string;
  name: string;
  cards: CardPoints[];
  handTotal: number; // sum of card points
  penalty: number; // +20 for an invalid declaration, else 0
  roundScore: number; // handTotal + penalty (server value when present)
  roundPoints: number; // change to the cumulative score this round
  cumulativeScore: number;
  previousScore: number; // cumulativeScore - roundPoints
  isWinner: boolean;
  isDeclarer: boolean;
}

export interface RoundResults {
  players: PlayerRoundResult[]; // sorted by cumulative score, highest first
  winnerIds: string[];
  declarerId: string | null;
  declarationValid: boolean | null; // null when nobody declared
  lowestRoundScore: number | null;
}

const SUIT_SYMBOL: Record<string, string> = {
  hearts: "♥",
  diamonds: "♦",
  clubs: "♣",
  spades: "♠",
};

/** Face value of one card; red kings are worth 0, black kings 13, eliminated cards 0. */
export function cardPoints(card: CardType | null): number {
  if (!card) return 0;
  if (card.rank === "K") {
    return card.suit === "hearts" || card.suit === "diamonds" ? 0 : 13;
  }
  return card.value || 0;
}

export function cardLabel(card: CardType | null): string {
  if (!card) return "Eliminated";
  return `${card.rank}${SUIT_SYMBOL[card.suit] ?? ""}`;
}

interface RawPlayer {
  id: string;
  name: string;
  hand: (CardType | null)[];
  roundScore?: number;
  roundPoints?: number;
  cumulativeScore?: number;
  isWinner?: boolean;
}

/**
 * Pure derivation of the end-of-round numbers. The server owns the scores;
 * this only falls back to local arithmetic for fields it did not send.
 * `winnerIdsFromEvent` is the id list from the `game-ended` event, when received.
 */
export function computeRoundResults(
  players: RawPlayer[],
  declarerId: string | null | undefined,
  winnerIdsFromEvent: string[] = []
): RoundResults {
  const winnerIds =
    winnerIdsFromEvent.length > 0
      ? winnerIdsFromEvent
      : players.filter((p) => p.isWinner === true).map((p) => p.id);

  const results: PlayerRoundResult[] = players.map((p) => {
    const cards = p.hand.map((c) => ({
      label: cardLabel(c),
      points: cardPoints(c),
      eliminated: c === null,
    }));
    const handTotal = cards.reduce((sum, c) => sum + c.points, 0);
    const roundScore = p.roundScore ?? handTotal;
    const isDeclarer = declarerId === p.id;
    const penalty = isDeclarer && roundScore > handTotal ? roundScore - handTotal : 0;
    const roundPoints = p.roundPoints ?? 0;
    const cumulativeScore = p.cumulativeScore ?? 0;
    return {
      id: p.id,
      name: p.name,
      cards,
      handTotal,
      penalty,
      roundScore,
      roundPoints,
      cumulativeScore,
      previousScore: cumulativeScore - roundPoints,
      isWinner: winnerIds.includes(p.id),
      isDeclarer,
    };
  });

  results.sort((a, b) => b.cumulativeScore - a.cumulativeScore);

  const declarer = results.find((r) => r.isDeclarer) ?? null;
  return {
    players: results,
    winnerIds,
    declarerId: declarer?.id ?? null,
    declarationValid: declarer ? declarer.penalty === 0 : null,
    lowestRoundScore: results.length ? Math.min(...results.map((r) => r.roundScore)) : null,
  };
}
