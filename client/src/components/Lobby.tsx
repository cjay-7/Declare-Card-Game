import "../pages/screens.css";
import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useGameContext } from "../contexts/GameContext";
import { useAuth } from "../contexts/AuthContext";
import VerifyEmailBanner from "./VerifyEmailBanner";
import { Icon } from "./Icon";
import ActiveGameBanner from "./ActiveGameBanner";
import GameInstructionsModal from "./GameInstructionsModal";
import FriendsPanel, { FriendsContent, useFriends } from "./FriendsPanel";
import InviteNotification from "./InviteNotification";
import socket from "../socket";
import { renameDisplayName, type ProfileUser } from "../utils/profileApi";

interface LobbyProps {
  onJoinRoom: (roomId: string, playerName: string) => void;
  onLogout: () => void;
}

const CODE_LENGTH = 6;
// The server rejects a 7th player with this exact message (join-room cap)
const TABLE_FULL_MESSAGE = "This table is full (6 players max)";

const generateRandomRoomId = () => Math.random().toString(36).substring(2, 8).toUpperCase().padEnd(CODE_LENGTH, "X");

// >= 768px is the two-column layout; below it the phone layout with a friends drawer
function useWide() {
  const query = "(min-width: 768px)";
  const supported = typeof window !== "undefined" && typeof window.matchMedia === "function";
  const [wide, setWide] = useState(() => (supported ? window.matchMedia(query).matches : false));
  useEffect(() => {
    if (!supported) return;
    const mq = window.matchMedia(query);
    const onChange = () => setWide(mq.matches);
    onChange();
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, [supported]);
  return wide;
}

const PencilIcon = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
    <path d="M4 20h4L19 9l-4-4L4 16v4z" />
  </svg>
);

const Lobby = ({ onJoinRoom, onLogout }: LobbyProps) => {
  const [roomId, setRoomId] = useState("");
  const [roomError, setRoomError] = useState("");
  const [codeFocused, setCodeFocused] = useState(false);
  const [isInstructionsOpen, setIsInstructionsOpen] = useState(false);
  const [isFriendsOpen, setIsFriendsOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const { setPlayerName } = useGameContext();
  const { user, token: authToken } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const wide = useWide();

  // Inline rename of the display name
  const [isEditingName, setIsEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState("");
  const [nameError, setNameError] = useState("");
  const [savingName, setSavingName] = useState(false);
  // Overrides user.displayName right after a rename, until AuthContext picks up the change
  const [nameOverride, setNameOverride] = useState<string | null>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const editButtonRef = useRef<HTMLButtonElement>(null);

  const isGuest = !!user?.isGuest;
  const isMockMode = socket.getMode() === "mock";
  const friendsEnabled = !!user && !isGuest && !isMockMode;
  const friends = useFriends(friendsEnabled);
  const pendingRequests = friends.requests.length;

  // A join that the server refused (table full). The text can arrive as a route state
  // (`navigate("/lobby", { state: { joinError } })` after the game screen is left) or as a
  // socket `error` while the lobby is still showing.
  const [joinError, setJoinError] = useState<string>(() => {
    const fromRoute = (location.state as { joinError?: string } | null)?.joinError;
    return typeof fromRoute === "string" ? fromRoute : "";
  });
  useEffect(() => {
    const onError = (e: { message?: string } | string) => {
      const message = typeof e === "string" ? e : e?.message;
      if (message === TABLE_FULL_MESSAGE) setJoinError(message);
    };
    socket.on("error", onError);
    return () => {
      socket.off("error", onError);
    };
  }, []);

  // `auth-user-updated` (window CustomEvent, detail = the updated user object) is dispatched
  // after the profile changes. Lobby uses it to refresh the shown name immediately; the
  // AuthContext owner should add a listener that replaces its `user` state with event.detail.
  useEffect(() => {
    const onUserUpdated = (e: Event) => {
      const detail = (e as CustomEvent<ProfileUser>).detail;
      if (detail?.displayName) setNameOverride(detail.displayName);
    };
    window.addEventListener("auth-user-updated", onUserUpdated);
    return () => window.removeEventListener("auth-user-updated", onUserUpdated);
  }, []);

  useEffect(() => {
    if (isEditingName) nameInputRef.current?.focus();
  }, [isEditingName]);

  useEffect(() => {
    if (isFriendsOpen && friendsEnabled) friends.refresh();
    // refresh identity changes with the token only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFriendsOpen]);

  const currentPlayerId = socket.getCurrentPlayer();
  const mockPlayerName = currentPlayerId === "player1" ? "Player 1" : "Player 2";
  const playerName = isMockMode ? mockPlayerName : (nameOverride ?? user?.displayName ?? "");

  // Guests can't use friends; the friends button leads them to save their account
  const handleSignOut = () => {
    if (isGuest && !window.confirm("Leaving now discards this guest profile. Save your account first to keep it.")) return;
    onLogout();
  };

  const startEditName = () => {
    setNameDraft(playerName);
    setNameError("");
    setIsEditingName(true);
  };

  const cancelEditName = () => {
    setIsEditingName(false);
    setNameError("");
    setTimeout(() => editButtonRef.current?.focus(), 0);
  };

  const saveName = async () => {
    const trimmed = nameDraft.trim();
    if (!trimmed) { setNameError("Name can't be empty"); return; }
    if (trimmed.length > 30) { setNameError("Name must be 30 characters or fewer"); return; }
    if (trimmed === playerName) { cancelEditName(); return; }
    const currentToken = authToken || localStorage.getItem("token");
    if (!currentToken) { setNameError("You are not signed in"); return; }
    setSavingName(true);
    setNameError("");
    try {
      const { user: updated, token } = await renameDisplayName(trimmed, currentToken);
      localStorage.setItem("token", token);
      socket.setAuthToken(token);
      setNameOverride(updated.displayName);
      window.dispatchEvent(new CustomEvent("auth-user-updated", { detail: updated }));
      // Reload-rejoin should use the new name
      try {
        const raw = localStorage.getItem("declareSession");
        if (raw) {
          const session = JSON.parse(raw);
          localStorage.setItem("declareSession", JSON.stringify({ ...session, playerName: updated.displayName }));
        }
      } catch {
        // ignore unreadable session
      }
      setIsEditingName(false);
      setTimeout(() => editButtonRef.current?.focus(), 0);
    } catch (err) {
      setNameError(err instanceof Error ? err.message : "Could not update name");
    } finally {
      setSavingName(false);
    }
  };

  const joinRoom = (id: string) => {
    setRoomError("");
    setJoinError("");
    setPlayerName(playerName);
    onJoinRoom(id, playerName);
    navigate("/game");
  };

  const handleJoin = () => {
    if (!roomId) {
      setRoomError("Please enter a room ID");
      return;
    }
    joinRoom(roomId);
  };

  // Start a table: a fresh code, then straight in
  const handleNewRoom = () => {
    const id = generateRandomRoomId();
    setRoomId(id);
    joinRoom(id);
  };

  const handleRejoin = (activeRoomId: string, seatName: string) => {
    setPlayerName(seatName);
    onJoinRoom(activeRoomId, seatName);
    navigate("/game");
  };

  const handleInviteJoin = (inviteRoomId: string) => {
    setRoomId(inviteRoomId);
    joinRoom(inviteRoomId);
  };

  const handleCopyRoomId = async () => {
    if (!roomId) return;
    try {
      await navigator.clipboard.writeText(roomId);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // clipboard blocked: the code is on screen
    }
  };

  const describedBy = [roomError && "room-error", joinError && "join-error"].filter(Boolean).join(" ") || undefined;
  const activeTile = Math.min(roomId.length, CODE_LENGTH - 1);

  const brand = (
    <>
      <h1 className="dc-sr-only">Declare</h1>
      <span className="dc-brand" aria-hidden="true">
        <img src="/logo-mark.svg" alt="" />
        <span>DECLARE</span>
      </span>
    </>
  );

  const playerCard = (
    <section className="lobby-player" aria-label="Your profile">
      <span className="dc-avatar dc-avatar--lg" aria-hidden="true">{playerName[0]?.toUpperCase() ?? "?"}</span>
      <div className="lobby-player__body">
        <span className="lobby-player__kicker">Playing as</span>
        {isEditingName ? (
          <div className="lobby-rename">
            <label htmlFor="lobby-display-name" className="dc-sr-only">Display name</label>
            <input
              id="lobby-display-name"
              ref={nameInputRef}
              type="text"
              className={`dc-input${nameError ? " dc-input--error" : ""}`}
              maxLength={30}
              value={nameDraft}
              disabled={savingName}
              onChange={(e) => { setNameDraft(e.target.value); setNameError(""); }}
              onKeyDown={(e) => {
                if (e.key === "Enter") { e.preventDefault(); saveName(); }
                else if (e.key === "Escape") { e.preventDefault(); cancelEditName(); }
              }}
              aria-invalid={!!nameError}
              aria-describedby={nameError ? "display-name-error" : undefined}
            />
            <div className="lobby-rename__row">
              <button type="button" className="dc-btn dc-btn-primary" onClick={saveName} disabled={savingName} aria-label="Save display name">
                {savingName ? "Saving" : "Save"}
              </button>
              <button type="button" className="dc-btn dc-btn-outline" onClick={cancelEditName} disabled={savingName} aria-label="Cancel renaming">
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <div className="lobby-player__name-row">
            <span className="lobby-player__name">{playerName}</span>
            {!isMockMode && user && (
              <button ref={editButtonRef} type="button" className="dc-icon-btn" onClick={startEditName} aria-label="Edit display name">
                <PencilIcon />
              </button>
            )}
          </div>
        )}
        <div aria-live="polite" role="status">
          {nameError && (
            <span id="display-name-error" style={{ color: "var(--error)", fontSize: "var(--text-xs)" }}>{nameError}</span>
          )}
        </div>
        {isGuest && <span className="dc-chip">Guest</span>}
        {!wide && user?.friendCode && <span className="dc-chip dc-chip--mono">#{user.friendCode}</span>}
      </div>
      {!isMockMode && isGuest && (
        <div className="lobby-player__actions">
          <button type="button" className="dc-btn dc-btn-gold" onClick={() => navigate("/register")}>
            Save account
          </button>
        </div>
      )}
      {isMockMode && <span className="dc-note">Use switcher (top right)</span>}
    </section>
  );

  const startCard = (
    <section className="lobby-panel lobby-start" aria-labelledby="start-title">
      <div>
        <h2 id="start-title" className="lobby-start__title">START A TABLE</h2>
        <p className="lobby-start__lede" style={{ marginTop: 4 }}>
          Open a room for 2 to 6 players and send the code to your friends.
        </p>
      </div>
      <button type="button" className="dc-btn dc-btn-primary dc-btn--lg dc-btn--block dc-btn--new" onClick={handleNewRoom}>
        NEW ROOM
      </button>
      <div className="dc-divider" aria-hidden="true">Or join with a code</div>
      <div className="lobby-join">
        <div className="lobby-code" data-focus={codeFocused}>
          <label htmlFor="lobby-room-id" className="dc-sr-only">Room ID</label>
          <input
            id="lobby-room-id"
            type="text"
            className="lobby-code__input"
            value={roomId}
            maxLength={CODE_LENGTH}
            autoComplete="off"
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
            onChange={(e) => {
              setRoomId(e.target.value.toUpperCase().replace(/\s/g, "").slice(0, CODE_LENGTH));
              setRoomError("");
              setJoinError("");
            }}
            onFocus={() => setCodeFocused(true)}
            onBlur={() => setCodeFocused(false)}
            onKeyDown={(e) => { if (e.key === "Enter" && roomId) { e.preventDefault(); handleJoin(); } }}
            aria-invalid={!!(roomError || joinError)}
            aria-describedby={describedBy}
          />
          <div className="lobby-code__tiles" aria-hidden="true">
            {Array.from({ length: CODE_LENGTH }, (_, i) => (
              <span
                key={i}
                className="lobby-tile"
                data-filled={i < roomId.length}
                data-active={codeFocused && i === activeTile && roomId.length < CODE_LENGTH}
              >
                {roomId[i] ?? ""}
              </span>
            ))}
          </div>
        </div>
        <div className="lobby-join__row">
          <button
            type="button"
            className="dc-btn dc-btn-outline dc-btn--md dc-btn-join"
            onClick={handleJoin}
            disabled={!roomId}
          >
            {`Join Room${roomId ? ` · ${roomId}` : ""}`}
          </button>
          {roomId && (
            <button type="button" className="dc-icon-btn dc-icon-btn--ring" onClick={handleCopyRoomId} aria-label="Copy room code">
              <Icon name={copied ? "check" : "copy"} size={18} />
            </button>
          )}
        </div>
        {roomError && <p id="room-error" role="alert" className="lobby-error">{roomError}</p>}
        {joinError && <p id="join-error" role="alert" className="lobby-error">{joinError}</p>}
        {copied && <p role="status" className="dc-note">Room code copied!</p>}
      </div>
    </section>
  );

  const rejoin = <ActiveGameBanner onRejoin={handleRejoin} />;
  const verify = <VerifyEmailBanner />;

  const friendsInline = !isMockMode && (
    <section className="friends friends-inline" aria-label="Friends">
      <div className="friends-inline__head">
        <h2 className="friends-inline__title">FRIENDS</h2>
      </div>
      {isGuest ? (
        <>
          <p className="friends-hint">Save your account to add friends and invite them to a table.</p>
          <button type="button" className="dc-btn dc-btn-gold" style={{ alignSelf: "flex-start" }} onClick={() => navigate("/register")}>
            Save account
          </button>
        </>
      ) : (
        <FriendsContent data={friends} />
      )}
    </section>
  );

  const signOut = !isMockMode && (
    <button type="button" className="dc-btn dc-btn-quiet" onClick={handleSignOut}>
      Sign out
    </button>
  );

  return (
    <main className="dc-page lobby">
      <header className="lobby__top">
        {brand}
        <div className="lobby__top-actions">
          {wide && (
            <button type="button" className="dc-btn dc-btn-outline" onClick={() => setIsInstructionsOpen(true)}>
              How to Play
            </button>
          )}
          {signOut}
        </div>
      </header>

      {wide ? (
        <div className="lobby__grid">
          <div className="lobby__col lobby__col--main">
            {startCard}
            {rejoin}
          </div>
          <div className="lobby__col">
            {playerCard}
            {verify}
            {friendsInline}
          </div>
        </div>
      ) : (
        <div className="lobby__stack">
          {playerCard}
          {verify}
          {rejoin}
          {startCard}
          <div className="lobby__bottom">
            {!isMockMode && (
              <button
                type="button"
                className="lobby-bottom-btn"
                onClick={() => (isGuest ? navigate("/register") : setIsFriendsOpen(true))}
              >
                <Icon name="users" size={20} />
                Friends
                {isGuest && <span className="dc-sr-only"> (save your account to add friends)</span>}
                {!isGuest && pendingRequests > 0 && (
                  <>
                    <span className="lobby-badge" aria-hidden="true">{pendingRequests}</span>
                    <span className="dc-sr-only"> ({pendingRequests} pending {pendingRequests === 1 ? "request" : "requests"})</span>
                  </>
                )}
              </button>
            )}
            <button type="button" className="lobby-bottom-btn" onClick={() => setIsInstructionsOpen(true)}>
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                <circle cx="12" cy="12" r="9.5" />
                <path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.7M12 17v.01" />
              </svg>
              How to Play
            </button>
          </div>
        </div>
      )}

      <GameInstructionsModal
        isOpen={isInstructionsOpen}
        onClose={() => setIsInstructionsOpen(false)}
      />

      {!wide && (
        <FriendsPanel
          isOpen={isFriendsOpen}
          onClose={() => setIsFriendsOpen(false)}
          data={friendsEnabled ? friends : undefined}
        />
      )}

      <InviteNotification onJoin={handleInviteJoin} />
    </main>
  );
};

export default Lobby;
