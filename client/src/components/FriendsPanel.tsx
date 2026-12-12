import "../pages/screens.css";
import { useState, useEffect, useCallback } from "react";
import { useAuth } from "../contexts/AuthContext";
import { Drawer } from "@material-tailwind/react";
import { Icon } from "./Icon";

export interface Friend {
  id: string;
  friend_id: string;
  display_name: string;
  avatar_url?: string | null;
  isOnline: boolean;
}

export interface FriendRequest {
  id: string;
  from_id: string;
  display_name: string;
  created_at: string;
}

interface FriendsPanelProps {
  isOpen: boolean;
  onClose: () => void;
  roomId?: string;
  onInviteSent?: (friendId: string, friendName: string) => void;
  /** Share data owned by a parent (the lobby keeps the pending-request count in sync). */
  data?: FriendsData;
}

const API = import.meta.env.VITE_API_URL || "http://localhost:4000";

// Avatar colours come from the power palette; names pick one by their first letter.
const AVATAR_COLORS = ["--power-spy", "--power-skip", "--power-blind", "--power-zero", "--power-plain", "--power-peek"];
const avatarColor = (name: string) => `var(${AVATAR_COLORS[(name.codePointAt(0) ?? 0) % AVATAR_COLORS.length]})`;
const initialOf = (name: string) => (name[0] ?? "?").toUpperCase();

export interface FriendsData {
  friends: Friend[];
  requests: FriendRequest[];
  refresh: () => void;
  addFriend: (code: string) => Promise<{ ok: boolean; error?: string }>;
  respond: (id: string, status: "accepted" | "declined") => Promise<void>;
}

/** Friends and pending requests for the signed-in account, loaded while `enabled`. */
export function useFriends(enabled: boolean): FriendsData {
  const { token } = useAuth();
  const [friends, setFriends] = useState<Friend[]>([]);
  const [requests, setRequests] = useState<FriendRequest[]>([]);

  const headers = useCallback(
    () => ({ Authorization: `Bearer ${token}`, "Content-Type": "application/json" }),
    [token]
  );

  const fetchFriends = useCallback(async () => {
    if (!token) return;
    try {
      const res = await fetch(`${API}/api/friends`, { headers: headers() });
      if (res.ok) setFriends(await res.json());
    } catch {
      // offline: keep what we have
    }
  }, [token, headers]);

  const fetchRequests = useCallback(async () => {
    if (!token) return;
    try {
      const res = await fetch(`${API}/api/friends/requests`, { headers: headers() });
      if (res.ok) setRequests(await res.json());
    } catch {
      // offline: keep what we have
    }
  }, [token, headers]);

  const refresh = useCallback(() => {
    fetchFriends();
    fetchRequests();
  }, [fetchFriends, fetchRequests]);

  useEffect(() => {
    if (enabled) refresh();
  }, [enabled, refresh]);

  const addFriend = useCallback(
    async (code: string) => {
      const res = await fetch(`${API}/api/friends/add`, {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({ friendCode: code }),
      });
      const data = await res.json();
      return res.ok ? { ok: true } : { ok: false, error: data.error || "Failed to send request" };
    },
    [headers]
  );

  const respond = useCallback(
    async (id: string, status: "accepted" | "declined") => {
      await fetch(`${API}/api/friends/respond`, {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({ id, status }),
      });
      fetchRequests();
      if (status === "accepted") fetchFriends();
    },
    [headers, fetchRequests, fetchFriends]
  );

  return { friends, requests, refresh, addFriend, respond };
}

function Avatar({ name, size, online }: { name: string; size?: "sm"; online?: boolean }) {
  return (
    <span
      className={`dc-avatar${size === "sm" ? " dc-avatar--sm" : ""}`}
      style={{ backgroundColor: avatarColor(name) }}
      aria-hidden="true"
    >
      {initialOf(name)}
      {online !== undefined && <span className="dc-dot" data-online={online} />}
    </span>
  );
}

interface FriendsContentProps {
  data: FriendsData;
  roomId?: string;
  onInviteSent?: (friendId: string, friendName: string) => void;
}

/** The friends UI without a frame: friend code, add by code, request card, tabs and rows. */
export function FriendsContent({ data, roomId, onInviteSent }: FriendsContentProps) {
  const { user } = useAuth();
  const { friends, requests, addFriend, respond } = data;
  const [tab, setTab] = useState<"friends" | "requests">("friends");
  const [addCode, setAddCode] = useState("");
  const [addStatus, setAddStatus] = useState<"" | "loading" | "success" | "error">("");
  const [addError, setAddError] = useState("");
  const [invited, setInvited] = useState<string[]>([]);
  const [copied, setCopied] = useState(false);

  async function handleAddFriend(e: React.FormEvent) {
    e.preventDefault();
    const code = addCode.trim().replace(/^#/, "");
    if (!code) return;
    setAddStatus("loading");
    setAddError("");
    try {
      const result = await addFriend(code);
      if (result.ok) {
        setAddStatus("success");
        setAddCode("");
        setTimeout(() => setAddStatus(""), 2000);
      } else {
        setAddStatus("error");
        setAddError(result.error ?? "Failed to send request");
      }
    } catch {
      setAddStatus("error");
      setAddError("Failed to send request");
    }
  }

  function handleInvite(friend: Friend) {
    if (!roomId) return;
    import("../socket").then(({ default: socket }) => {
      socket.emit("send-game-invite", { roomId, toUserId: friend.friend_id });
    });
    setInvited((prev) => [...prev, friend.friend_id]);
    onInviteSent?.(friend.friend_id, friend.display_name);
  }

  async function copyCode() {
    if (!user?.friendCode) return;
    try {
      await navigator.clipboard.writeText(`#${user.friendCode}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // clipboard blocked: the code is on screen to read out
    }
  }

  const firstRequest = requests[0];

  const requestActions = (r: FriendRequest) => (
    <>
      <button
        type="button"
        className="dc-icon-btn dc-icon-btn--ring"
        aria-label="Decline"
        title={`Decline ${r.display_name}`}
        onClick={() => respond(r.id, "declined")}
      >
        <Icon name="cross" size={18} />
      </button>
      <button type="button" className="dc-btn dc-btn-primary" onClick={() => respond(r.id, "accepted")}>
        Accept
      </button>
    </>
  );

  return (
    <div className="friends">
      {user?.friendCode && (
        <div className="friends-code">
          <div>
            <span className="friends-code__label">Your friend code</span>
            <span className="friends-code__value">#{user.friendCode}</span>
          </div>
          <button type="button" className="dc-btn dc-btn-outline" onClick={copyCode}>
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
      )}

      <form className="friends-add" onSubmit={handleAddFriend}>
        <label htmlFor="friend-code-input" className="dc-sr-only">Friend code</label>
        <input
          id="friend-code-input"
          type="text"
          className={`dc-input font-mono${addStatus === "error" ? " dc-input--error" : ""}`}
          value={addCode}
          onChange={(e) => { setAddCode(e.target.value.toUpperCase()); setAddStatus(""); setAddError(""); }}
          placeholder="Add by friend code"
          autoComplete="off"
        />
        <button
          type="submit"
          className="dc-btn dc-btn-primary"
          disabled={addStatus === "loading" || !addCode.trim()}
          aria-label="Add friend"
        >
          {addStatus === "loading" ? "Sending…" : "Add"}
        </button>
      </form>
      {addStatus === "error" && <p className="friends-status" data-kind="error" role="alert">{addError}</p>}
      {addStatus === "success" && <p className="friends-status" data-kind="ok" role="status">Friend request sent!</p>}

      {tab === "friends" && firstRequest && (
        <div className="friends-request">
          <Avatar name={firstRequest.display_name} size="sm" />
          <span className="friends-request__text"><strong>{firstRequest.display_name}</strong> wants to be friends</span>
          {requestActions(firstRequest)}
        </div>
      )}

      <div className="friends-tabs" role="tablist" aria-label="Friends and requests">
        <button
          type="button" role="tab" id="friends-tab-friends" aria-selected={tab === "friends"} aria-controls="friends-panel"
          className="dc-tab" onClick={() => setTab("friends")}
        >
          Friends · {friends.length}
        </button>
        <button
          type="button" role="tab" id="friends-tab-requests" aria-selected={tab === "requests"} aria-controls="friends-panel"
          className="dc-tab" onClick={() => setTab("requests")}
        >
          Requests · {requests.length}
        </button>
      </div>

      <div id="friends-panel" role="tabpanel" aria-labelledby={`friends-tab-${tab}`}>
        {tab === "friends" ? (
          friends.length === 0 ? (
            <p className="friends-empty">No friends yet. Add some!</p>
          ) : (
            <ul className="friends-list">
              {friends.map((f) => (
                <li key={f.friend_id} className="friends-row">
                  <Avatar name={f.display_name} online={f.isOnline} />
                  <div className="friends-row__body">
                    <span className="friends-row__name">{f.display_name}</span>
                    <span className="friends-row__status">{f.isOnline ? "Online" : "Offline"}</span>
                  </div>
                  {roomId &&
                    (invited.includes(f.friend_id) ? (
                      <span className="friends-invited"><Icon name="check" size={14} />Invited</span>
                    ) : (
                      <button
                        type="button"
                        className={`dc-btn ${f.isOnline ? "dc-btn-primary" : "dc-btn-outline"}`}
                        onClick={() => handleInvite(f)}
                      >
                        Invite
                      </button>
                    ))}
                </li>
              ))}
            </ul>
          )
        ) : requests.length === 0 ? (
          <p className="friends-empty">No pending requests.</p>
        ) : (
          <ul className="friends-list">
            {requests.map((r) => (
              <li key={r.id} className="friends-row">
                <Avatar name={r.display_name} />
                <div className="friends-row__body">
                  <span className="friends-row__name">{r.display_name}</span>
                  <span className="friends-row__status">Wants to be friends</span>
                </div>
                {requestActions(r)}
              </li>
            ))}
          </ul>
        )}
      </div>

      {!roomId && <p className="friends-hint">Invite friends once you're in a room.</p>}
    </div>
  );
}

export default function FriendsPanel({ isOpen, onClose, roomId, onInviteSent, data }: FriendsPanelProps) {
  const own = useFriends(isOpen && !data);
  const shared = data ?? own;

  return (
    <Drawer open={isOpen} onOpenChange={(open) => { if (!open) onClose(); }}>
      <Drawer.Overlay lockScroll className="dc-overlay">
        <Drawer.Panel placement="right" className="friends-drawer">
          <div className="friends-drawer__head">
            <h2 className="friends-drawer__title">Friends</h2>
            <Drawer.DismissTrigger as="button" type="button" className="dc-icon-btn dc-icon-btn--solid" aria-label="Close">
              <Icon name="cross" size={20} />
            </Drawer.DismissTrigger>
          </div>
          <FriendsContent data={shared} roomId={roomId} onInviteSent={onInviteSent} />
        </Drawer.Panel>
      </Drawer.Overlay>
    </Drawer>
  );
}
