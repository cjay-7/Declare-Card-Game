// Updated App.tsx with auth routing
import { useState, useEffect, useRef, lazy, Suspense } from "react";
import { BrowserRouter, Routes, Route, Navigate, useNavigate, useLocation } from "react-router-dom";
import { AuthProvider, useAuth } from "./contexts/AuthContext";
import Login from "./pages/Login";
import Register from "./pages/Register";
import NotFound from "./pages/NotFound";
import AuthCallback from "./pages/AuthCallback";
import VerifyEmail from "./pages/VerifyEmail";
import Lobby from "./components/Lobby";
import { GameBoard } from "./components/GameBoard";
import { GameProvider } from "./contexts/GameContext";
import { GameStateProvider } from "./contexts/GameStateContext";
import { UIStateProvider } from "./contexts/UIStateContext";
import { ErrorBoundary } from "./components/ErrorBoundary";
import TestControlPanel from "./TestControlPanel";
import GameInstructionsModal from "./components/GameInstructionsModal";
import KingPowerNotification from "./components/KingPowerNotification";
import NotificationSystem, {
  useNotifications,
} from "./components/NotificationSystem";
import socket from "./socket";
import { Spinner, IconButton, Tooltip, Chip, Button, Typography } from "@material-tailwind/react";

const SESSION_KEY = "declareSession";

// Exact text the server sends when a 7th player tries to join a full table
const TABLE_FULL_MESSAGE = "This table is full (6 players max)";

// The room we were in, so a reload drops us back into it instead of the lobby
const loadSavedSession = (): { roomId: string; playerName: string } | null => {
  if (socket.getMode() !== "real") return null;
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    const s = raw ? JSON.parse(raw) : null;
    return s?.roomId && s?.playerName ? s : null;
  } catch {
    return null;
  }
};

function GameApp() {
  const { user, token, loading, logout } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const onGameScreen = pathname === "/game";
  const [saved] = useState(loadSavedSession);
  const [joinedRoom, setJoinedRoom] = useState(!!saved);
  const [roomInfo, setRoomInfo] = useState(saved ?? { roomId: "", playerName: "" });
  const [showTestPanel, setShowTestPanel] = useState(false);
  const [showInstructions, setShowInstructions] = useState(false);
  const [currentPlayer, setCurrentPlayer] = useState(socket.getCurrentPlayer());

  const { notifications, addNotification, removeNotification } =
    useNotifications();

  // Listen for player switches (only in mock mode)
  useEffect(() => {
    const handlePlayerSwitch = (event: CustomEvent) => {
      if (socket.getMode() !== "mock") return;

      const { playerId } = event.detail;
      setCurrentPlayer(playerId);

      // Show notification of player switch
      addNotification({
        message: `Switched to ${
          playerId === "player1" ? "Player 1" : "Player 2"
        }`,
        type: "info",
        duration: 2000,
      });

      // If we're in a room, we might need to rejoin as the new player
      if (joinedRoom && roomInfo.roomId) {
        // Determine new player name based on player ID
        const newPlayerName = playerId === "player1" ? "Player 1" : "Player 2";

        // Update room info for the current player
        setRoomInfo((prev) => ({
          ...prev,
          playerName: newPlayerName,
        }));
      }
    };

    window.addEventListener(
      "player-switched",
      handlePlayerSwitch as EventListener
    );

    return () => {
      window.removeEventListener(
        "player-switched",
        handlePlayerSwitch as EventListener
      );
    };
  }, [joinedRoom, roomInfo.roomId, addNotification]);

  // Toggle test panel with Alt+T
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && e.key === "t") {
        setShowTestPanel((prev) => !prev);
      } else if (e.altKey && e.key === "h") {
        setShowInstructions((prev) => !prev);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  // The server turns a 7th player away after the lobby has already opened the board: go back to
  // the lobby, which shows the reason next to the room code. The room state is only cleared once
  // the location has left /game; clearing it first would let the /game route redirect to /lobby
  // on its own and drop the message.
  const rejectedRef = useRef(false);
  useEffect(() => {
    const onError = (data: { message?: string } | undefined) => {
      if (data?.message !== TABLE_FULL_MESSAGE) return;
      try {
        localStorage.removeItem(SESSION_KEY);
      } catch {
        // ignore
      }
      rejectedRef.current = true;
      navigate("/lobby", { replace: true, state: { joinError: TABLE_FULL_MESSAGE } });
    };
    socket.on("error", onError);
    return () => {
      socket.off("error", onError);
    };
  }, [navigate]);
  useEffect(() => {
    if (!onGameScreen && rejectedRef.current) {
      rejectedRef.current = false;
      setJoinedRoom(false);
      setRoomInfo({ roomId: "", playerName: "" });
    }
  }, [onGameScreen]);

  const handleJoinRoom = (roomId: string, playerName: string) => {
    // In mock mode, modify player name to include player number
    // In real mode, use the player name provided
    let finalPlayerName = playerName;
    if (socket.getMode() === "mock") {
      const currentPlayerId = socket.getCurrentPlayer();
      finalPlayerName = currentPlayerId === "player1" ? "Player 1" : "Player 2";
    }

    setRoomInfo({ roomId, playerName: finalPlayerName });
    setJoinedRoom(true);
    if (socket.getMode() === "real") {
      try {
        localStorage.setItem(
          SESSION_KEY,
          JSON.stringify({ roomId, playerName: finalPlayerName })
        );
      } catch {
        // storage unavailable: just won't survive a reload
      }
    }

    // Show welcome notification
    addNotification({
      message: `${finalPlayerName} joined room ${roomId}`,
      type: "success",
      duration: 3000,
    });
  };

  const handleLeaveRoom = () => {
    socket.emit("leave-room", { roomId: roomInfo.roomId, playerId: socket.getId() });
    try {
      localStorage.removeItem(SESSION_KEY);
    } catch {
      // ignore
    }
    setJoinedRoom(false);
    setRoomInfo({ roomId: "", playerName: "" });
  };

  const handleLogout = () => {
    try {
      localStorage.removeItem(SESSION_KEY);
    } catch {
      // ignore
    }
    logout();
  };

  // A stored token with no user yet means the server is still waking (or restoring):
  // wait here rather than bouncing a returning player to /login.
  const restoring = !!token && !user;
  if (loading || restoring) {
    return (
      <div className="flex flex-col items-center justify-center min-h-screen gap-3" style={{ backgroundColor: "var(--surface)" }}>
        <Spinner className="w-8 h-8" color="primary" />
        <Typography style={{ color: "var(--on-surface-variant)", fontSize: "var(--text-sm)" }}>
          {restoring && !loading ? "Waking the server, this can take a minute\u2026" : "Loading\u2026"}
        </Typography>
      </div>
    );
  }

  return (
    <ErrorBoundary>
      <GameStateProvider initialCurrentPlayerId={currentPlayer}>
        <UIStateProvider>
          <GameProvider>
            {/* Player Switch Indicator - only show in mock mode */}
            {socket.getMode() === "mock" && (
              <div className="fixed top-20 right-4 z-40">
                <Chip variant="ghost" color="info" style={{ fontSize: "var(--text-sm)" }}>
                  <Chip.Label>
                    Playing as: <span className="font-bold">{currentPlayer === "player1" ? "Player 1" : "Player 2"}</span>
                  </Chip.Label>
                </Chip>
              </div>
            )}

            {/* Notification System */}
            <NotificationSystem
              notifications={notifications}
              removeNotification={removeNotification}
            />

            {/* Game Instructions Modal */}
            <GameInstructionsModal
              isOpen={showInstructions}
              onClose={() => setShowInstructions(false)}
            />

            {/* King Power Notification */}
            <KingPowerNotification />

            <div key={pathname} className="route-fade">
            <Routes>
              {/* Home: everyone (guests included) goes straight to the lobby */}
              <Route path="/" element={<Navigate to="/lobby" replace />} />

              {/* Public routes. Guests stay on these so they can sign in or save their account. */}
              <Route
                path="/login"
                element={user && !user.isGuest ? <Navigate to="/lobby" replace /> : <Login />}
              />
              <Route
                path="/register"
                element={user && !user.isGuest ? <Navigate to="/lobby" replace /> : <Register />}
              />
              <Route path="/auth/callback" element={<AuthCallback />} />
              <Route path="/verify-email" element={<VerifyEmail />} />

              {/* Protected routes */}
              <Route
                path="/lobby"
                element={
                  user ? (
                    <Lobby onJoinRoom={handleJoinRoom} onLogout={handleLogout} />
                  ) : (
                    <Navigate to="/login" replace />
                  )
                }
              />
              <Route
                path="/game"
                element={
                  user && joinedRoom ? (
                    <GameBoard
                      key={`${roomInfo.roomId}-${currentPlayer}`}
                      initialRoomId={roomInfo.roomId}
                      initialPlayerName={roomInfo.playerName}
                      onLeave={handleLeaveRoom}
                      onHelp={() => setShowInstructions(true)}
                    />
                  ) : (
                    <Navigate to={user ? "/lobby" : "/login"} replace />
                  )
                }
              />

              {/* 404 page */}
              <Route path="*" element={<NotFound />} />
            </Routes>
            </div>

            {/* Test Control Panel - toggle with Alt+T */}
            {showTestPanel && <TestControlPanel />}

            {/* Help button with Tooltip. On the table it lives in the Menu (it covered a seat). */}
            {!onGameScreen && (
            <Tooltip placement="top">
              <Tooltip.Trigger
                as={IconButton}
                isCircular
                size="lg"
                variant="solid"
                className="fixed bottom-4 left-4 shadow-lg"
                style={{ backgroundColor: "var(--surface-container-highest)", color: "var(--on-surface)" }}
                onClick={() => setShowInstructions(true)}
                aria-label="Game Instructions (Alt+H)"
              >
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  className="h-6 w-6"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M8.228 9c.549-1.165 2.03-2 3.772-2 2.21 0 4 1.343 4 3 0 1.4-1.278 2.575-3.006 2.907-.542.104-.994.54-.994 1.093m0 3h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                  />
                </svg>
              </Tooltip.Trigger>
              <Tooltip.Content
                className="px-2 py-1"
                style={{
                  backgroundColor: "var(--surface-container-highest)",
                  color: "var(--on-surface)",
                  fontSize: "var(--text-xs)",
                  borderRadius: "var(--radius-sm)",
                }}
              >
                Game Instructions (Alt+H)
              </Tooltip.Content>
            </Tooltip>
            )}

            {/* Test panel toggle button (dev builds only) */}
            {import.meta.env.DEV && !onGameScreen && (
            <Button
              variant="ghost"
              size="sm"
              className="fixed top-0 left-4 p-1 opacity-30 hover:opacity-100"
              style={{ color: "var(--on-surface-variant)", fontSize: "var(--text-xs)", transition: "opacity var(--transition-fast)" }}
              onClick={() => setShowTestPanel(!showTestPanel)}
            >
              {showTestPanel ? "Hide Test Panel" : "Show Test Panel (Alt+T)"}
            </Button>
            )}
          </GameProvider>
        </UIStateProvider>
      </GameStateProvider>
    </ErrorBoundary>
  );
}

// Motion Lab (/motion-lab): picks the card-motion feel. Its own chunk, so the main bundle does
// not grow; open in dev builds, or in any build with ?lab in the URL.
const MotionLab = lazy(() => import("./pages/MotionLab"));

function Root() {
  const { pathname, search } = useLocation();
  const labOn = import.meta.env.DEV || new URLSearchParams(search).has("lab");
  if (pathname === "/motion-lab" && labOn) {
    return (
      <Suspense fallback={null}>
        <MotionLab />
      </Suspense>
    );
  }
  return <GameApp />;
}

function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Root />
      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;
