import { createContext, useContext, useEffect, useState } from "react";
import socket from "../socket";
import { startGoogleSignIn } from "../utils/googleSignIn";

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:4000";

export interface AuthUser {
  id: string;
  email: string | null;
  displayName: string;
  friendCode: string | null;
  avatarUrl?: string | null;
  isGuest: boolean;
  // Whether the account's email address has been confirmed from the link we send
  emailVerified?: boolean;
}

// Thrown by claim() so the UI can offer "Sign in instead" when the email is taken
export class AuthError extends Error {
  code?: string;
  constructor(message: string, code?: string) {
    super(message);
    this.code = code;
  }
}

interface AuthContextValue {
  user: AuthUser | null;
  token: string | null;
  loading: boolean;
  // Why the automatic guest start failed (rate limited, server unreachable), if it did
  startError: string | null;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string, displayName: string) => Promise<void>;
  playAsGuest: (displayName?: string) => Promise<void>;
  claim: (email: string, password: string, displayName?: string) => Promise<void>;
  // Save the current guest by linking a Google account (leaves the page on success)
  claimWithGoogle: () => Promise<void>;
  // Email the confirmation link again (throws AuthError with the server's message)
  resendVerification: () => Promise<void>;
  // Re-read the signed-in user from the server, e.g. after confirming the email
  refreshUser: () => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

// Remembers whether the stored token belonged to a guest, so an expired guest
// token silently becomes a fresh guest while an expired real login goes to /login.
const GUEST_FLAG_KEY = "authIsGuest";
const GUEST_PROVISION_TIMEOUT_MS = 15000;

async function requestGuest(displayName?: string): Promise<{ user: AuthUser; token: string }> {
  const res = await fetch(`${API_URL}/api/auth/guest`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(displayName ? { displayName } : {}),
  });
  const data = await res.json();
  if (!res.ok) throw new AuthError(data.error || "Could not start a guest session", data.code);
  return data;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [token, setToken] = useState<string | null>(() => localStorage.getItem("token"));
  const [loading, setLoading] = useState(true);
  const [startError, setStartError] = useState<string | null>(null);

  // `reconnect` is false when the identity changes under a live connection
  // (claiming a guest), so an in-progress game isn't dropped.
  const saveSession = (u: AuthUser, t: string, reconnect = true) => {
    setUser(u);
    setToken(t);
    localStorage.setItem("token", t);
    localStorage.setItem(GUEST_FLAG_KEY, u.isGuest ? "1" : "0");
    // Reconnect socket with new auth token so server knows our userId
    if (reconnect) socket.reconnectWithAuth();
    else socket.setAuthToken(t);
  };

  // On mount, restore the session from the stored token, or start a guest session
  useEffect(() => {
    let cancelled = false;
    const wasGuest = localStorage.getItem(GUEST_FLAG_KEY) === "1";

    // Keep retrying while the (free-tier) server wakes up; give up after a deadline
    const provisionGuest = async () => {
      const deadline = Date.now() + GUEST_PROVISION_TIMEOUT_MS;
      while (!cancelled && Date.now() < deadline) {
        try {
          const { user: u, token: t } = await requestGuest();
          if (!cancelled) saveSession(u, t);
          return;
        } catch (err) {
          if (err instanceof AuthError) {
            // Server answered (e.g. rate limited): don't hammer it, tell the user
            if (!cancelled) setStartError(err.message);
            return;
          }
          await new Promise((res) => setTimeout(res, 3000));
        }
      }
      if (!cancelled) setStartError("Couldn't reach the server. Please try again in a moment.");
    };

    const restore = async (stored: string) => {
      // Don't block the UI on a sleeping server: drop the loader after a few seconds
      // and keep retrying in the background.
      const loaderTimer = setTimeout(() => !cancelled && setLoading(false), 4000);
      while (!cancelled) {
        try {
          const r = await fetch(`${API_URL}/api/auth/me`, {
            headers: { Authorization: `Bearer ${stored}` },
          });
          if (cancelled) return;
          if (r.ok) {
            const { token: refreshed, ...data } = await r.json();
            if (data?.id) {
              setUser(data);
              localStorage.setItem(GUEST_FLAG_KEY, data.isGuest ? "1" : "0");
              // Sliding guest expiry: swap the token silently, no socket reconnect needed
              if (refreshed) {
                setToken(refreshed);
                localStorage.setItem("token", refreshed);
                socket.setAuthToken(refreshed);
              }
            } else {
              // 200 without a user: the token is unusable, don't leave the app waiting on it
              localStorage.removeItem("token");
              setToken(null);
            }
          } else if (r.status < 500) {
            // 4xx: the token is no longer usable
            localStorage.removeItem("token");
            setToken(null);
            if (wasGuest) await provisionGuest();
          } else if (r.status >= 500) {
            // Server waking or erroring: keep the token and keep trying. App shows a
            // "waking the server" screen meanwhile instead of bouncing to /login.
            await new Promise((res) => setTimeout(res, 3000));
            continue;
          }
          break;
        } catch {
          // Network error / server still waking: retry
          await new Promise((res) => setTimeout(res, 3000));
        }
      }
      clearTimeout(loaderTimer);
      if (!cancelled) setLoading(false);
    };

    const init = async () => {
      const stored = localStorage.getItem("token");
      if (stored) {
        await restore(stored);
      } else if (window.location.pathname.startsWith("/auth/callback")) {
        // Returning from Google: the callback page will store a token. Don't mint a
        // throwaway guest for a visit that is about to become a real sign-in.
        setLoading(false);
      } else {
        await provisionGuest();
        if (!cancelled) setLoading(false);
      }
    };
    init();

    // The profile rename (Lobby) announces the updated user; keep our copy in sync
    const onUserUpdated = (e: Event) => {
      const updated = (e as CustomEvent<AuthUser>).detail;
      if (updated?.id) {
        setUser(updated);
        setToken(localStorage.getItem("token"));
      }
    };
    window.addEventListener("auth-user-updated", onUserUpdated);

    return () => {
      window.removeEventListener("auth-user-updated", onUserUpdated);
      cancelled = true;
    };
  }, []);

  async function login(email: string, password: string) {
    const res = await fetch(`${API_URL}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Login failed");
    // Replaces any guest profile; the abandoned guest row is cleaned up server-side
    saveSession(data.user, data.token);
  }

  async function register(email: string, password: string, displayName: string) {
    const res = await fetch(`${API_URL}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password, displayName }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Registration failed");
    saveSession(data.user, data.token);
  }

  async function playAsGuest(displayName?: string) {
    const { user: u, token: t } = await requestGuest(displayName);
    saveSession(u, t);
  }

  // Upgrade the current guest in place: same user id, so nothing is lost
  async function claim(email: string, password: string, displayName?: string) {
    const res = await fetch(`${API_URL}/api/auth/claim`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      // clientId lets the server upgrade only THIS browser's live sockets
      body: JSON.stringify({ email, password, displayName, clientId: localStorage.getItem("clientId") }),
    });
    const data = await res.json();
    if (!res.ok) throw new AuthError(data.error || "Could not save your account", data.code);
    saveSession(data.user, data.token, false);
  }

  // Ask the server for a signed, short-lived claim state, then hand off to Google
  async function claimWithGoogle() {
    const res = await fetch(`${API_URL}/api/auth/google/claim-start`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || typeof data.claimState !== "string") {
      throw new AuthError(data.error || "Could not start Google sign-in", data.code);
    }
    startGoogleSignIn(data.claimState);
  }

  async function resendVerification() {
    const res = await fetch(`${API_URL}/api/auth/resend-verification`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new AuthError(data.error || "Could not send the email", data.code);
    if (data.alreadyVerified) await refreshUser();
  }

  async function refreshUser() {
    if (!token) return;
    const res = await fetch(`${API_URL}/api/auth/me`, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) return;
    const data = await res.json().catch(() => null);
    if (!data?.id) return;
    delete data.token; // a renewed guest token is handled by the restore path, not here
    setUser(data);
  }

  function logout() {
    setUser(null);
    setToken(null);
    localStorage.removeItem("token");
    localStorage.removeItem(GUEST_FLAG_KEY);
    fetch(`${API_URL}/api/auth/logout`, { method: "POST" }).catch(() => {});
  }

  return (
    <AuthContext.Provider value={{ user, token, loading, startError, login, register, playAsGuest, claim, claimWithGoogle, resendVerification, refreshUser, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
