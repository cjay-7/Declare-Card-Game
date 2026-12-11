import "../pages/screens.css";
import { useState } from "react";
import { Button, Typography } from "@material-tailwind/react";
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
    <div
      role="status"
      className="mb-4 flex flex-wrap items-center justify-between gap-2 px-3 py-2"
      style={{
        backgroundColor: "var(--surface-container-high)",
        borderRadius: "var(--radius-lg)",
        color: "var(--on-surface)",
      }}
    >
      <Typography style={{ fontSize: "var(--text-sm)" }}>
        {state === "sent" ? (
          <>We sent a link to <strong>{user.email}</strong>. It expires in 24 hours.</>
        ) : (
          <>Confirm <strong>{user.email}</strong> to protect your account.</>
        )}
      </Typography>
      {state !== "sent" && (
        <Button className="dc-btn-outline" variant="outline" color="primary" size="sm" disabled={state === "sending"} onClick={resend} style={{ fontSize: "var(--text-xs)" }}>
          {state === "sending" ? "Sending…" : "Send confirmation email"}
        </Button>
      )}
      {error && (
        <Typography role="alert" className="w-full" style={{ color: "var(--error)", fontSize: "var(--text-xs)" }}>
          {error}
        </Typography>
      )}
    </div>
  );
}
