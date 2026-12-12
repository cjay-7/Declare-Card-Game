import "./screens.css";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Spinner } from "@material-tailwind/react";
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
      <div className="dc-page flex flex-col items-center justify-center gap-3">
        <Spinner className="w-8 h-8" color="primary" />
        <p className="dc-lede">Confirming your email&hellip;</p>
      </div>
    );
  }

  const ok = result === "done";
  return (
    <main className="dc-page dc-auth-page">
      <div className="dc-auth-corner" aria-hidden="true">
        <span className="dc-brand">
          <img src="/logo-mark.svg" alt="" />
          <span>DECLARE</span>
        </span>
      </div>
      <div className="dc-card dc-card--center">
        <img src="/logo-mark.svg" alt="" aria-hidden="true" style={{ height: 52, width: "auto" }} />
        <h1 className="dc-title">{ok ? "Email confirmed" : "Couldn't confirm your email"}</h1>
        <p className="dc-lede" role={ok ? "status" : "alert"} style={{ fontSize: "var(--text-base)", lineHeight: 1.5 }}>
          {ok ? "Thanks. Your email address is confirmed." : `${message} You can request a new link from the lobby.`}
        </p>
        <Link to="/lobby" className="dc-btn dc-btn-primary dc-btn--lg dc-btn--block">
          Go to the lobby
        </Link>
      </div>
    </main>
  );
}
