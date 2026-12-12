import "./screens.css";
import { Wordmark } from "../components/Wordmark";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";

export default function NotFound() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [countdown, setCountdown] = useState(4);

  const destination = user ? "/lobby" : "/login";

  useEffect(() => {
    const timer = setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          navigate(destination, { replace: true });
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [navigate, destination]);

  return (
    <main className="dc-page dc-auth-page text-center">
      <div className="dc-card dc-card--center">
        <div aria-hidden="true"><Wordmark size="sm" /></div>
        <span className="dc-lost" aria-hidden="true">?</span>
        <h1 className="dc-title">Lost Card</h1>
        <p className="dc-lede">This page doesn't exist. Looks like someone shuffled it out of the deck.</p>
        <button type="button" onClick={() => navigate(destination, { replace: true })} className="dc-btn dc-btn-primary dc-btn--lg dc-btn--block">
          Back to {user ? "Lobby" : "Login"}
        </button>
        <div style={{ width: "100%" }} className="space-y-2">
          <div className="dc-countdown" aria-hidden="true">
            <div style={{ width: `${(countdown / 4) * 100}%` }} />
          </div>
          <p className="dc-lede" aria-live="polite">Redirecting in {countdown}s...</p>
        </div>
      </div>
    </main>
  );
}
