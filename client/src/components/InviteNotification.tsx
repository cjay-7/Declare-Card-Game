import "../pages/screens.css";
import { useState, useEffect, useRef } from "react";
import socket from "../socket";

interface Invite {
  fromDisplayName: string;
  fromUserId: string;
  roomId: string;
}

interface InviteNotificationProps {
  onJoin: (roomId: string) => void;
}

const DISMISS_MS = 15000;

export default function InviteNotification({ onJoin }: InviteNotificationProps) {
  const [invite, setInvite] = useState<Invite | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    const handleInvite = (data: Invite) => {
      setInvite(data);
      setElapsed(0);
    };

    socket.on("game-invite", handleInvite);
    return () => {
      socket.off("game-invite", handleInvite);
    };
  }, []);

  // Auto-dismiss countdown with progress tracking
  useEffect(() => {
    if (!invite) {
      if (intervalRef.current) clearInterval(intervalRef.current);
      return;
    }

    intervalRef.current = setInterval(() => {
      setElapsed((prev) => {
        if (prev >= DISMISS_MS) {
          setInvite(null);
          return 0;
        }
        return prev + 100;
      });
    }, 100);

    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, [invite]);

  if (!invite) return null;

  const remaining = Math.max(0, 100 - (elapsed / DISMISS_MS) * 100);

  return (
    <div className="invite" role="alert">
      <div className="invite__who">
        <span className="invite__avatar" aria-hidden="true">{invite.fromDisplayName[0]?.toUpperCase() ?? "?"}</span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <span className="invite__title">{invite.fromDisplayName} invited you to play</span>
          <span className="invite__room">Room {invite.roomId}</span>
        </div>
      </div>
      <div className="invite__actions">
        <button type="button" className="invite__btn invite__btn--no" onClick={() => setInvite(null)}>
          Not now
        </button>
        <button
          type="button"
          className="invite__btn invite__btn--yes"
          aria-label="Join Game"
          onClick={() => {
            onJoin(invite.roomId);
            setInvite(null);
          }}
        >
          JOIN
        </button>
      </div>
      <div className="invite__bar" aria-hidden="true">
        <div style={{ width: `${remaining}%` }} />
      </div>
    </div>
  );
}
