// client/src/pages/MotionLab.tsx
// /motion-lab: one scripted round played on two mock tables side by side, Quick and Showy, so
// Jay can pick the card-motion feel. Uses the real planner, animator, anchors and sounds.
// Lazy-loaded from App.tsx (dev builds, or any build with ?lab).
import { useEffect, useMemo, useRef, useState } from "react";
import Card from "../components/Card";
import type { CardRank, CardSuit } from "../components/Card";
import { FlightLayer } from "../motion/FlightLayer";
import { prefersReducedMotion } from "../motion/animator";
import { PRESETS } from "../motion/presets";
import { MoveBusContext, createMoveBus } from "../motion/useCardMoves";
import type { MoveBus } from "../motion/useCardMoves";
import { holdAnchor, seatAnchor } from "../motion/types";
import type { MotionPreset, Move, MoveKind } from "../motion/types";
import { playSfx, unlockAudio } from "../sound/sfx";
import type { SfxName } from "../sound/sfx";
import { useSoundMuted } from "../sound/useSoundMuted";
import "../table.css";
import "./motionLab.css";

// ---- Mock table state ----

interface LabCard {
  id: string;
  rank: CardRank;
  suit: CardSuit;
}

interface LabSeat {
  name: string;
  slots: (LabCard | null)[];
  /** A drawn card held over the name plate (opponents: shown face down). */
  holding: LabCard | null;
}

interface LabState {
  deckCount: number;
  pile: LabCard[];
  seats: LabSeat[];
}

const RANKS: CardRank[] = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
const SUITS: CardSuit[] = ["hearts", "spades", "diamonds", "clubs"];
const NAMES = ["You", "Ada", "Bo", "Cy"];
const ME = 0;

function makeDeck(): LabCard[] {
  // A fixed shuffle, so both tables and every replay play the same round
  const cards: LabCard[] = [];
  let i = 0;
  for (let n = 0; n < 52; n++) {
    i = (i * 17 + 23) % 52;
    cards.push({ id: `lab-${n}`, rank: RANKS[i % 13], suit: SUITS[Math.floor(i / 13)] });
  }
  return cards;
}

const emptyState = (): LabState => ({
  deckCount: 52,
  pile: [],
  seats: NAMES.map((name) => ({ name, slots: [], holding: null })),
});

type Step = { label: string; run: (s: LabState, deck: LabCard[]) => { next: LabState; moves: Move[] } };

const clone = (s: LabState): LabState => ({
  deckCount: s.deckCount,
  pile: [...s.pile],
  seats: s.seats.map((x) => ({ ...x, slots: [...x.slots] })),
});

/** The scripted round. Each step returns the next state and the Moves that produced it. */
const SCRIPT: Step[] = [
  {
    label: "Deal",
    run: (s, deck) => {
      const next = clone(s);
      const moves: Move[] = [];
      let order = 0;
      for (let slot = 0; slot < 4; slot++) {
        for (let seat = 0; seat < 4; seat++) {
          const c = deck.pop()!;
          next.seats[seat].slots[slot] = c;
          moves.push({ kind: "deal", cardId: c.id, from: "deck", to: { seat, slot }, faceUpForMe: false, order: order++ });
        }
      }
      const first = deck.pop()!;
      next.pile.push(first);
      moves.push({ kind: "deal", cardId: first.id, from: "deck", to: "pile", faceUpForMe: false, order: order++ });
      next.deckCount = deck.length;
      return { next, moves };
    },
  },
  {
    label: "You draw",
    run: (s, deck) => {
      const next = clone(s);
      const c = deck.pop()!;
      next.seats[ME].holding = c;
      next.deckCount = deck.length;
      return { next, moves: [{ kind: "draw", cardId: c.id, from: "deck", to: { hold: ME }, faceUpForMe: false, actorSeat: ME }] };
    },
  },
  {
    label: "You discard",
    run: (s) => {
      const next = clone(s);
      const c = next.seats[ME].holding!;
      next.seats[ME].holding = null;
      next.pile.push(c);
      return { next, moves: [{ kind: "discard", cardId: c.id, from: { hold: ME }, to: "pile", faceUpForMe: true, actorSeat: ME }] };
    },
  },
  {
    label: "Ada draws (face down)",
    run: (s, deck) => {
      const next = clone(s);
      next.seats[1].holding = deck.pop()!;
      next.deckCount = deck.length;
      return { next, moves: [{ kind: "draw", cardId: null, from: "deck", to: { hold: 1 }, faceUpForMe: false, actorSeat: 1 }] };
    },
  },
  {
    label: "Ada replaces a card",
    run: (s) => {
      const next = clone(s);
      const seat = next.seats[1];
      const incoming = seat.holding!;
      const out = seat.slots[2]!;
      seat.holding = null;
      seat.slots[2] = incoming;
      next.pile.push(out);
      return {
        next,
        moves: [
          { kind: "replace", leg: "in", cardId: incoming.id, from: { hold: 1 }, to: { seat: 1, slot: 2 }, faceUpForMe: false, actorSeat: 1 },
          { kind: "replace", leg: "out", cardId: out.id, from: { seat: 1, slot: 2 }, to: "pile", faceUpForMe: false, actorSeat: 1 },
        ],
      };
    },
  },
  {
    label: "Bo eliminates",
    run: (s) => {
      const next = clone(s);
      const c = next.seats[2].slots[0]!;
      next.seats[2].slots[0] = null;
      next.pile.push(c);
      return { next, moves: [{ kind: "eliminate", cardId: c.id, from: { seat: 2, slot: 0 }, to: "pile", faceUpForMe: false, actorSeat: 2 }] };
    },
  },
  {
    label: "Cy takes a penalty",
    run: (s, deck) => {
      const next = clone(s);
      const c = deck.pop()!;
      const slot = next.seats[3].slots.length;
      next.seats[3].slots[slot] = c;
      next.deckCount = deck.length;
      return { next, moves: [{ kind: "penalty", cardId: c.id, from: "deck", to: { seat: 3, slot }, faceUpForMe: false, actorSeat: 3 }] };
    },
  },
  {
    label: "Queen swap: Ada and Cy",
    run: (s) => {
      const next = clone(s);
      const a = next.seats[1].slots[0]!;
      const b = next.seats[3].slots[1]!;
      next.seats[1].slots[0] = b;
      next.seats[3].slots[1] = a;
      return {
        next,
        moves: [
          { kind: "swap", cardId: a.id, from: { seat: 1, slot: 0 }, to: { seat: 3, slot: 1 }, faceUpForMe: false, actorSeat: ME },
          { kind: "swap", cardId: b.id, from: { seat: 3, slot: 1 }, to: { seat: 1, slot: 0 }, faceUpForMe: false, actorSeat: ME },
        ],
      };
    },
  },
  {
    label: "Reshuffle",
    run: (s) => {
      const next = clone(s);
      const count = next.pile.length - 1;
      next.pile = next.pile.slice(-1);
      next.deckCount += count;
      return { next, moves: [{ kind: "reshuffle", cardId: null, from: "pile", to: "deck", faceUpForMe: false, count }] };
    },
  },
];

const SOUND: Record<MoveKind, SfxName> = {
  deal: "deal",
  draw: "draw",
  discard: "place",
  replace: "place",
  eliminate: "eliminate",
  penalty: "penalty",
  transfer: "place",
  swap: "swap",
  reshuffle: "deal",
};

/** Time to leave between steps: the slower preset's flight plus its stagger. */
function stepGap(moves: Move[]): number {
  const showy = PRESETS.showy.durationMs;
  const stagger = Math.round(showy * 0.12);
  const deals = moves.filter((m) => m.kind === "deal").length;
  const backs = moves.find((m) => m.kind === "reshuffle") ? 5 : 0;
  return showy + Math.max(deals, backs) * stagger + 450;
}

// ---- Rendering ----

function Slot({ card, index, faceUp }: { card: LabCard | null; index: number; faceUp: boolean }) {
  if (!card) {
    return (
      <div className="lab-slot" data-slot-index={index}>
        <div className="uniform-card lab-empty" />
      </div>
    );
  }
  return (
    <div className="lab-slot" data-slot-index={index} data-card-id={card.id}>
      <Card suit={card.suit} rank={card.rank} isRevealed={faceUp} />
    </div>
  );
}

function SeatView({ seat, index }: { seat: LabSeat; index: number }) {
  const mine = index === ME;
  return (
    <div className={`lab-seat lab-seat--${index}`} data-anchor={seatAnchor(index)}>
      <div className="lab-plate" data-anchor={holdAnchor(index)}>
        {seat.name}
        {!mine && seat.holding && (
          <div className="lab-plate__held">
            <Card isRevealed={false} />
          </div>
        )}
      </div>
      <div className="lab-hand">
        {seat.slots.map((c, i) => (
          <Slot key={c?.id ?? `empty-${i}`} card={c} index={i} faceUp={false} />
        ))}
      </div>
    </div>
  );
}

function MockTable({ state, title }: { state: LabState; title: string }) {
  const myDrawn = state.seats[ME].holding;
  const top = state.pile[state.pile.length - 1] ?? null;
  return (
    <>
      <h2 className="lab-table__title">{title}</h2>
      <div className="lab-felt">
        {state.seats.map((s, i) => (
          <SeatView key={i} seat={s} index={i} />
        ))}
        <div className="lab-centre">
          <div className="lab-deck" data-anchor="deck">
            {state.deckCount > 0 ? <Card isRevealed={false} /> : <div className="uniform-card lab-empty" />}
            <span className="lab-count">{state.deckCount}</span>
          </div>
          {myDrawn && (
            <div className="lab-drawn" data-card-id={myDrawn.id}>
              <Card suit={myDrawn.suit} rank={myDrawn.rank} isRevealed />
            </div>
          )}
          <div className="lab-pile" data-anchor="pile" data-card-id={top?.id}>
            {top ? <Card suit={top.suit} rank={top.rank} isRevealed /> : <div className="uniform-card lab-empty" />}
          </div>
        </div>
      </div>
    </>
  );
}

function LabTable({
  bus,
  preset,
  state,
  withSound,
}: {
  bus: MoveBus;
  preset: MotionPreset;
  state: LabState;
  withSound: boolean;
}) {
  const scope = useRef<HTMLElement>(null);
  return (
    <MoveBusContext.Provider value={bus}>
      <section ref={scope} className="lab-table" aria-label={`${preset} card motion`}>
        <MockTable state={state} title={preset === "quick" ? "Quick" : "Showy"} />
      </section>
      <FlightLayer
        preset={preset}
        scope={scope}
        stateKey={state}
        onFlightStart={withSound ? (m) => playSfx(SOUND[m.kind]) : undefined}
      />
    </MoveBusContext.Provider>
  );
}

export default function MotionLab() {
  const buses = useMemo(() => ({ quick: createMoveBus(), showy: createMoveBus() }), []);
  const [state, setState] = useState<LabState>(emptyState);
  const [step, setStep] = useState(-1);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useSoundMuted();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reduced = useMemo(() => prefersReducedMotion(), []);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const play = () => {
    unlockAudio();
    if (timer.current) clearTimeout(timer.current);
    const deck = makeDeck();
    let s = emptyState();
    setState(s);
    setStep(-1);
    setPlaying(true);
    let i = 0;
    const next = () => {
      if (i >= SCRIPT.length) {
        setPlaying(false);
        timer.current = null;
        return;
      }
      const { next: ns, moves } = SCRIPT[i].run(s, deck);
      s = ns;
      // Publish first, then commit the state: the same order GameContext uses.
      buses.quick.publish(moves);
      buses.showy.publish(moves);
      setState(ns);
      setStep(i);
      i++;
      timer.current = setTimeout(next, stepGap(moves));
    };
    // Let the empty table commit before the deal
    timer.current = setTimeout(next, 250);
  };

  return (
    <main className="motion-lab">
      <header className="lab-bar">
        <h1 className="lab-bar__title">Motion Lab</h1>
        <p className="lab-bar__step" aria-live="polite">
          {step >= 0 ? `${step + 1}/${SCRIPT.length}: ${SCRIPT[step].label}` : "One scripted round, played on both tables at once."}
        </p>
        <div className="lab-bar__actions">
          <button type="button" className="lab-btn lab-btn--primary" onClick={play} disabled={playing}>
            {step < 0 ? "Play round" : "Replay"}
          </button>
          <button type="button" className="lab-btn" aria-pressed={muted} onClick={() => setMuted(!muted)}>
            {muted ? "Sound off" : "Sound on"}
          </button>
        </div>
        {reduced && <p className="lab-bar__note">Reduced motion is on in this browser, so no card flies.</p>}
      </header>
      <div className="lab-tables">
        <LabTable bus={buses.quick} preset="quick" state={state} withSound />
        <LabTable bus={buses.showy} preset="showy" state={state} withSound={false} />
      </div>
    </main>
  );
}
