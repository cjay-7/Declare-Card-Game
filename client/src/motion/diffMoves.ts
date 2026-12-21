// client/src/motion/diffMoves.ts
// Where did each card go? Worked out from two consecutive game-state-update payloads by card
// id alone. Every card the client sees has a stable id, even face down (the server's
// hiddenCard() keeps it), so no new server events are needed and no rank ever leaks.
//
// The payload, as one viewer receives it:
// - players[i].hand: cards (face down ones carry only id + position), null for an empty slot;
// - discardPile: every pile card, face up;
// - drawnCard: the viewer's own drawn card only (null for everyone else);
// - drawnCardPlayer: who holds a drawn card (public), so others see a face-down card in a hold;
// - deckCount: the deck's size (deck itself is sent empty).
//
// Hints (buffered swap and penalty events) only label moves; correctness comes from the diff.
import type {
  Move,
  MoveHints,
  SlotRef,
  SwapHint,
} from "./types";

export interface DiffCard {
  id: string;
  rank?: string | null;
  suit?: string | null;
}

export interface DiffPlayer {
  id: string;
  hand?: ReadonlyArray<DiffCard | null | undefined>;
}

/** The parts of a game-state-update payload diffMoves reads. */
export interface DiffState {
  players?: ReadonlyArray<DiffPlayer>;
  discardPile?: ReadonlyArray<DiffCard | null | undefined>;
  gameStatus?: string;
  drawnCard?: DiffCard | null;
  drawnCardPlayer?: string | null;
  lastAction?: { type?: string; playerId?: string } | null;
}

type Loc =
  | { t: "slot"; seat: number; slot: number; pid: string }
  | { t: "pile" }
  | { t: "hold"; seat: number };

const seatOfId = (s: DiffState, pid: string | null | undefined) =>
  pid ? (s.players ?? []).findIndex((p) => p.id === pid) : -1;

/** Seat holding a drawn card, or -1. A drawnCard without drawnCardPlayer (offline mocks) is mine. */
function holdSeat(s: DiffState, meId: string): number {
  if (s.drawnCardPlayer) return seatOfId(s, s.drawnCardPlayer);
  return s.drawnCard?.id ? seatOfId(s, meId) : -1;
}

function locate(s: DiffState, meId: string): Map<string, Loc> {
  const map = new Map<string, Loc>();
  (s.players ?? []).forEach((p, seat) =>
    (p.hand ?? []).forEach((c, slot) => {
      if (c?.id) map.set(c.id, { t: "slot", seat, slot, pid: p.id });
    })
  );
  (s.discardPile ?? []).forEach((c) => {
    if (c?.id) map.set(c.id, { t: "pile" });
  });
  const hs = holdSeat(s, meId);
  if (s.drawnCard?.id && hs >= 0) map.set(s.drawnCard.id, { t: "hold", seat: hs });
  return map;
}

/** Same place: a slot counts as unchanged if its seat index or its player id is unchanged (reconnects rebind ids). */
function samePlace(a: Loc, b: Loc): boolean {
  if (a.t === "pile" && b.t === "pile") return true;
  if (a.t === "hold" && b.t === "hold") return a.seat === b.seat;
  if (a.t === "slot" && b.t === "slot") return a.slot === b.slot && (a.seat === b.seat || a.pid === b.pid);
  return false;
}

const hasFace = (c: DiffCard | null | undefined) => !!(c && c.rank && c.suit);

const ORDER: Record<string, number> = {
  reshuffle: 0,
  deal: 1,
  draw: 2,
  "replace-out": 3,
  eliminate: 3,
  discard: 4,
  "replace-in": 5,
  transfer: 6,
  swap: 6,
  penalty: 7,
};
const rank = (m: Move) => ORDER[m.kind === "replace" ? `replace-${m.leg}` : m.kind] ?? 9;

function dealMoves(next: DiffState): Move[] {
  const players = next.players ?? [];
  const width = Math.max(0, ...players.map((p) => p.hand?.length ?? 0));
  const moves: Move[] = [];
  let order = 0;
  for (let slot = 0; slot < width; slot++) {
    players.forEach((p, seat) => {
      const c = p.hand?.[slot];
      if (c?.id) moves.push({ kind: "deal", cardId: c.id, from: "deck", to: { seat, slot }, faceUpForMe: false, order: order++ });
    });
  }
  for (const c of next.discardPile ?? []) {
    if (c?.id) moves.push({ kind: "deal", cardId: c.id, from: "deck", to: "pile", faceUpForMe: false, order: order++ });
  }
  return moves;
}

const handIds = (s: DiffState) =>
  (s.players ?? []).flatMap((p) => (p.hand ?? []).filter((c): c is DiffCard => !!c?.id).map((c) => c.id));

/**
 * The moves between two payloads, as seen by `meId`. Returns [] when no card changed place
 * (the elimination's second emit, a reconnect that only rebinds player ids, a timer tick).
 */
export function diffMoves(
  prev: DiffState | null | undefined,
  next: DiffState | null | undefined,
  meId: string,
  hints: MoveHints = {}
): Move[] {
  if (!prev?.players || !next?.players) return [];
  if (next.gameStatus !== "playing" && next.gameStatus !== "ended") return [];

  // A fresh deal (waiting -> playing, or "play again" after a round ended): every slot from the deck
  if (next.gameStatus === "playing" && prev.gameStatus !== "playing") return dealMoves(next);
  if (prev.gameStatus !== "playing") return [];
  // Same status but every hand id is new: a new round dealt without a status change
  const prevHand = new Set(handIds(prev));
  const nextHand = handIds(next);
  if (next.gameStatus === "playing" && prevHand.size > 0 && nextHand.length > 0 && nextHand.every((id) => !prevHand.has(id)))
    return dealMoves(next);

  const pl = locate(prev, meId);
  const nl = locate(next, meId);
  const prevHold = holdSeat(prev, meId);
  const nextHold = holdSeat(next, meId);
  // An opponent's drawn card: a hold the viewer cannot see into
  const prevHoldHidden = prevHold >= 0 && !prev.drawnCard?.id;
  const moves: Move[] = [];

  const prevCard = (id: string) => {
    for (const p of prev.players ?? []) for (const c of p.hand ?? []) if (c?.id === id) return c;
    return undefined;
  };
  const nextCardAt = (seat: number, slot: number) => next.players?.[seat]?.hand?.[slot] ?? null;
  const prevHandLen = (seat: number) => {
    const pid = next.players?.[seat]?.id;
    const p = (pid && prev.players?.find((x) => x.id === pid)) || prev.players?.[seat];
    return p?.hand?.length ?? 0;
  };
  const seat = (pid?: string | null) => {
    const i = seatOfId(next, pid);
    return i >= 0 ? i : undefined;
  };
  const withActor = <M extends Move>(m: M, actor: number | undefined): M => (actor === undefined ? m : { ...m, actorSeat: actor });

  // Reshuffle: pile cards that left every place went back into the deck
  if (next.gameStatus === "playing") {
    const gone = (prev.discardPile ?? []).filter((c) => c?.id && !nl.has(c.id)).length;
    if (gone > 0) moves.push({ kind: "reshuffle", cardId: null, from: "pile", to: "deck", count: gone, faceUpForMe: false });
  }

  // Someone else drew: their hold fills with a card the viewer never sees
  if (nextHold >= 0 && !next.drawnCard?.id && nextHold !== prevHold)
    moves.push({ kind: "draw", cardId: null, from: "deck", to: { hold: nextHold }, faceUpForMe: false, actorSeat: nextHold });

  const swapActor = (a: SlotRef, b: SlotRef): number | undefined => {
    const pidAt = (r: SlotRef) => [next.players?.[r.seat]?.id, prev.players?.[r.seat]?.id];
    const matches = (h: SwapHint, x: SlotRef, y: SlotRef) =>
      pidAt(x).includes(h.card1PlayerId) && h.card1Index === x.slot && pidAt(y).includes(h.card2PlayerId) && h.card2Index === y.slot;
    const h = (hints.swaps ?? []).find((s) => matches(s, a, b) || matches(s, b, a));
    return h ? seat(h.powerUserId) : undefined;
  };
  const penaltyActor = (id: string, toSeat: number) => {
    const h = (hints.penalties ?? []).find((p) => p.cardId === id) ?? (hints.penalties ?? []).find((p) => seat(p.playerId) === toSeat);
    return h ? seat(h.playerId) : toSeat;
  };

  for (const [id, n] of nl) {
    const p = pl.get(id);
    if (p && samePlace(p, n)) continue;

    if (p?.t === "hold") {
      const mine = !!prev.drawnCard?.id && prev.drawnCard.id === id;
      if (n.t === "slot")
        moves.push({ kind: "replace", leg: "in", cardId: id, from: { hold: p.seat }, to: { seat: n.seat, slot: n.slot }, faceUpForMe: mine, actorSeat: p.seat });
      else if (n.t === "pile") moves.push({ kind: "discard", cardId: id, from: { hold: p.seat }, to: "pile", faceUpForMe: mine, actorSeat: p.seat });
      continue;
    }

    if (p?.t === "slot") {
      const from: SlotRef = { seat: p.seat, slot: p.slot };
      const faceUpForMe = hasFace(prevCard(id));
      if (n.t === "pile") {
        // The slot now holds the drawn card: a replace. Otherwise an elimination.
        const incoming = nextCardAt(p.seat, p.slot);
        const inc = incoming?.id ? pl.get(incoming.id) : undefined;
        const replaced = !!incoming?.id && (inc?.t === "hold" ? inc.seat === p.seat : !inc && prevHoldHidden && prevHold === p.seat);
        if (replaced) moves.push({ kind: "replace", leg: "out", cardId: id, from, to: "pile", faceUpForMe, actorSeat: p.seat });
        else {
          const la = next.lastAction;
          moves.push(withActor({ kind: "eliminate", cardId: id, from, to: "pile", faceUpForMe }, la?.type === "elimination" ? seat(la.playerId) : undefined));
        }
      } else if (n.t === "slot") {
        const to: SlotRef = { seat: n.seat, slot: n.slot };
        // Two cards traded places: the card now in my old slot came from my new slot
        const back = nextCardAt(p.seat, p.slot);
        const partner = back?.id ? pl.get(back.id) : undefined;
        const isSwap = !!partner && partner.t === "slot" && samePlace(partner, n);
        if (isSwap) moves.push(withActor({ kind: "swap", cardId: id, from, to, faceUpForMe }, swapActor(from, to)));
        else moves.push({ kind: "transfer", cardId: id, from, to, faceUpForMe, actorSeat: p.seat });
      }
      continue;
    }

    if (p) continue; // pile -> elsewhere: not a move the rules allow

    // A card the viewer had not seen before
    if (n.t === "hold") {
      moves.push({ kind: "draw", cardId: id, from: "deck", to: { hold: n.seat }, faceUpForMe: false, actorSeat: n.seat });
    } else if (n.t === "slot") {
      const to: SlotRef = { seat: n.seat, slot: n.slot };
      if (n.slot < prevHandLen(n.seat) && prevHoldHidden && prevHold === n.seat)
        moves.push({ kind: "replace", leg: "in", cardId: id, from: { hold: n.seat }, to, faceUpForMe: false, actorSeat: n.seat });
      else moves.push({ kind: "penalty", cardId: id, from: "deck", to, faceUpForMe: false, actorSeat: penaltyActor(id, n.seat) });
    } else if (n.t === "pile" && prevHoldHidden && nextHold !== prevHold) {
      moves.push({ kind: "discard", cardId: id, from: { hold: prevHold }, to: "pile", faceUpForMe: false, actorSeat: prevHold });
    }
  }

  return moves.map((m, i) => [m, i] as const).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map(([m]) => m);
}
