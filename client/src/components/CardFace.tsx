import React from "react";
import type { CardRank, CardSuit } from "./Card";
import type { CardFaceProps } from "../skins/types";
import peekArt from "../assets/cards/peek-7-8.svg";
import spyArt from "../assets/cards/spy-9-10.svg";
import skipArt from "../assets/cards/skip-jack.svg";
import blindArt from "../assets/cards/blind-swap-queen.svg";
import seenArt from "../assets/cards/seen-swap-king.svg";
import zeroArt from "../assets/cards/red-king-zero.svg";

export type PowerKind =
  | "plain"
  | "peek"
  | "spy"
  | "skip"
  | "blind"
  | "seen"
  | "zero";

const POWER_ART: Record<Exclude<PowerKind, "plain">, string> = {
  peek: peekArt,
  spy: spyArt,
  skip: skipArt,
  blind: blindArt,
  seen: seenArt,
  zero: zeroArt,
};

const POWER_LABEL: Record<PowerKind, string> = {
  plain: "NO POWER",
  peek: "PEEK YOURS",
  spy: "SPY THEIRS",
  skip: "SKIP NEXT",
  blind: "BLIND SWAP",
  seen: "SEEN SWAP",
  zero: "RED KING",
};

// U+FE0E asks for the text glyph, so iOS never swaps in the emoji version.
const SUIT_GLYPH: Record<CardSuit, string> = {
  hearts: "♥︎",
  diamonds: "♦︎",
  clubs: "♣︎",
  spades: "♠︎",
};

const POINTS: Record<CardRank, number> = {
  A: 1, "2": 2, "3": 3, "4": 4, "5": 5, "6": 6, "7": 7, "8": 8, "9": 9,
  "10": 10, J: 11, Q: 12, K: 13,
};

/** Which power (and so which colour) a card carries. */
export function powerKind(rank: CardRank, suit: CardSuit): PowerKind {
  switch (rank) {
    case "7":
    case "8":
      return "peek";
    case "9":
    case "10":
      return "spy";
    case "J":
      return "skip";
    case "Q":
      return "blind";
    case "K":
      return suit === "hearts" || suit === "diamonds" ? "zero" : "seen";
    default:
      return "plain";
  }
}

/** Round-score value of a card: red kings are worth nothing, black kings 13. */
export function pointsFor(rank: CardRank, suit: CardSuit): number {
  if (rank === "K" && (suit === "hearts" || suit === "diamonds")) return 0;
  return POINTS[rank];
}


/**
 * Face-up card art. Sized in em: the root's font-size is the card width / 18, so
 * it scales with --card-w. The frame is coloured by suit (charcoal for clubs/spades, suit-red
 * for hearts/diamonds) and the suit glyph is bare, the same size as the rank. Under 120px
 * wide (a container query in index.css) every part stays and the sizes switch to the
 * compact set.
 * It is decorative: the Card wrapper carries the accessible name.
 */
const CardFace: React.FC<Pick<CardFaceProps, "suit" | "rank" | "powerless">> = ({ suit, rank, powerless = false }) => {
  const kind = powerKind(rank, suit);
  // Only an action can be dead in a hand; plain cards have none and a red king's 0 is its score.
  const crossed = powerless && kind !== "plain" && kind !== "zero";
  const isRedSuit = suit === "hearts" || suit === "diamonds";

  return (
    <div
      className="card-face"
      data-power={kind}
      data-powerless={crossed ? "" : undefined}
      data-frame={isRedSuit ? "red" : "charcoal"}
      style={{ ["--card-frame" as string]: isRedSuit ? "var(--suit-red)" : "var(--card-charcoal)" }}
      aria-hidden="true"
    >
      <div className="card-face__field" style={{ background: `var(--power-${kind})` }}>
        <div className="card-face__top">
          <span className="card-face__rank font-display">{rank}</span>
          <span
            className="card-face__suit"
            style={{ color: isRedSuit ? "var(--suit-red-on-field)" : "var(--suit-black)" }}
          >
            {SUIT_GLYPH[suit]}
          </span>
        </div>
        <span className="card-face__label">{POWER_LABEL[kind]}</span>
        {kind === "plain" ? (
          <span className="card-face__numeral font-display">{rank}</span>
        ) : (
          <span className="card-face__art-box">
            <img className="card-face__art" src={POWER_ART[kind]} alt="" draggable={false} />
            {crossed && <span className="card-face__slash" />}
          </span>
        )}
        <span className="card-face__pts">{pointsFor(rank, suit)} PTS</span>
      </div>
    </div>
  );
};

export default CardFace;
