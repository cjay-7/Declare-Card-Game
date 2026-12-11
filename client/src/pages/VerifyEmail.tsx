import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Card, Spinner, Typography } from "@material-tailwind/react";
import { useAuth } from "../contexts/AuthContext";

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:4000";

type Result = "working" | "done" | "failed";

// Landing page for the link in the confirmation email: /verify-email#token=...
// The token travels in the URL fragment so it is never sent to a server by the browser or
// leaked in a Referer header. It is read once and removed from the address bar.
export default function VerifyEmail() {
  const { refreshUser } = useAuth();
  const [result, setResult] = useState<Result>("working");
  const [message, setMessage] = useState("");
  // The token is single-use; keep StrictMode's second effect run from spending it twice
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;

    const token = new URLSearchParams(window.location.hash.replace(/^#/, "")).get("token");
    window.history.replaceState(null, "", window.location.pathname);
    if (!token) {
      setResult("failed");
      setMessage("This confirmation link is incomplete. Open the link from your email again.");
      return;
    }

    fetch(`${API_URL}/api/auth/verify-email`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setResult("failed");
          setMessage(data.error || "We couldn't confirm your email.");
          return;
        }
        setResult("done");
        refreshUser().catch(() => {});
      })
      .catch(() => {
        setResult("failed");
        setMessage("Couldn't reach the server. Please try the link again in a moment.");
      });
  }, [refreshUser]);

  if (result === "working") {
    return (
      <div className="flex flex-col items-center justify-center min-h-screen gap-3" style={{ backgroundColor: "var(--surface)" }}>
        <Spinner className="w-8 h-8" color="primary" />
        <Typography style={{ color: "var(--on-surface-variant)", fontSize: "var(--text-sm)" }}>Confirming your email&hellip;</Typography>
      </div>
    );
  }

  const ok = result === "done";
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
            {ok ? "Email confirmed" : "Couldn't confirm your email"}
          </Typography>
          <Typography role={ok ? "status" : "alert"} style={{ color: "var(--on-surface-variant)", fontSize: "var(--text-sm)" }}>
            {ok ? "Thanks. Your email address is confirmed." : `${message} You can request a new link from the lobby.`}
          </Typography>
          <Typography style={{ fontSize: "var(--text-sm)" }}>
            <Link to="/lobby" className="font-medium hover:underline" style={{ color: "var(--primary)" }}>
              Go to the lobby
            </Link>
          </Typography>
        </Card.Body>
      </Card>
    </main>
  );
}
