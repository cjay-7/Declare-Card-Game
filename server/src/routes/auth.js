// server/src/routes/auth.js - Register, Login, Me, Google OAuth
import express from "express";
import bcrypt from "bcryptjs";
import passport from "passport";
import { Strategy as GoogleStrategy } from "passport-google-oauth20";
import * as db from "../db.js";
import { requireAuth, signToken, signPurposeToken, verifyPurposeToken } from "../authMiddleware.js";
import { generateGuestName } from "../guestNames.js";
import { rateLimit } from "../rateLimit.js";
import { sendMail, verificationEmail } from "../mailer.js";
import { createHash, randomBytes } from "node:crypto";
import { validateDisplayName, sanitizeDisplayName } from "../displayName.js";

const router = express.Router();

// Register, login and claim all run bcrypt, and claim/register reveal whether an email exists.
// Defined here so it applies to all three; 30 attempts per 15 minutes per client.
const credentialLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 30, maxPerBlock: 300 });

// bcrypt only uses the first 72 bytes, so longer passwords would silently weaken
const MAX_PASSWORD_BYTES = 72;
const MAX_EMAIL_LENGTH = 254;

// Returns an error message for a bad credential payload, or null if it is fine
function credentialError({ email, password, displayName }, { needDisplayName = false } = {}) {
  if (typeof email !== "string" || typeof password !== "string") {
    return "Email and password are required";
  }
  if (displayName !== undefined && displayName !== null && typeof displayName !== "string") {
    return "Display name must be text";
  }
  if (!email.trim() || !password) return "Email and password are required";
  if (needDisplayName && !displayName?.trim()) return "Email, password, and display name are required";
  if (email.trim().length > MAX_EMAIL_LENGTH) return "Email is too long";
  if (password.length < 6) return "Password must be at least 6 characters";
  if (Buffer.byteLength(password) > MAX_PASSWORD_BYTES) {
    return `Password must be at most ${MAX_PASSWORD_BYTES} bytes`;
  }
  return null;
}

const GUEST_TOKEN_TTL = "30d";
const REGISTERED_TOKEN_TTL = "7d";

function publicUser(u) {
  return {
    id: u.id,
    email: u.email,
    displayName: u.display_name,
    friendCode: u.friend_code,
    avatarUrl: u.avatar_url,
    isGuest: !!u.is_guest,
    emailVerified: !!u.email_verified,
  };
}

function tokenFor(u) {
  return signToken(
    { userId: u.id, displayName: u.display_name, isGuest: !!u.is_guest },
    u.is_guest ? GUEST_TOKEN_TTL : REGISTERED_TOKEN_TTL
  );
}
const CLIENT_ORIGIN = process.env.CLIENT_ORIGIN || "http://localhost:5173";

// ---- Email verification ----
const sha256 = (v) => createHash("sha256").update(v).digest("hex");

// Stores a fresh single-use token (replacing any earlier one) and emails the link. The link
// carries the token in the URL fragment, which browsers never send to servers or in Referer.
// Resolves {sent}; throws if the mail provider fails.
async function sendVerificationEmail(user) {
  if (!user?.email || user.is_guest || user.email_verified) return { sent: false };
  const token = randomBytes(32).toString("base64url");
  await db.createEmailVerification(user.id, user.email, sha256(token));
  const mail = verificationEmail({
    displayName: user.display_name,
    link: `${CLIENT_ORIGIN}/verify-email#token=${token}`,
  });
  return sendMail({ to: user.email, ...mail });
}

// Registration and claim must not wait on (or fail because of) the mail provider
function sendVerificationInBackground(user) {
  sendVerificationEmail(user).catch((err) => console.error("Verification email failed:", err.message));
}

// After a claim, let the CALLER's live sockets pick up the new identity without reconnecting
// mid-game. Sockets are matched by the caller's secret per-browser clientId, so a socket that
// joined with a leaked guest token (different clientId) is NOT upgraded to the full account.
function refreshLiveSockets(req, user) {
  const clientId = req.body?.clientId;
  if (typeof clientId !== "string" || !clientId) return;
  const io = req.app.get("io");
  const onlineUsers = req.app.get("onlineUsers");
  for (const socketId of onlineUsers?.get(user.id) ?? []) {
    const s = io?.sockets.sockets.get(socketId);
    if (s && s.clientId === clientId) {
      s.isGuest = false;
      s.displayName = user.display_name;
    }
  }
}

// Sockets are authenticated once, at connect time, so revoking a token does not end a session
// that is already open. Disconnect every live socket of the account (their next connect
// presents the revoked token and is treated as anonymous).
function revokeLiveSockets(app, userId) {
  const io = app?.get("io");
  const onlineUsers = app?.get("onlineUsers");
  for (const socketId of [...(onlineUsers?.get(userId) ?? [])]) {
    io?.sockets.sockets.get(socketId)?.disconnect(true);
  }
}

// ---- Email/password ----
router.post("/register", credentialLimiter, async (req, res) => {
  try {
    const { email, password, displayName } = req.body || {};
    const problem = credentialError({ email, password, displayName }, { needDisplayName: true });
    if (problem) return res.status(400).json({ error: problem });
    const nameCheck = validateDisplayName(displayName, 50);
    if (nameCheck.error) return res.status(400).json({ error: nameCheck.error });
    const existing = await db.getUserByEmail(email.trim().toLowerCase());
    if (existing) {
      return res.status(409).json({ error: "An account with this email already exists" });
    }
    const passwordHash = await bcrypt.hash(password, 10);
    const user = await db.createUser({
      email: email.trim().toLowerCase(),
      passwordHash,
      displayName: nameCheck.name,
    });
    const token = tokenFor(user);
    sendVerificationInBackground(user);
    res.status(201).json({
      user: publicUser(user),
      token,
    });
  } catch (err) {
    console.error("Register error:", err);
    res.status(500).json({ error: "Registration failed" });
  }
});

router.post("/login", credentialLimiter, async (req, res) => {
  try {
    const { email, password } = req.body || {};
    if (typeof email !== "string" || typeof password !== "string" || !email.trim() || !password) {
      return res.status(400).json({ error: "Email and password are required" });
    }
    const user = await db.getUserByEmail(email.trim().toLowerCase());
    if (!user || !user.password_hash) {
      return res.status(401).json({ error: "Invalid email or password" });
    }
    const ok = await bcrypt.compare(password, user.password_hash);
    if (!ok) return res.status(401).json({ error: "Invalid email or password" });
    const token = tokenFor(user);
    res.json({
      user: publicUser(user),
      token,
    });
  } catch (err) {
    console.error("Login error:", err);
    res.status(500).json({ error: "Login failed" });
  }
});

router.post("/logout", (_req, res) => {
  // JWT is stateless; client discards token. Return 200.
  res.json({ ok: true });
});

router.get("/me", requireAuth, async (req, res) => {
  try {
    const user = await db.getUserById(req.userId);
    if (!user) return res.status(404).json({ error: "User not found" });
    db.touchLastSeen(user.id).catch(() => {});
    const body = publicUser(user);
    // Sliding expiry so an active guest doesn't lose their profile when the token ages out
    if (user.is_guest) body.token = tokenFor(user);
    res.json(body);
  } catch (err) {
    console.error("Me error:", err);
    res.status(500).json({ error: "Failed to load user" });
  }
});

// Confirms an email address from the link in the message. No login needed: the link may be
// opened on another device. The token is single use and expires after 24 hours.
router.post("/verify-email", credentialLimiter, async (req, res) => {
  try {
    const token = req.body?.token;
    if (typeof token !== "string" || token.length < 20 || token.length > 200) {
      return res.status(400).json({ error: "This confirmation link is not valid", code: "INVALID_TOKEN" });
    }
    const user = await db.consumeEmailVerification(sha256(token));
    if (!user) {
      return res.status(400).json({ error: "This confirmation link is invalid or has expired", code: "INVALID_TOKEN" });
    }
    res.json({ ok: true, emailVerified: true });
  } catch (err) {
    console.error("Verify email error:", err);
    res.status(500).json({ error: "Could not confirm your email" });
  }
});

// 5 resends per hour per account, on top of the per-client credential limit
const resendLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 5, key: (req) => `resend:${req.userId}` });

router.post("/resend-verification", credentialLimiter, requireAuth, resendLimiter, async (req, res) => {
  try {
    const user = await db.getUserById(req.userId);
    if (!user) return res.status(404).json({ error: "User not found" });
    if (user.is_guest || !user.email) {
      return res.status(400).json({ error: "Save your account with an email first", code: "NO_EMAIL" });
    }
    if (user.email_verified) return res.json({ ok: true, alreadyVerified: true });
    try {
      const { sent } = await sendVerificationEmail(user);
      res.json({ ok: true, sent });
    } catch (err) {
      console.error("Resend verification failed:", err.message);
      res.status(502).json({ error: "We could not send the email. Please try again later.", code: "MAIL_FAILED" });
    }
  } catch (err) {
    console.error("Resend verification error:", err);
    res.status(500).json({ error: "Could not send the email" });
  }
});

// ---- Guest accounts ----
// 20 new guests per IP per hour; a bot can't flood the users table from one address.
const guestLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 20, maxPerBlock: 100 });
// Plus a global ceiling so many addresses together can't flood the users table
const globalGuestLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 500, key: () => "global" });

router.post("/guest", guestLimiter, globalGuestLimiter, async (req, res) => {
  try {
    // Strip bad characters and cap the length; an empty result falls back to a generated name
    const requested = sanitizeDisplayName(req.body?.displayName, "");
    const user = await db.createGuest(requested || generateGuestName());
    res.status(201).json({ user: publicUser(user), token: tokenFor(user) });
  } catch (err) {
    console.error("Guest error:", err);
    res.status(500).json({ error: "Could not start a guest session" });
  }
});

// Turn the signed-in guest into a permanent account, keeping the same user id
router.post("/claim", credentialLimiter, requireAuth, async (req, res) => {
  try {
    const { email, password, displayName } = req.body || {};
    const problem = credentialError({ email, password, displayName });
    if (problem) return res.status(400).json({ error: problem });
    let claimName = null;
    if (displayName !== undefined && displayName !== null && displayName !== "") {
      const nameCheck = validateDisplayName(displayName, 50);
      if (nameCheck.error) return res.status(400).json({ error: nameCheck.error });
      claimName = nameCheck.name;
    }
    const normalizedEmail = email.trim().toLowerCase();
    const existing = await db.getUserByEmail(normalizedEmail);
    if (existing) {
      return res.status(409).json({ error: "An account with this email already exists", code: "EMAIL_TAKEN" });
    }
    const passwordHash = await bcrypt.hash(password, 10);
    let user;
    try {
      user = await db.claimGuest(req.userId, {
        email: normalizedEmail,
        passwordHash,
        displayName: claimName,
      });
    } catch (err) {
      // Lost a race with another registration for the same email. Other unique
      // violations (e.g. a friend-code collision) are real errors, not "email taken".
      if (err.code === "23505" && /email/.test(err.constraint || "")) {
        return res.status(409).json({ error: "An account with this email already exists", code: "EMAIL_TAKEN" });
      }
      throw err;
    }
    if (!user) return res.status(400).json({ error: "This account is already saved", code: "NOT_GUEST" });

    refreshLiveSockets(req, user);
    sendVerificationInBackground(user);
    res.json({ user: publicUser(user), token: tokenFor(user) });
  } catch (err) {
    console.error("Claim error:", err);
    res.status(500).json({ error: "Could not save your account" });
  }
});


// ---- Google OAuth ----
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID;
const GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET;
const googleEnabled = !!(GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET);

// Lets the client hide the Google button when the server has no Google credentials
router.get("/providers", (_req, res) => {
  res.json({ google: googleEnabled });
});

// Purpose-bound tokens for the Google claim flow (see signPurposeToken). They can never be
// used as login tokens, and login tokens can never be used as either of these.
//   google-claim: issued to an authenticated guest, carried through Google in `state`
//   google-link:  issued by the callback, redeemed together with the guest's own bearer token
const GOOGLE_CLAIM_PURPOSE = "google-claim";
const GOOGLE_LINK_PURPOSE = "google-link";
const GOOGLE_FLOW_TTL = "10m";
// The client's own random CSRF value (crypto.randomUUID). Checked again in the browser.
const CSRF_STATE_RE = /^[A-Za-z0-9_-]{8,128}$/;
// Joins the CSRF value and the claim token in the OAuth `state`. Not used by either format.
const STATE_SEP = "~";

function callbackRedirect(res, params) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) qs.set(k, v);
  res.redirect(`${CLIENT_ORIGIN}/auth/callback?${qs.toString()}`);
}

function requireGoogle(res) {
  if (googleEnabled) return true;
  res.status(503).json({ error: "Google sign-in is not configured", code: "GOOGLE_NOT_CONFIGURED" });
  return false;
}

// Step 1 of a Google claim: the signed-in guest asks for a signed, 10-minute claim state.
// The guest's id goes through Google only inside this signed value, never as a raw id.
router.post("/google/claim-start", credentialLimiter, requireAuth, async (req, res) => {
  if (!requireGoogle(res)) return;
  try {
    const user = await db.getUserById(req.userId);
    if (!user) return res.status(404).json({ error: "User not found" });
    if (!user.is_guest) return res.status(400).json({ error: "This account is already saved", code: "NOT_GUEST" });
    const claimState = signPurposeToken(GOOGLE_CLAIM_PURPOSE, { userId: user.id }, GOOGLE_FLOW_TTL);
    res.json({ claimState });
  } catch (err) {
    console.error("Google claim-start error:", err);
    res.status(500).json({ error: "Could not start Google sign-in" });
  }
});

// Step 3 of a Google claim: the browser that holds the guest's bearer token redeems the link
// ticket from the callback. Linking here, rather than in the callback, means a forged
// "save with Google" link can't attach a victim's Google account to an attacker's guest:
// the ticket only works for the guest whose own token is presented.
router.post("/google/claim-complete", credentialLimiter, requireAuth, async (req, res) => {
  if (!requireGoogle(res)) return;
  try {
    const ticket = verifyPurposeToken(req.body?.link, GOOGLE_LINK_PURPOSE);
    if (!ticket?.userId || typeof ticket.googleId !== "string") {
      return res.status(400).json({ error: "This Google sign-in has expired. Please try again.", code: "LINK_EXPIRED" });
    }
    if (ticket.userId !== req.userId) {
      return res.status(403).json({ error: "This Google sign-in was started by a different profile.", code: "LINK_MISMATCH" });
    }
    if (await db.getUserByGoogleId(ticket.googleId)) {
      return res.status(409).json({ error: "This Google account is already linked to another account.", code: "GOOGLE_TAKEN" });
    }
    let user;
    try {
      user = await db.claimGuest(req.userId, {
        googleId: ticket.googleId,
        email: ticket.email || null,
        avatarUrl: ticket.avatarUrl || null,
        emailVerified: true, // the ticket only carries an email Google reported as verified
      });
    } catch (err) {
      if (err.code === "23505" && /email/.test(err.constraint || "")) {
        return res.status(409).json({ error: "An account with this email already exists", code: "EMAIL_TAKEN" });
      }
      if (err.code === "23505" && /google/.test(err.constraint || "")) {
        return res.status(409).json({ error: "This Google account is already linked to another account.", code: "GOOGLE_TAKEN" });
      }
      throw err;
    }
    // Claimed meanwhile (another tab, or the email flow): fail safely, change nothing
    if (!user) return res.status(400).json({ error: "This account is already saved", code: "NOT_GUEST" });
    refreshLiveSockets(req, user);
    res.json({ user: publicUser(user), token: tokenFor(user) });
  } catch (err) {
    console.error("Google claim-complete error:", err);
    res.status(500).json({ error: "Could not save your account" });
  }
});

// Normal Google sign-in (also used by a guest choosing Google on the login page, which
// abandons the guest exactly like an email login does).
async function finishGoogleLogin(res, profile, state, app) {
  let user = await db.getUserByGoogleId(profile.googleId);
  if (user) {
    // Only refresh the avatar; the display name may have been chosen in-app (e.g. as a guest)
    if (profile.avatarUrl && profile.avatarUrl !== user.avatar_url) {
      user = await db.updateUser(user.id, { avatar_url: profile.avatarUrl });
    }
    return callbackRedirect(res, { token: tokenFor(user), state });
  }

  // profile.email is only set when Google reports the address as verified, so reaching a
  // matching account here means the person signing in controls that mailbox.
  const existingByEmail = profile.email ? await db.getUserByEmail(profile.email) : null;
  if (existingByEmail) {
    if (existingByEmail.google_id || existingByEmail.is_guest) {
      return callbackRedirect(res, { error: "email_in_use", state });
    }
    if (existingByEmail.password_hash && existingByEmail.email_verified) {
      // The password holder proved they own this mailbox too. Never merge two proven identities
      // automatically: they sign in with the password.
      return callbackRedirect(res, { error: "email_has_password", state });
    }
    // Either a credential-less row, or a password account whose email was never confirmed.
    // The latter may have been registered by someone who does not own the address, so its
    // password is dropped and its older sessions are revoked; the real owner (Google) keeps it.
    const linked = await db.linkGoogleToEmailAccount(existingByEmail.id, {
      googleId: profile.googleId,
      avatarUrl: profile.avatarUrl,
      dropPassword: !!existingByEmail.password_hash,
    });
    if (!linked) return callbackRedirect(res, { error: "email_in_use", state });
    if (existingByEmail.password_hash) revokeLiveSockets(app, linked.id);
    return callbackRedirect(res, { token: tokenFor(linked), state });
  }

  user = await db.createUser({
    email: profile.email,
    displayName: profile.displayName,
    googleId: profile.googleId,
    avatarUrl: profile.avatarUrl,
    emailVerified: true,
  });
  return callbackRedirect(res, { token: tokenFor(user), state });
}

// Step 2 of a Google claim, in the OAuth callback. Never merges accounts.
async function finishGoogleClaim(res, profile, claimToken, state) {
  const claim = verifyPurposeToken(claimToken, GOOGLE_CLAIM_PURPOSE);
  if (!claim?.userId) return callbackRedirect(res, { error: "claim_expired", state });

  // The Google account already has its own Declare account: sign in to it and abandon the
  // guest, the same as an email login while a guest. The client tells the user.
  const existingGoogle = await db.getUserByGoogleId(profile.googleId);
  if (existingGoogle) {
    return callbackRedirect(res, { token: tokenFor(existingGoogle), state, notice: "google_account_exists" });
  }

  const guest = await db.getUserById(claim.userId);
  if (!guest || !guest.is_guest) return callbackRedirect(res, { error: "already_saved", state });

  if (profile.email) {
    const byEmail = await db.getUserByEmail(profile.email);
    if (byEmail && byEmail.id !== guest.id) {
      return callbackRedirect(res, { error: byEmail.password_hash ? "email_has_password" : "email_in_use", state });
    }
  }

  const link = signPurposeToken(
    GOOGLE_LINK_PURPOSE,
    { userId: guest.id, googleId: profile.googleId, email: profile.email, avatarUrl: profile.avatarUrl },
    GOOGLE_FLOW_TTL
  );
  return callbackRedirect(res, { link, state });
}

// Splits the OAuth `state` back into the client's CSRF value and the optional claim token
function parseOAuthState(raw) {
  const value = typeof raw === "string" ? raw : "";
  const sep = value.indexOf(STATE_SEP);
  const csrf = sep === -1 ? value : value.slice(0, sep);
  const claimToken = sep === -1 ? null : value.slice(sep + 1);
  return { state: CSRF_STATE_RE.test(csrf) ? csrf : "", claimToken };
}

if (googleEnabled) {
  passport.use(
    new GoogleStrategy(
      {
        clientID: GOOGLE_CLIENT_ID,
        clientSecret: GOOGLE_CLIENT_SECRET,
        callbackURL: `${process.env.SERVER_URL || "http://localhost:3001"}/api/auth/google/callback`,
      },
      // No DB work here: the callback route decides between login and claim
      (_accessToken, _refreshToken, profile, done) => {
        const primary = profile.emails?.[0];
        // An unverified Google email is not stored or matched against existing accounts
        const verified = primary?.verified === true || primary?.verified === "true";
        done(null, {
          googleId: profile.id,
          email: verified && primary?.value ? primary.value.toLowerCase() : null,
          displayName: sanitizeDisplayName(profile.displayName, "Player", 50),
          avatarUrl: profile.photos?.[0]?.value || null,
        });
      }
    )
  );

  // The client generates `state` and checks it when we redirect back, so a forged
  // callback link (login CSRF) can't plant an attacker's token in this browser.
  // For a claim, the signed claim token rides along in the same `state`.
  router.get("/google", (req, res, next) => {
    const csrf = typeof req.query.state === "string" ? req.query.state : "";
    if (!CSRF_STATE_RE.test(csrf)) return callbackRedirect(res, { error: "invalid_state" });
    let oauthState = csrf;
    if (req.query.claim !== undefined) {
      const claimToken = typeof req.query.claim === "string" ? req.query.claim : "";
      if (!verifyPurposeToken(claimToken, GOOGLE_CLAIM_PURPOSE)) {
        return callbackRedirect(res, { error: "claim_expired", state: csrf });
      }
      oauthState = `${csrf}${STATE_SEP}${claimToken}`;
    }
    passport.authenticate("google", { scope: ["profile", "email"], session: false, state: oauthState })(req, res, next);
  });

  router.get("/google/callback", (req, res, next) => {
    const { state, claimToken } = parseOAuthState(req.query.state);
    passport.authenticate("google", { session: false }, async (err, profile) => {
      try {
        if (err) {
          console.error("Google OAuth error:", err);
          return callbackRedirect(res, { error: "oauth_failed", state });
        }
        if (!profile) return callbackRedirect(res, { error: "access_denied", state });
        if (claimToken !== null) return await finishGoogleClaim(res, profile, claimToken, state);
        return await finishGoogleLogin(res, profile, state, req.app);
      } catch (e) {
        console.error("Google callback error:", e);
        return callbackRedirect(res, { error: "oauth_failed", state });
      }
    })(req, res, next);
  });
} else {
  router.get("/google", (_req, res) =>
    res.status(503).json({ error: "Google OAuth not configured (set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET)" })
  );
  router.get("/google/callback", (_req, res) => callbackRedirect(res, { error: "oauth_not_configured" }));
}

// Exposed for unit checks of the token and state handling
export const _googleInternals = { revokeLiveSockets, finishGoogleLogin, finishGoogleClaim, parseOAuthState, GOOGLE_CLAIM_PURPOSE, GOOGLE_LINK_PURPOSE };

export default router;
