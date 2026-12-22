// client/src/sound/tableSounds.ts
// What the table plays, and when.
// - Card moves: one sound per flight take-off (FlightLayer onFlightStart), mapped by move kind.
//   The two legs of a swap or a replace sound once; dealt and reshuffled cards each tick, never
//   closer than DEAL_GAP_S apart (the `at` offset on the audio clock spaces them).
// - Not moves: yourTurn when the turn passes to me, tick once a second in the last 5 seconds of
//   my turn clock, win/lose once when the round ends. Each event plays at most once (refs guard
//   re-renders and StrictMode's double effects).
import { useEffect, useRef } from "react";
import { playSfx } from "./sfx";
import type { PlayOpts, SfxName } from "./sfx";
import type { Move, MoveKind } from "../motion/types";
import type { TurnTimerInfo } from "../models/Game";

export const MOVE_SOUND: Record<MoveKind, SfxName> = {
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

/** Least gap between two deal ticks, seconds. */
export const DEAL_GAP_S = 0.08;
/** Deal ticks queued further ahead than this are dropped (a huge burst never drags on). */
const MAX_DEAL_LAG_S = 1.2;

type Play = (name: SfxName, opts?: PlayOpts) => void;

/**
 * An onFlightStart handler that plays the move's sound. `key` is the flight key
 * (`<seq>:<index>[:<copy>]`), used to sound a batch's two-legged moves once.
 */
export function createMoveSoundPlayer(
  play: Play = playSfx,
  now: () => number = () => (typeof performance !== "undefined" ? performance.now() : Date.now()),
): (move: Move, flight: { key: string }) => void {
  let nextDealAt = 0; // ms, on `now`'s clock
  const sounded = new Set<string>();
  return (move, flight) => {
    const name = MOVE_SOUND[move.kind];
    if (!name) return;
    if (move.kind === "deal" || move.kind === "reshuffle") {
      const t = now();
      const at = Math.max(t, nextDealAt);
      const offset = (at - t) / 1000;
      if (offset > MAX_DEAL_LAG_S) return;
      nextDealAt = at + DEAL_GAP_S * 1000;
      play(name, offset > 0 ? { at: offset } : undefined);
      return;
    }
    const seq = flight.key.split(":")[0];
    const once = `${seq}:${move.kind}`;
    if (sounded.has(once)) return;
    sounded.add(once);
    if (sounded.size > 64) sounded.delete(sounded.values().next().value as string);
    play(name);
  };
}

/** Seconds of my turn clock in which each second ticks. */
export const TICK_FROM_S = 5;

export interface TableSoundsInput {
  /** The round is being played (not waiting, not ended). */
  playing: boolean;
  isMyTurn: boolean;
  myId: string | undefined;
  /** The server's turn clock (a new object with every state). */
  timer: TurnTimerInfo | null | undefined;
  /** Round over: did I win? null while not ended or while the winners are not known yet. */
  iWon: boolean | null;
  /** The round is over (gameStatus "ended"); win/lose plays once per ended round. */
  ended: boolean;
}

/** The table's non-move sounds: your turn, the last-5-seconds tick and win/lose. */
export function useTableSounds({ playing, isMyTurn, myId, timer, iWon, ended }: TableSoundsInput, play: Play = playSfx): void {
  const playRef = useRef(play);
  useEffect(() => {
    playRef.current = play;
  });

  // Your turn: once each time the turn passes to me
  const wasMyTurn = useRef(false);
  const myTurnNow = playing && isMyTurn;
  useEffect(() => {
    if (myTurnNow && !wasMyTurn.current) playRef.current("yourTurn");
    wasMyTurn.current = myTurnNow;
  }, [myTurnNow]);

  // Last 5 seconds of my clock: one tick per second (5, 4, 3, 2, 1)
  const lastTick = useRef<number | null>(null);
  const mine = playing && !!timer && !!myId && timer.playerId === myId;
  useEffect(() => {
    if (!mine || !timer) {
      lastTick.current = null;
      return;
    }
    const endsAt = Date.now() + timer.remainingMs;
    const check = () => {
      const left = endsAt - Date.now();
      const sec = Math.ceil(left / 1000);
      if (left <= 0 || sec > TICK_FROM_S) {
        if (sec > TICK_FROM_S) lastTick.current = null; // a fresh phase with time to spare
        return;
      }
      if (lastTick.current === null || sec < lastTick.current) {
        lastTick.current = sec;
        playRef.current("tick");
      }
    };
    check();
    const id = setInterval(check, 200);
    return () => clearInterval(id);
  }, [mine, timer]);

  // Round over: win or lose, once per round, as soon as the winners are known
  const resultPlayed = useRef(false);
  useEffect(() => {
    if (!ended) {
      resultPlayed.current = false;
      return;
    }
    if (resultPlayed.current || iWon === null) return;
    resultPlayed.current = true;
    playRef.current(iWon ? "win" : "lose");
  }, [ended, iWon]);
}
