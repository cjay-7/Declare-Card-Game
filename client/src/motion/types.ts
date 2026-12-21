// client/src/motion/types.ts
// The card-motion contract. GameContext derives Moves from consecutive game-state-update
// payloads (diffMoves) and publishes them as MoveBatches (useCardMoves). The animator, the
// sound module and the Motion Lab all code against these types.
//
// Hidden information: a Move carries a card id and places, never a rank, suit or value.
// The ids are the opaque ones the server already sends for face-down cards.

/** A hand slot. `seat` is the index in gameState.players (never a player id: ids change on reconnect). */
export type SlotRef = { seat: number; slot: number };

/** The hold spot of a seat: where a drawn card sits until it is played (drawn over the seat's name plate). */
export type HoldRef = { hold: number };

/** Where a card flies from or to. */
export type Anchor = "deck" | "pile" | SlotRef | HoldRef;

export type MoveKind =
  | "deal"
  | "draw"
  | "discard"
  | "replace"
  | "eliminate"
  | "penalty"
  | "transfer"
  | "swap"
  | "reshuffle";

interface MoveBase {
  /**
   * The card's id. null only when the viewer never learns it: an opponent's draw (the deck
   * card goes face down to their hold) and a reshuffle (synthetic card backs).
   */
  cardId: string | null;
  from: Anchor;
  to: Anchor;
  /**
   * True only when the viewer's own DOM shows this card's face at the origin (my drawn card,
   * my own face-up slot card). Everything else flies face down.
   */
  faceUpForMe: boolean;
  /** Seat of the player who caused the move, when known. */
  actorSeat?: number;
}

/** A new round: deck to every slot (and to the pile for the first discard). `order` staggers the deal. */
export interface DealMove extends MoveBase {
  kind: "deal";
  cardId: string;
  from: "deck";
  to: SlotRef | "pile";
  order: number;
}

/** Deck to a hold. cardId is null when someone else drew (the viewer never sees the card). */
export interface DrawMove extends MoveBase {
  kind: "draw";
  from: "deck";
  to: HoldRef;
}

/** A drawn card played straight onto the pile. */
export interface DiscardMove extends MoveBase {
  kind: "discard";
  cardId: string;
  from: HoldRef;
  to: "pile";
}

/** A drawn card replaced a hand card: two legs, "in" (hold to slot) and "out" (slot to pile). */
export type ReplaceMove =
  | (MoveBase & { kind: "replace"; leg: "in"; cardId: string; from: HoldRef; to: SlotRef })
  | (MoveBase & { kind: "replace"; leg: "out"; cardId: string; from: SlotRef; to: "pile" });

/** A hand card eliminated onto the pile (the slot is left empty). */
export interface EliminateMove extends MoveBase {
  kind: "eliminate";
  cardId: string;
  from: SlotRef;
  to: "pile";
}

/** A penalty card dealt face down from the deck into a new slot. */
export interface PenaltyMove extends MoveBase {
  kind: "penalty";
  cardId: string;
  from: "deck";
  to: SlotRef;
}

/** One card moved to another slot (the card an eliminator gives after eliminating someone else's card). */
export interface TransferMove extends MoveBase {
  kind: "transfer";
  cardId: string;
  from: SlotRef;
  to: SlotRef;
}

/** One leg of two cards trading slots (Queen/King): a swap always comes as two SwapMoves. */
export interface SwapMove extends MoveBase {
  kind: "swap";
  cardId: string;
  from: SlotRef;
  to: SlotRef;
}

/** The pile (all but its top card) shuffled back into the deck. Synthetic backs: no card id. */
export interface ReshuffleMove extends MoveBase {
  kind: "reshuffle";
  cardId: null;
  from: "pile";
  to: "deck";
  /** How many cards went back. */
  count: number;
}

export type Move =
  | DealMove
  | DrawMove
  | DiscardMove
  | ReplaceMove
  | EliminateMove
  | PenaltyMove
  | TransferMove
  | SwapMove
  | ReshuffleMove;

/** One game-state-update's moves. seq increases by one per published (non-empty) batch. */
export interface MoveBatch {
  seq: number;
  moves: Move[];
}

/**
 * Hints buffered from the one-off events that arrive just before a state update. They only
 * label moves (who acted); which card went where always comes from the id diff.
 */
export interface SwapHint {
  powerUserId: string;
  power?: string;
  card1PlayerId: string;
  card1Index: number;
  card2PlayerId: string;
  card2Index: number;
}

export interface PenaltyHint {
  playerId: string;
  /** The penalty card's (hidden) id, when the event carried one. */
  cardId?: string;
}

export interface MoveHints {
  swaps?: SwapHint[];
  penalties?: PenaltyHint[];
}

// ---- Card motion presets ----

export type MotionPreset = "quick" | "showy";

export interface PresetSpec {
  /** Flight time of one move. */
  durationMs: number;
  /** Height of the flight's arc. */
  arcPx: number;
  /** Time of a face flip (rotateY). */
  flipMs: number;
  /** Peak tilt during the flight (0 = none). */
  tiltDeg: number;
  /** Overshoot at landing, as a fraction of the card size (0 = none). */
  overshoot: number;
}

// ---- DOM anchors ----

/** data-anchor on the deck, the pile, each seat block (and my panel) and each hold spot. */
export const DATA_ANCHOR = "data-anchor";
/** data-card-id on every rendered card: hand slots, the pile's top card, the drawn card. */
export const DATA_CARD_ID = "data-card-id";
/** data-pending on the drawn card while the server has not yet answered my replace/discard. */
export const DATA_PENDING = "data-pending";

/** Anchor attribute values. */
export const ANCHOR_DECK = "deck";
export const ANCHOR_PILE = "pile";
export const seatAnchor = (seat: number) => `seat:${seat}`;
export const holdAnchor = (seat: number) => `hold:${seat}`;

/** The data-anchor value of a non-slot anchor (a slot is found by data-slot-* or data-card-id). */
export function anchorValue(a: Anchor): string {
  if (a === "deck" || a === "pile") return a;
  if ("hold" in a) return holdAnchor(a.hold);
  return seatAnchor(a.seat);
}

export const isSlot = (a: Anchor): a is SlotRef => typeof a === "object" && "slot" in a;
export const isHold = (a: Anchor): a is HoldRef => typeof a === "object" && "hold" in a;
