import { useEffect, useState } from "react";

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:4000";
const OAUTH_STATE_KEY = "oauth_state";

// Begin Google sign-in: remember a random state here, round-trip it through the server,
// and verify it in AuthCallback. `claimState` is the server-signed value from
// POST /api/auth/google/claim-start, present only when a guest is saving their profile.
export function startGoogleSignIn(claimState?: string) {
  const state = crypto.randomUUID();
  sessionStorage.setItem(OAUTH_STATE_KEY, state);
  const params = new URLSearchParams({ state });
  if (claimState) params.set("claim", claimState);
  window.location.assign(`${API_URL}/api/auth/google?${params.toString()}`);
}

// Reads and clears the state saved by startGoogleSignIn (one use only)
export function takeExpectedOAuthState(): string | null {
  const expected = sessionStorage.getItem(OAUTH_STATE_KEY);
  sessionStorage.removeItem(OAUTH_STATE_KEY);
  return expected;
}

let googleEnabledRequest: Promise<boolean> | null = null;

function fetchGoogleEnabled(): Promise<boolean> {
  if (!googleEnabledRequest) {
    googleEnabledRequest = fetch(`${API_URL}/api/auth/providers`)
      .then((r) => (r.ok ? r.json() : { google: false }))
      .then((data: { google?: unknown }) => data.google === true)
      .catch(() => {
        // Let a later mount retry (e.g. the server was still waking up)
        googleEnabledRequest = null;
        return false;
      });
  }
  return googleEnabledRequest;
}

// Whether the server has Google sign-in configured. False until the answer arrives.
export function useGoogleEnabled(): boolean {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    let cancelled = false;
    fetchGoogleEnabled().then((v) => {
      if (!cancelled) setEnabled(v);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return enabled;
}

// Step 3 of a Google claim: redeem the link ticket with the guest's own token.
export async function completeGoogleClaim(link: string, guestToken: string): Promise<{ token: string }> {
  const res = await fetch(`${API_URL}/api/auth/google/claim-complete`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${guestToken}` },
    body: JSON.stringify({ link, clientId: localStorage.getItem("clientId") }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || typeof data.token !== "string") {
    throw new Error(data.error || "Could not save your account with Google");
  }
  return { token: data.token };
}
