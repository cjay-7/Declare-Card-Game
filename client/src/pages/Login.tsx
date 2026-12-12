import "./screens.css";
import { Wordmark } from "../components/Wordmark";
import { useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { startGoogleSignIn, useGoogleEnabled } from "../utils/googleSignIn";
import { Spinner } from "@material-tailwind/react";

const EyeIcon = ({ off }: { off: boolean }) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
    {off ? (
      <path strokeLinecap="round" strokeLinejoin="round" d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.878 9.878L6.59 6.59m7.532 7.532l3.29 3.29M3 3l18 18" />
    ) : (
      <>
        <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
        <path strokeLinecap="round" strokeLinejoin="round" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
      </>
    )}
  </svg>
);

export default function Login() {
  const { user, login, playAsGuest, startError } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const googleEnabled = useGoogleEnabled();

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      await login(email, password);
      navigate("/lobby");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setLoading(false);
    }
  }

  async function handlePlayAsGuest() {
    setError("");
    setLoading(true);
    try {
      await playAsGuest();
      navigate("/lobby");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="dc-page dc-auth-page">
      <div className="dc-card">
        <div className="dc-card-head">
          <h1 style={{ margin: 0, display: "flex", justifyContent: "center" }}>
            <span className="dc-sr-only">Declare</span>
            <span aria-hidden="true"><Wordmark size="md" /></span>
          </h1>
          <p className="dc-lede">
            {user?.isGuest ? "Sign in to switch to your saved account" : "Sign in, or jump straight in"}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="dc-form" noValidate>
          <div>
            <label htmlFor="login-email" className="dc-field-label">Email</label>
            <input
              id="login-email"
              type="email"
              className="dc-input"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              aria-required="true"
              autoComplete="email"
              placeholder="you@example.com"
            />
          </div>

          <div>
            <label htmlFor="login-password" className="dc-field-label">Password</label>
            <div className="dc-input-wrap">
              <input
                id="login-password"
                type={showPassword ? "text" : "password"}
                className="dc-input"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                aria-required="true"
                autoComplete="current-password"
                placeholder="Enter your password"
              />
              <button
                type="button"
                className="dc-icon-btn"
                onClick={() => setShowPassword(!showPassword)}
                aria-label={showPassword ? "Hide password" : "Show password"}
              >
                <EyeIcon off={showPassword} />
              </button>
            </div>
          </div>

          <label className="dc-check" htmlFor="remember-me">
            <input
              id="remember-me"
              type="checkbox"
              checked={rememberMe}
              onChange={(e) => setRememberMe(e.target.checked)}
            />
            Remember me
          </label>

          {(error || startError) && (
            <p className="dc-alert" role="alert" aria-live="assertive">{error || startError}</p>
          )}

          <button type="submit" disabled={loading} className="dc-btn dc-btn-primary dc-btn--lg dc-btn--block dc-btn--display">
            {loading ? (
              <span className="flex items-center justify-center gap-2">
                <Spinner className="w-4 h-4" />
                Signing in&hellip;
              </span>
            ) : (
              "Sign In"
            )}
          </button>
        </form>

        {googleEnabled && (
          <button
            type="button"
            disabled={loading}
            onClick={() => startGoogleSignIn()}
            className="dc-btn dc-btn-outline dc-btn--md dc-btn--block"
          >
            <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
              <path d="M21.35 11.1H12v2.98h5.35c-.23 1.4-1.66 4.1-5.35 4.1-3.22 0-5.85-2.67-5.85-5.96S8.78 6.26 12 6.26c1.83 0 3.06.78 3.76 1.45l2.56-2.47C16.68 3.7 14.55 2.75 12 2.75 6.9 2.75 2.75 6.9 2.75 12S6.9 21.25 12 21.25c5.34 0 8.88-3.75 8.88-9.04 0-.6-.07-1.06-.15-1.51z" />
            </svg>
            Continue with Google
          </button>
        )}
        {user?.isGuest ? (
          <p className="dc-lede" style={{ textAlign: "center" }}>
            Signing in replaces this guest profile.{" "}
            <Link to="/lobby" className="dc-link">
              Keep playing as guest
            </Link>
          </p>
        ) : (
          <button
            type="button"
            disabled={loading}
            onClick={handlePlayAsGuest}
            className="dc-btn dc-btn-outline dc-btn--md dc-btn--block"
          >
            Play as guest
          </button>
        )}

        <p className="dc-lede" style={{ textAlign: "center" }}>
          No account?{" "}
          <Link to="/register" className="dc-link">
            Register
          </Link>
        </p>
      </div>
    </main>
  );
}
