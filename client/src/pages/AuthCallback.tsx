import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Button, Card, Spinner, Typography } from "@material-tailwind/react";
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
      <main className="flex flex-col items-center justify-center min-h-screen p-4 sm:p-6" style={{ backgroundColor: "var(--surface)" }}>
        <Card
          className="w-full border text-center"
          style={{
            maxWidth: "var(--container-md)",
            backgroundColor: "var(--surface-container)",
            boxShadow: "var(--elevation-2)",
            borderColor: "var(--outline)",
            borderRadius: "var(--radius-2xl)",
          }}
        >
          <Card.Body className="px-6 sm:px-8 py-8 space-y-5">
            <Typography as="h1" className="font-bold text-white" style={{ fontSize: "var(--text-xl)" }}>
              {error ? "Couldn't sign you in" : "Signed in"}
            </Typography>
            <Typography role={error ? "alert" : "status"} style={{ color: "var(--on-surface-variant)", fontSize: "var(--text-sm)" }}>
              {error ?? notice?.text}
            </Typography>
            {notice ? (
              <Button
                type="button"
                variant="gradient"
                color="primary"
                isFullWidth
                onClick={() => finishSignIn(notice.token)}
                className="py-3 font-bold"
                style={{ fontSize: "var(--text-base)", borderRadius: "var(--radius-lg)" }}
              >
                Continue
              </Button>
            ) : (
              <div className="flex flex-col gap-2">
                <Typography style={{ fontSize: "var(--text-sm)" }}>
                  <Link to="/login" className="font-medium hover:underline" style={{ color: "var(--primary)" }}>
                    Back to sign in
                  </Link>
                </Typography>
                <Typography style={{ fontSize: "var(--text-sm)" }}>
                  <Link to="/lobby" className="font-medium hover:underline" style={{ color: "var(--primary)" }}>
                    Go to the lobby
                  </Link>
                </Typography>
              </div>
            )}
          </Card.Body>
        </Card>
      </main>
    );
  }

  return (
    <div className="flex flex-col items-center justify-center min-h-screen gap-3" style={{ backgroundColor: "var(--surface)" }}>
      <Spinner className="w-8 h-8" color="primary" />
      <Typography style={{ color: "var(--on-surface-variant)", fontSize: "var(--text-sm)" }}>Signing you in&hellip;</Typography>
    </div>
  );
}
