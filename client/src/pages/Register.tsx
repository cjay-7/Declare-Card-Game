import "./screens.css";
import { useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { useAuth, AuthError } from "../contexts/AuthContext";
import { startGoogleSignIn, useGoogleEnabled } from "../utils/googleSignIn";
import { Spinner } from "@material-tailwind/react";

export default function Register() {
  const { user, register, claim, claimWithGoogle } = useAuth();
  const navigate = useNavigate();
  // A guest is upgrading their current profile (same id, so nothing is lost)
  const isClaim = !!user?.isGuest;
  const [displayName, setDisplayName] = useState(isClaim ? user?.displayName ?? "" : "");
  const [emailTaken, setEmailTaken] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const googleEnabled = useGoogleEnabled();

  // A guest keeps the same profile (claim); anyone else signs in or signs up with Google
  async function handleGoogle() {
    setError("");
    setEmailTaken(false);
    if (!isClaim) {
      startGoogleSignIn();
      return;
    }
    setLoading(true);
    try {
      await claimWithGoogle(); // navigates away to Google on success
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not start Google sign-in");
      setLoading(false);
    }
  }

  // 0..4 bars: length, a longer password, a number, a symbol
  const strength = [password.length >= 6, password.length >= 10, /\d/.test(password), /[^A-Za-z0-9]/.test(password)].filter(Boolean).length;
  const strengthHint =
    password.length < 6
      ? `At least 6 characters (${password.length}/6)`
      : strength >= 4
        ? "Strong password."
        : "Okay password. Add a number or symbol to make it strong.";

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setEmailTaken(false);
    setLoading(true);
    try {
      if (isClaim) {
        await claim(email, password, displayName.trim() || undefined);
      } else {
        await register(email, password, displayName);
      }
      navigate("/lobby");
    } catch (err: unknown) {
      setEmailTaken(err instanceof AuthError && err.code === "EMAIL_TAKEN");
      setError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="dc-page dc-auth-page">
      <div className="dc-auth-corner" aria-hidden="true">
        <span className="dc-brand">
          <img src="/logo-mark.svg" alt="" />
          <span>DECLARE</span>
        </span>
      </div>
      <div className="dc-card">
        <div className="dc-card-head">
          <img src="/logo-mark.svg" alt="" />
          <h1 className="dc-title">{isClaim ? "SAVE YOUR SEAT" : "Create your account"}</h1>
          <p className="dc-lede">
            {isClaim ? (
              <>Keep <strong>{user?.displayName}</strong>, your scores and your friends on any device.</>
            ) : (
              "Pick a name, add your email, and you're in."
            )}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="dc-form" noValidate>
          <div>
            <label htmlFor="register-name" className="dc-field-label">Display Name</label>
            <input
              id="register-name"
              type="text"
              className="dc-input"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              required
              aria-required="true"
              autoComplete="username"
              maxLength={100}
              placeholder="How others see you in game"
            />
          </div>

          <div>
            <label htmlFor="register-email" className="dc-field-label">Email</label>
            <input
              id="register-email"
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
            <label htmlFor="register-password" className="dc-field-label">Password</label>
            <div className="dc-input-wrap">
              <input
                id="register-password"
                type={showPassword ? "text" : "password"}
                className="dc-input"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                aria-required="true"
                aria-describedby="password-hint"
                autoComplete="new-password"
                minLength={6}
                placeholder="Create a password"
              />
              <button
                type="button"
                className="dc-icon-btn"
                onClick={() => setShowPassword(!showPassword)}
                aria-label={showPassword ? "Hide password" : "Show password"}
              >
                <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                  {showPassword ? (
                    <path strokeLinecap="round" strokeLinejoin="round" d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.878 9.878L6.59 6.59m7.532 7.532l3.29 3.29M3 3l18 18" />
                  ) : (
                    <>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                      <path strokeLinecap="round" strokeLinejoin="round" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                    </>
                  )}
                </svg>
              </button>
            </div>
            <div className="dc-strength" aria-hidden="true">
              {[0, 1, 2, 3].map((i) => (
                <span key={i} data-on={i < strength} />
              ))}
            </div>
            <span id="password-hint" className="dc-strength-hint" data-good={password.length >= 6}>
              {strengthHint}
            </span>
          </div>

          {error && <p className="dc-alert" role="alert" aria-live="assertive">{error}</p>}

          <button type="submit" disabled={loading} className="dc-btn dc-btn-primary dc-btn--lg dc-btn--block dc-btn--display">
            {loading ? (
              <span className="flex items-center justify-center gap-2">
                <Spinner className="w-4 h-4" />
                {isClaim ? "Saving" : "Creating account"}&hellip;
              </span>
            ) : isClaim ? (
              "Save Account"
            ) : (
              "Create Account"
            )}
          </button>
        </form>

        {googleEnabled && (
          <>
            <div className="dc-divider" aria-hidden="true">Or</div>
            <button
              type="button"
              disabled={loading}
              onClick={handleGoogle}
              className="dc-btn dc-btn-outline dc-btn--md dc-btn--block"
            >
              <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
                <path d="M21.35 11.1H12v2.98h5.35c-.23 1.4-1.66 4.1-5.35 4.1-3.22 0-5.85-2.67-5.85-5.96S8.78 6.26 12 6.26c1.83 0 3.06.78 3.76 1.45l2.56-2.47C16.68 3.7 14.55 2.75 12 2.75 6.9 2.75 2.75 6.9 2.75 12S6.9 21.25 12 21.25c5.34 0 8.88-3.75 8.88-9.04 0-.6-.07-1.06-.15-1.51z" />
              </svg>
              {isClaim ? "Save with Google" : "Continue with Google"}
            </button>
          </>
        )}

        {isClaim && (
          <p className="dc-lede" style={{ textAlign: "center" }}>
            <Link to="/lobby" className="dc-link">
              Not now, keep playing as a guest
            </Link>
          </p>
        )}
        <p className="dc-lede" style={{ textAlign: "center" }}>
          {emailTaken ? "That email already has an account. " : "Already have an account? "}
          <Link to="/login" className="dc-link">
            {emailTaken ? "Sign in instead" : "Sign in"}
          </Link>
        </p>
      </div>
    </main>
  );
}
