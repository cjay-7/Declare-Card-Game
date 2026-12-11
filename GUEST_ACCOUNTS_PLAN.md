# Guest Accounts ("Play Now, Save Later") Plan

Goal: a first-time visitor lands in the lobby and can create or join a room in one click. No registration is needed. They get a temporary profile that they can later upgrade to a permanent account without losing their friend code, friends, or in-progress game.

Reference pattern: guest or anonymous accounts that are later linked to a real credential. Examples are Unity's anonymous auth and linking, and Riot guest accounts. I couldn't find Plato-specific documentation, so this plan follows the general pattern, not Plato's exact behavior.

## 1. Current state (what the code does today)

| Area | Today | File |
|---|---|---|
| Entry | `/` redirects to `/login` unless a user is loaded. `/lobby` and `/game` require `user`. | `client/src/App.tsx` |
| Auth | Email/password and Google OAuth. Backend is Postgres with a 7-day JWT (`userId`, `displayName`). | `server/src/routes/auth.js`, `authMiddleware.js` |
| Users table | `email` and `password_hash` are already nullable. `google_id` is unique. `friend_code` is unique. | `server/src/db.js` |
| Socket | The handshake already accepts an optional token and a stable `clientId`. It already has a "guest fallback" comment. Rejoin after reload works by `clientId`. | `server/index.js:44-58, 338` |
| Friends and invites | Friendships and notifications have FKs to `users.id`. Invites and online presence are keyed on `socket.userId`. | `server/src/routes/friends.js`, `index.js:294` |
| Lobby | The player name comes from `user.displayName`. | `Lobby.tsx:30` |

Useful consequence: a guest can be a normal `users` row with null credentials. Claiming the account is then an UPDATE on the same row, so the `id` never changes. Friends, friend code, and notifications stay attached with no data migration.

Two things I noticed that affect this work:
1. Nothing appears to handle the client route `/auth/callback`, which the Google OAuth flow redirects to. It would hit `NotFound`. The Google flow needs fixing for the claim flow anyway.
2. `JWT_SECRET` falls back to `"dev-secret-change-in-production"`. Guest endpoints make a leaked or default secret worse, so production must fail startup without it.

## 1b. Corrections after independent review

- Seats are keyed by the browser's `clientId`, not the user id. If a guest signs in to a different account in the same browser, that account inherits the seat.
- There is no Google button in the UI today, and no Google claim yet. `startGoogleSignIn()` and the `/auth/callback` state check exist but nothing calls them.
- A guest token is rejected once its row is claimed (REST, socket handshake, `optionalAuth`).
- Credential endpoints (`/register`, `/login`, `/claim`) are rate limited, guest creation has a per-client and a global cap, and IPv6 clients are bucketed by /64.
- Known and not addressed: no email verification (an attacker can claim someone's email and later get Google linked to it); a renamed guest keeps the old name inside a room; no rename UI; the save prompt shows once per mount, not every third game; two tabs opened with no token each create a guest.

## 2. Design

### Data model
Migration in `initDb()`, written idempotently like the existing ones:
```sql
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_guest BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ DEFAULT NOW();
CREATE INDEX IF NOT EXISTS idx_users_guest_seen ON users(last_seen_at) WHERE is_guest;
```
Existing users default to `is_guest = false`. A guest is a row with `is_guest = true`, `email`, `password_hash`, and `google_id` all null, and a generated `display_name`.

### API
| Endpoint | Auth | Behavior |
|---|---|---|
| `POST /api/auth/guest` | none, rate-limited | Creates a guest user with an optional `displayName`. Otherwise it generates a name such as "Swift Otter 42". Returns `{ user, token }`. The token has `isGuest: true` and a 30-day life. |
| `POST /api/auth/claim` | `requireAuth` | Body `{ email, password, displayName? }`. Run a single atomic `UPDATE users SET email, password_hash, is_guest=false ... WHERE id=$1 AND is_guest=true` (no explicit transaction needed). Read `is_guest` from the DB, never from the token. Returns `{ user, token }` with a fresh 7-day token. Errors: 409 if the email is taken (client offers "Sign in instead"), 400 if the user is not a guest, 400 for validation. |
| `GET /api/auth/me` | `requireAuth` | Adds `isGuest` to the response. Touches `last_seen_at` (throttled to once per hour). Re-issues a token when under half its life remains, so active guests don't expire. |
| `POST /api/auth/login` | none | Unchanged. If the request carries a guest token, the client discards the guest after login (see "Sign in to an existing account"). |
| Google claim | see Phase 4 | The guest token is passed as a signed, short-lived `state` through OAuth. The callback links `google_id` to that guest row. |

All user payloads gain `isGuest`, and the token payload gains `isGuest` for UI hints only.

### Sign in to an existing account while a guest
This is the hard case. The guest has a row and the existing account is a different row. v1 behavior:
- Switch to the existing account and abandon the guest row. Cleanup deletes it later.
- Before switching, the UI warns: "Signing in replaces this guest profile."
- Optional v2: merge by moving the guest's friendships to the account. Skip it in v1, because guests can't have friends (below).

### Guest permissions
| Feature | Guest |
|---|---|
| Create or join a room, play, reconnect after reload | Yes |
| Share a room code or link to invite | Yes |
| Friends panel, friend code shown, friend requests | No. Show a locked state: "Save your account to add friends." |
| `send-game-invite` socket event | No. Check `socket.isGuest`, set from the token on connect. |
| Receiving friend requests | No. The friends router rejects guest targets. |

Reject the friend features server-side with `403 { code: "GUEST_NOT_ALLOWED" }`. Hiding the UI is not enough.

### Claim without breaking a live game
`saveSession()` currently calls `socket.reconnectWithAuth()`, which drops the socket. During a claim, skip the reconnect. Only swap the token in `localStorage`. The `userId` is unchanged and the server keys the seat by `clientId`. The socket keeps its stale `displayName` and `isGuest` until its next reconnect. To avoid that, add a small server hook that updates `socket.isGuest` and `socket.displayName` for the user's sockets in `onlineUsers` after a successful claim.

### Lifecycle and cleanup
- Guest identity lives in `localStorage` (`token`). Clearing storage or switching browsers loses it. Say so in the UI ("Save your account so you don't lose it").
- Cleanup job: delete guests where `is_guest AND last_seen_at < NOW() - interval '60 days'`. Run it at server start and then on a `setInterval` every 24 hours. The host sleeps, so start-up is the reliable trigger. Cascading FKs clean up any related rows.
- Abuse control: add `express-rate-limit` on `/guest` (for example 20 per hour per IP) and a global ceiling on guest creation per hour.

## 3. Client changes

### `AuthContext.tsx`
- Add `isGuest` to `AuthUser`.
- Add `playAsGuest(displayName?)`, `claim(email, password, displayName?)`, and `claimWithGoogle()`.
- On mount with no token: call `playAsGuest()` automatically. If the server is waking, reuse the existing retry loop and show the existing loader.
- If `/me` returns 404 or 401 for a stored token, drop it and provision a fresh guest. A real account's expired token should instead land on `/login`. Use `isGuest` from the last-known user in `localStorage` to decide which.
- `logout()` for a guest asks for confirmation first, and offers "Save account" as the primary action.

### `App.tsx` routing
- `/` goes to `/lobby` for everyone. Remove the redirect to `/login`.
- `/lobby` and `/game` require `user` (guest or not).
- `/login` and `/register` redirect to `/lobby` only when `user && !user.isGuest`. Guests must be able to reach them.
- Add the missing `/auth/callback` route. It reads `?token=` or `?error=`, stores the token, and navigates to `/lobby`.

### Pages and components
- `Register.tsx`: if the current user is a guest, switch to claim mode. The heading reads "Save your account". It calls `claim()` and preserves the current name. Include a "Sign in instead" link.
- `Login.tsx`: if the current user is a guest, show the "replaces this guest profile" note.
- `Lobby.tsx`: show a "Guest" chip with a "Save account" button. Allow the guest to rename themselves. Hide the friend code and show the locked state on the friends button.
- `FriendsPanel.tsx`: for guests, render the locked state with a claim CTA.
- `GameEndScreen.tsx`: after a game finishes, show a dismissible "Save your progress" prompt. Show it again after every third game if not claimed.
- Follow `DESIGN.md` for tokens, as `CLAUDE.md` requires. Read it before building the UI.

## 4. Phases

1. **Server foundation.** Migration, `createGuest`, `POST /guest`, `POST /claim`, `isGuest` in payloads, rate limit, startup check that `JWT_SECRET` is set in production. Done when curl can create a guest, claim it, and the same `id` is returned.
2. **Client core.** `AuthContext` changes, routing changes, `/auth/callback`, claim without socket reconnect. Done when a fresh browser reaches the lobby in one step and can start a game.
3. **Permissions and UI.** Server-side friend and invite gating, plus the lobby, friends, register, login, and end-screen UI. Done when a guest sees the locked friends state and a claim flow completes.
4. **Google claim.** Signed `state` carrying the guest id, link on callback, conflict handling. If the Google account already exists, sign in to it and abandon the guest, with the same warning as email login.
5. **Cleanup and hardening.** Stale-guest job, `last_seen_at` throttle, token refresh, logs and counters for guests created and claimed.

## 5. Testing

The server has no test setup today (`npm test` is a placeholder). Add a minimal `node:test` suite against a test Postgres for:
- Guest creation returns a token with `isGuest`.
- Claim keeps the same `id` and `friend_code`.
- Claim with a taken email returns 409 and leaves the guest unchanged.
- Claiming twice, or claiming a non-guest, returns 400.
- Friend endpoints return 403 for guests.
- Two concurrent claims with the same email: one succeeds, one fails.

Client (Vitest, already configured): `AuthContext` auto-provisions when there is no token, route guards allow guests on `/register`, and claim does not call `reconnectWithAuth`.

Manual matrix:
- Fresh browser to guest to play a full game.
- Reload mid-game as a guest and rejoin the same seat.
- Claim mid-game and confirm the game continues.
- Clear storage and confirm a new guest is created.
- Guest signs in to an existing account and sees the warning.
- Claim with a taken email shows the sign-in prompt.
- Existing real users log in as before.

## 6. Open questions

1. **Auto-provision or button?** Auto-provision on first load is the lowest friction, but crawlers and bots create guest rows. The alternative is a "Play now" button on a landing page. Recommendation: auto-provision, with the rate limit and the cleanup job above.
2. **Should guests get friends?** Recommendation: no in v1, since it keeps the merge case trivial.
3. **Guest lifetime.** 30-day token and 60-day cleanup is a guess. Adjust to how often your players return.
4. **Google claim in v1?** It is Phase 4 and can ship after email claim.
5. **Merge on sign-in.** Skipped in v1. Revisit if guests accumulate stats worth keeping.
