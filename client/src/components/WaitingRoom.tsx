// client/src/components/WaitingRoom.tsx - the pre-game screen (design handoff v3).
//
// Phone (< 768px): room code on top, the six seats on the same circle the game uses
// (layoutTable(w, h, 6)), `n/6 seated`, and Start Game (host) or "Waiting for {host} to start"
// at the bottom. The invite list sits behind an "Invite friends" toggle.
// 768px and up: two columns. Left: room code, invite list, Start Game. Right: the seat circle.
// It renders from `players`, so a seated player joining or leaving updates it live.
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link, useInRouterContext } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { FriendsContent, useFriends } from "./FriendsPanel";
import NamePlate from "./NamePlate";
import Wordmark from "./Wordmark";
import { Icon } from "./Icon";
import { blockSize, cardH, deckBlockSize, layoutTable, viewParams } from "../utils/tableLayout";
import "../pages/screens.css";
import "./waitingRoom.css";

/** The server caps a room at six players. */
export const MAX_SEATS = 6;
const MIN_TO_START = 2;
const WIDE_MIN = 768;
/** Wide but short windows (landscape phones) keep the invite list behind the toggle: inline it would be a sliver. */
const INLINE_INVITE_MIN_H = 600;
/** Phone: space kept above the first seat row. */
const PHONE_TOP_GAP = 8;
/** Smallest scale the circle may shrink to before it is allowed to crowd. */
const MIN_SCALE = 0.5;

export interface WaitingPlayer {
  id: string;
  name: string;
  isHost?: boolean;
}

export interface WaitingRoomProps {
  roomId: string;
  /** Everyone in the room, in join order. */
  players: WaitingPlayer[];
  /** Your socket id (a player's `id`). */
  myId?: string;
  /** Only the host may start; the board passes its existing host check. */
  isHost: boolean;
  /** Called when the host presses Start Game (the board's existing start handler). */
  onStart: () => void;
  /** Top-bar menu (Leave room, How to play), owned by the board. */
  menu?: React.ReactNode;
}

interface Size { w: number; h: number }

/** Element size via ResizeObserver; the window size until it is measured (first paint, tests). */
function useElementSize(el: HTMLElement | null): Size {
  const read = (): Size => ({
    w: Math.floor(el?.clientWidth || (typeof window === "undefined" ? 0 : window.innerWidth) || 390),
    h: Math.floor(el?.clientHeight || (typeof window === "undefined" ? 0 : window.innerHeight) || 844),
  });
  const [size, setSize] = useState<Size>(read);
  useLayoutEffect(() => {
    const update = () => {
      const next = read();
      setSize((prev) => (prev.w === next.w && prev.h === next.h ? prev : next));
    };
    update();
    if (el && typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver(update);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [el]);
  return size;
}

const px = (n: number) => `${Math.round(n)}px`;

function SeatBlock({ cardW, filled, children }: { cardW: number; filled: boolean; children?: React.ReactNode }) {
  return (
    <div className="wr-seat__block" data-filled={filled ? "true" : "false"} aria-hidden={filled ? undefined : "true"}>
      <div
        className="wr-seat__grid"
        aria-hidden="true"
        style={{ ["--wr-card-w" as string]: px(cardW), ["--wr-card-h" as string]: px(cardH(cardW)) }}
      >
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className="wr-seat__card" />
        ))}
      </div>
      {children}
    </div>
  );
}

function SaveAccountLink({ className }: { className?: string }) {
  const inRouter = useInRouterContext();
  const text = "Save account to invite friends";
  return inRouter ? (
    <Link to="/register" className={className}>{text}</Link>
  ) : (
    <a href="/register" className={className}>{text}</a>
  );
}

export const WaitingRoom: React.FC<WaitingRoomProps> = ({ roomId, players, myId, isHost, onStart, menu }) => {
  const { user } = useAuth();
  const registered = !!user && !user.isGuest;

  const [rootEl, setRootEl] = useState<HTMLDivElement | null>(null);
  const [stageEl, setStageEl] = useState<HTMLDivElement | null>(null);
  const root = useElementSize(rootEl);
  const stage = useElementSize(stageEl);
  const wide = root.w >= WIDE_MIN;

  const [copied, setCopied] = useState<"" | "ok" | "fail">("");
  const copyTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(copyTimer.current), []);
  const copyCode = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(roomId);
      setCopied("ok");
    } catch {
      setCopied("fail");
    }
    clearTimeout(copyTimer.current);
    copyTimer.current = setTimeout(() => setCopied(""), 2000);
  }, [roomId]);

  const [inviteOpen, setInviteOpen] = useState(false);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const inlineInvite = wide && root.h >= INLINE_INVITE_MIN_H;
  const showList = registered && (inlineInvite || inviteOpen);
  const friends = useFriends(showList);
  const closeInvite = useCallback(() => {
    setInviteOpen(false);
    toggleRef.current?.focus();
  }, []);
  const sheetOpen = inviteOpen && !inlineInvite && registered;
  useEffect(() => {
    if (!sheetOpen) return;
    closeRef.current?.focus();
    // Document level: the focused row button may unmount (Invite becomes Invited) and drop focus to the body.
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeInvite();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [sheetOpen, closeInvite]);

  // ---- Seats: the same circle the table uses, always for six ----
  // The seats are decoration (nothing to tap), so when the circle does not fit at full size it is
  // laid out on a larger virtual table and scaled down uniformly instead of overflowing.
  const topPad = viewParams(stage.w, stage.h).top;
  // Wide: the circle fills the right side under the top bar, so the first row starts at the formula's own top.
  const topGap = wide ? topPad : PHONE_TOP_GAP;
  const { layout, scale } = useMemo(() => {
    const vh = (s: number) => (stage.h - topGap) / s + topPad;
    let s = 1;
    for (; s >= MIN_SCALE; s = Math.round((s - 0.025) * 1000) / 1000) {
      const l = layoutTable(stage.w / s, vh(s), MAX_SEATS);
      if (l.fit !== "overflow") return { layout: l, scale: s };
    }
    return { layout: layoutTable(stage.w / MIN_SCALE, vh(MIN_SCALE), MAX_SEATS), scale: MIN_SCALE };
  }, [stage.w, stage.h, topGap, topPad]);
  const circleTop = topGap - topPad * scale;
  const circleH = (stage.h - topGap) / scale + topPad;
  const block = blockSize(layout.cardW);
  const youBlock = blockSize(layout.youCardW);
  const deckBox = deckBlockSize(layout.deck.cardW);
  const badge = Math.max(64, Math.min(96, deckBox.w, deckBox.h));

  const myIndex = players.findIndex((p) => p.id === myId);
  const me = myIndex >= 0 ? players[myIndex] : undefined;
  const others = myIndex >= 0 ? [...players.slice(myIndex + 1), ...players.slice(0, myIndex)] : players;
  const host = players.find((p) => p.isHost);
  const seated = players.length;
  const openCount = Math.max(0, MAX_SEATS - seated);
  const canStart = isHost && seated >= MIN_TO_START;

  const plate = (p: WaitingPlayer, mine: boolean) => (
    <NamePlate
      name={`${mine ? "You" : p.name}${p.isHost ? " · host" : ""}`}
      playerId={p.id}
      isActive={false}
    />
  );

  const seatStyle = (cx: number, cy: number, w: number, h: number): React.CSSProperties => ({
    left: px(cx - w / 2),
    top: px(cy - h / 2),
    width: px(w),
    height: px(h),
  });

  const codeBlock = (
    <section className="wr-code" aria-label="Room code">
      <span className="wr-code__label">ROOM CODE</span>
      <span className="wr-code__value">{roomId}</span>
      <div className="wr-code__row">
        <button type="button" className="dc-btn dc-btn-outline wr-btn" aria-label="Copy room code" onClick={copyCode}>
          <Icon name="copy" size={16} />
          {copied === "ok" ? "Copied" : copied === "fail" ? "Copy failed" : "Copy code"}
        </button>
        {!inlineInvite &&
          (registered ? (
            <button
              ref={toggleRef}
              type="button"
              className="dc-btn dc-btn-quiet wr-btn"
              aria-expanded={inviteOpen}
              aria-controls="wr-invite-sheet"
              onClick={() => setInviteOpen((o) => !o)}
            >
              <Icon name="users" size={16} />
              Invite friends
            </button>
          ) : (
            <SaveAccountLink className="dc-btn dc-btn-quiet wr-btn" />
          ))}
      </div>
      <span role="status" className="dc-sr-only">
        {copied === "ok" ? "Room code copied" : copied === "fail" ? "Could not copy; read the code out instead" : ""}
      </span>
    </section>
  );

  const invitePanel = (
    <section className="wr-invite" aria-label="Invite friends">
      <h2 className="wr-invite__title">Invite friends</h2>
      {registered ? (
        <div className="wr-invite__body">
          <FriendsContent data={friends} roomId={roomId} />
        </div>
      ) : (
        <SaveAccountLink className="dc-link wr-invite__save" />
      )}
    </section>
  );

  const statusLine = canStart
    ? openCount > 0
      ? `Room for ${openCount} more · you can start now`
      : "Room is full · you can start now"
    : openCount > 0
      ? `Room for ${openCount} more`
      : "Room is full";

  const foot = (
    <footer className="wr-foot">
      <p className="wr-foot__status">{statusLine}</p>
      {isHost ? (
        <>
          <button
            type="button"
            className="dc-btn dc-btn-primary dc-btn--lg dc-btn--block dc-btn--display wr-start"
            disabled={!canStart}
            aria-describedby="wr-start-note"
            onClick={onStart}
          >
            Start Game
          </button>
          <p id="wr-start-note" className="wr-foot__note">
            {canStart ? "Only the host can start" : "Only the host can start · needs at least 2 players"}
          </p>
        </>
      ) : (
        <p className="wr-foot__wait">Waiting for {host?.name ?? "the host"} to start</p>
      )}
    </footer>
  );

  return (
    <div ref={setRootEl} className="table-root wr" data-wide={wide ? "true" : undefined}>
      <header className="table-topbar">
        <Wordmark size="sm" showMark={false} />
        <div className="table-topbar__right">{menu}</div>
      </header>

      <div className="wr__body">
        {codeBlock}
        {inlineInvite && invitePanel}
        <div className="wr__stage" ref={setStageEl}>
          <div
            className="wr__circle"
            style={{
              top: px(circleTop),
              width: px(stage.w / scale),
              height: px(circleH),
              transform: `scale(${scale})`,
            }}
          >
            <ul className="wr-seats" aria-label="Seats">
              {others.slice(0, MAX_SEATS - 1).map((p, i) => (
                <li
                  key={p.id}
                  className="wr-seat"
                  style={seatStyle(layout.seats[i].cx, layout.seats[i].cy, block.w, block.h)}
                >
                  <SeatBlock cardW={layout.cardW} filled>
                    {plate(p, false)}
                  </SeatBlock>
                </li>
              ))}
              {Array.from({ length: Math.max(0, MAX_SEATS - 1 - others.length) }, (_, k) => {
                const i = others.length + k;
                return (
                  <li
                    key={`open-${i}`}
                    className="wr-seat"
                    style={seatStyle(layout.seats[i].cx, layout.seats[i].cy, block.w, block.h)}
                  >
                    <SeatBlock cardW={layout.cardW} filled={false}>
                      <span className="wr-seat__open">Open seat</span>
                    </SeatBlock>
                  </li>
                );
              })}
              <li
                className="wr-seat wr-seat--you"
                style={seatStyle(layout.zone.x + layout.zone.w / 2, layout.zone.y + layout.zone.h / 2, youBlock.w, youBlock.h)}
              >
                <SeatBlock cardW={layout.youCardW} filled>
                  {me ? plate(me, true) : <span className="wr-seat__open">You</span>}
                </SeatBlock>
              </li>
            </ul>
            <div
              className="wr-count"
              style={{ left: px(layout.deck.cx - badge / 2), top: px(layout.deck.cy - badge / 2), width: px(badge), height: px(badge) }}
            >
              <p className="wr-count__text">
                <strong>{seated}/{MAX_SEATS}</strong> seated
              </p>
            </div>
          </div>
        </div>
        {foot}
      </div>

      {sheetOpen && (
        <div
          id="wr-invite-sheet"
          role="dialog"
          aria-label="Invite friends"
          className="wr-sheet"
        >
          <div className="wr-sheet__head">
            <h2 className="wr-invite__title">Invite friends</h2>
            <button
              ref={closeRef}
              type="button"
              className="dc-icon-btn dc-icon-btn--solid"
              aria-label="Close invite list"
              onClick={closeInvite}
            >
              <Icon name="cross" size={20} />
            </button>
          </div>
          <div className="wr-sheet__body">
            <FriendsContent data={friends} roomId={roomId} />
          </div>
        </div>
      )}
    </div>
  );
};

export default WaitingRoom;
