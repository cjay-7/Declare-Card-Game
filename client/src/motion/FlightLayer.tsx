// client/src/motion/FlightLayer.tsx
// Mount once per table, inside the MoveBusContext provider. It keeps each published batch
// with a measurement of the layout the moves start from (taken at publish time, before React
// commits the new state), measures again after the commit, plans the flights and runs them in
// a fixed overlay portalled to <body>.
import { useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import { createPortal } from "react-dom";
import { FlightAnimator } from "./animator";
import type { FlightStartListener } from "./animator";
import { planFlights } from "./planFlights";
import type { PlanOptions } from "./planFlights";
import { PRESETS } from "./presets";
import { RectCache, makeLookup, measure } from "./rectCache";
import type { Snapshot } from "./rectCache";
import { DATA_CARD_ID } from "./types";
import type { MotionPreset, MoveBatch, PresetSpec } from "./types";
import { MoveBusContext, useCardMoves } from "./useCardMoves";
import "./motion.css";

export interface FlightLayerProps {
  /** "quick" | "showy", or a custom spec. */
  preset: MotionPreset | PresetSpec;
  /** Called once per flight when it takes off (also under reduced motion, where nothing flies). */
  onFlightStart?: FlightStartListener;
  /**
   * The element holding this table's cards and anchors (default: the whole document). Needed
   * when one page shows two tables, as the Motion Lab does.
   */
  scope?: RefObject<HTMLElement | null>;
  /**
   * Any value that changes with each committed game state (the state object itself is fine).
   * When it changes the rect cache re-measures, so vanished cards keep a fresh last rect even
   * after commits that moved nothing.
   */
  stateKey?: unknown;
  /** Planner tuning (stagger, reshuffle backs). */
  planOptions?: Omit<PlanOptions, "seq">;
}

type Pending = { batch: MoveBatch; before: Snapshot; sources: Map<string, Element> };

function attrEscape(v: string): string {
  return v.replace(/["\\]/g, "\\$&");
}

export function FlightLayer({ preset, onFlightStart, scope, stateKey, planOptions }: FlightLayerProps) {
  const bus = useContext(MoveBusContext);
  const [layer, setLayer] = useState<HTMLDivElement | null>(null);
  const [tick, setTick] = useState(0);
  const queue = useRef<Pending[]>([]);
  const animator = useRef<FlightAnimator | null>(null);
  const latest = useRef({ preset, onFlightStart, scope, planOptions });
  useEffect(() => {
    latest.current = { preset, onFlightStart, scope, planOptions };
  });

  const getRoot = (): ParentNode | null =>
    latest.current.scope?.current ?? (typeof document === "undefined" ? null : document);
  const cacheRef = useRef<RectCache | null>(null);
  if (!cacheRef.current) cacheRef.current = new RectCache(getRoot);

  // Before the commit: keep the batch with the layout it starts from, and a copy of every card
  // whose face the viewer saw at the origin.
  useCardMoves((batch) => {
    const root = getRoot();
    const before = measure(root);
    const sources = new Map<string, Element>();
    for (const m of batch.moves) {
      if (!m.faceUpForMe || !m.cardId || sources.has(m.cardId)) continue;
      const el = root?.querySelector(`[${DATA_CARD_ID}="${attrEscape(m.cardId)}"]`);
      if (el) sources.set(m.cardId, el.cloneNode(true) as Element);
    }
    queue.current.push({ batch, before, sources });
    setTick((t) => t + 1);
  });

  useLayoutEffect(() => {
    if (!layer) return;
    const a = new FlightAnimator(layer, {
      root: getRoot,
      onFlightStart: (m, f) => latest.current.onFlightStart?.(m, f),
    });
    animator.current = a;
    const cache = cacheRef.current!;
    cache.update();
    const detach = cache.attach();
    return () => {
      detach();
      a.destroy();
      if (animator.current === a) animator.current = null;
    };
  }, [layer]);

  // After the commit: measure the new layout, plan and fly.
  useLayoutEffect(() => {
    const a = animator.current;
    const cache = cacheRef.current!;
    if (!a) return;
    const after = measure(getRoot());
    const pending = queue.current.splice(0);
    const p = latest.current.preset;
    const spec = typeof p === "string" ? PRESETS[p] : p;
    for (const { batch, before, sources } of pending) {
      if (a.hasRun(batch.seq)) continue;
      const flights = planFlights(batch.moves, makeLookup(before, after, cache), spec, {
        ...latest.current.planOptions,
        seq: batch.seq,
      });
      a.run(batch.seq, flights, sources);
    }
    cache.update(after);
  }, [tick, stateKey, layer]);

  if (!bus || typeof document === "undefined") return null;
  return createPortal(<div className="flight-layer" ref={setLayer} aria-hidden="true" />, document.body);
}

export default FlightLayer;
