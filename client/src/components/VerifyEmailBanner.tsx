import "../pages/screens.css";
import { useState } from "react";
import { AuthError, useAuth } from "../contexts/AuthContext";

// Shown to a saved (non-guest) account whose email address hasn't been confirmed yet.
// Playing is never blocked; the confirmation protects the account from someone else
// registering your address.
export default function VerifyEmailBanner() {
  const { user, resendVerification } = useAuth();
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState("");

  if (!user || user.isGuest || !user.email || user.emailVerified !== false) return null;

  async function resend() {
    setState("sending");
    setError("");
    try {
      await resendVerification();
      setState("sent");
    } catch (err) {
      setState("idle");
      setError(err instanceof AuthError || err instanceof Error ? err.message : "Could not send the email");
    }
  }

  return (
    <div role="status" className="lobby-notice">
      <p style={{ margin: 0 }}>
        {state === "sent" ? (
          <>We sent a link to <strong>{user.email}</strong>. It expires in 24 hours.</>
        ) : (
          <>Confirm <strong>{user.email}</strong> to protect your account.</>
        )}
      </p>
      {state !== "sent" && (
        <button type="button" className="dc-btn dc-btn-gold" disabled={state === "sending"} onClick={resend}>
          {state === "sending" ? "Sending…" : "Send confirmation email"}
        </button>
      )}
      {error && (
        <p role="alert" style={{ margin: 0, width: "100%", color: "var(--error)", fontSize: "var(--text-xs)" }}>
          {error}
        </p>
      )}
    </div>
  );
}
