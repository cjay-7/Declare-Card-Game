import "./screens.css";
import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Spinner } from "@material-tailwind/react";
import { completeGoogleClaim, takeExpectedOAuthState } from "../utils/googleSignIn";

// Readable text for the ?error= codes the server sends back from Google sign-in
const ERROR_MESSAGES: Record<string, string> = {
  access_denied: "Google sign-in was cancelled.",
  oauth_failed: "Google sign-in failed. Please try again.",
  oauth_not_configured: "Google sign-in isn't available right now.",
  invalid_state: "This sign-in couldn't be verified. Please try again.",
  claim_expired: "Saving with Google took too long. Please try again.",
  already_saved: "This guest profile has already been saved. Sign in to your account instead.",
  email_has_password:
    "An account with this Google email already exists. Sign in with your email and password instead.",
  email_in_use: "This Google email is already used by another account, so it can't be linked.",
};

const STATE_MISMATCH =
  "This sign-in wasn't started from this browser tab, so it was ignored for your safety. Please try again.";

const NOTICE_MESSAGES: Record<string, string> = {
  google_account_exists:
    "That Google account already has a Declare account, so you're now signed in to it. Your guest profile was not saved.",
};

function finishSignIn(token: string) {
  // Full reload so AuthProvider restores the session from the stored token
  localStorage.setItem("token", token);
  window.location.replace("/lobby");
}

// Landing page for the Google OAuth redirect:
//   ?token=&state=[&notice=]  sign-in finished
//   ?link=&state=             a guest's Google claim, completed here with the guest's token
//   ?error=[&state=]          failed
export default function AuthCallback() {
  const [params] = useSearchParams();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ text: string; token: string } | null>(null);
  // The state is single-use; don't let a second effect run (StrictMode) consume it twice
  const handled = useRef(false);

  useEffect(() => {
    if (handled.current) return;
    handled.current = true;

    const expected = takeExpectedOAuthState();
    const errorCode = params.get("error");
    if (errorCode) {
      setError(ERROR_MESSAGES[errorCode] ?? "Sign-in failed. Please try again.");
      return;
    }
    // Only accept a result for a sign-in this browser started (see startGoogleSignIn)
    if (!expected || params.get("state") !== expected) {
      setError(STATE_MISMATCH);
      return;
    }

    const token = params.get("token");
    const link = params.get("link");
    if (token) {
      const noticeCode = params.get("notice");
      const text = noticeCode ? NOTICE_MESSAGES[noticeCode] : undefined;
      if (text) setNotice({ text, token });
      else finishSignIn(token);
      return;
    }
    if (link) {
      const guestToken = localStorage.getItem("token");
      if (!guestToken) {
        setError("Your guest session was lost before it could be saved. Please try again.");
        return;
      }
      completeGoogleClaim(link, guestToken)
        .then(({ token: saved }) => finishSignIn(saved))
        .catch((err: unknown) => {
          setError(err instanceof Error ? err.message : "Could not save your account with Google");
        });
      return;
    }
    setError("Sign-in did not complete. Please try again.");
  }, [params]);

  if (error || notice) {
    return (
      <main className="dc-page dc-auth-page">
        <div className="dc-card dc-card--center">
          <h1 className="dc-title">{error ? "Couldn't sign you in" : "Signed in"}</h1>
          <p className="dc-lede" role={error ? "alert" : "status"} style={{ fontSize: "var(--text-base)", lineHeight: 1.5 }}>
            {error ?? notice?.text}
          </p>
          {notice ? (
            <button type="button" onClick={() => finishSignIn(notice.token)} className="dc-btn dc-btn-primary dc-btn--lg dc-btn--block">
              Continue
            </button>
          ) : (
            <div className="flex flex-col gap-2">
              <p className="dc-lede">
                <Link to="/login" className="dc-link">
                  Back to sign in
                </Link>
              </p>
              <p className="dc-lede">
                <Link to="/lobby" className="dc-link">
                  Go to the lobby
                </Link>
              </p>
            </div>
          )}
        </div>
      </main>
    );
  }

  return (
    <div className="dc-page flex flex-col items-center justify-center gap-3">
      <Spinner className="w-8 h-8" color="primary" />
      <p className="dc-lede">Signing you in&hellip;</p>
    </div>
  );
}
