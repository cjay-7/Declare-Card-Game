// server/src/db.js - PostgreSQL connection and schema
import pg from "pg";
const { Pool } = pg;

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.warn("DATABASE_URL not set; auth and persistence will fail.");
}

const pool = connectionString
  ? new Pool({
      connectionString,
      max: 10,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 10000,
      // Render's external connection strings require SSL; internal ones don't
      ssl: connectionString.includes("render.com")
        ? { rejectUnauthorized: false }
        : undefined,
    })
  : null;

export async function query(text, params) {
  if (!pool) throw new Error("Database not configured (DATABASE_URL missing)");
  return pool.query(text, params);
}

export async function initDb() {
  if (!pool) return;
  await query(`
    CREATE TABLE IF NOT EXISTS users (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      email VARCHAR(255) UNIQUE,
      password_hash VARCHAR(255),
      display_name VARCHAR(255) NOT NULL,
      friend_code VARCHAR(10) UNIQUE,
      google_id VARCHAR(255) UNIQUE,
      avatar_url TEXT,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
    CREATE INDEX IF NOT EXISTS idx_users_google_id ON users(google_id);
  `);
  // Add friend_code column if it doesn't exist (migration for existing DBs)
  await query(`
    DO $$ BEGIN
      ALTER TABLE users ADD COLUMN IF NOT EXISTS friend_code VARCHAR(10) UNIQUE;
    EXCEPTION WHEN duplicate_column THEN NULL;
    END $$;
  `);
  await query("CREATE INDEX IF NOT EXISTS idx_users_friend_code ON users(friend_code)");
  // Guest accounts: a guest is a normal user row with no credentials, upgraded in place on claim
  await query("ALTER TABLE users ADD COLUMN IF NOT EXISTS is_guest BOOLEAN NOT NULL DEFAULT false");
  await query("ALTER TABLE users ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ DEFAULT NOW()");
  await query("CREATE INDEX IF NOT EXISTS idx_users_guest_seen ON users(last_seen_at) WHERE is_guest");
  // Email verification. Backfill only when the column is first added: Google only returns a
  // verified email, so those accounts are verified; existing password accounts stay unverified.
  const hasVerified = await query(
    "SELECT 1 FROM information_schema.columns WHERE table_name = 'users' AND column_name = 'email_verified'"
  );
  if (hasVerified.rowCount === 0) {
    await query("ALTER TABLE users ADD COLUMN email_verified BOOLEAN NOT NULL DEFAULT false");
    await query("UPDATE users SET email_verified = true WHERE google_id IS NOT NULL AND email IS NOT NULL");
  }
  // Tokens issued before this moment are rejected (set when an account is taken back from a squatter)
  await query("ALTER TABLE users ADD COLUMN IF NOT EXISTS sessions_valid_after TIMESTAMPTZ");
  await query(`
    CREATE TABLE IF NOT EXISTS email_verifications (
      token_hash CHAR(64) PRIMARY KEY,
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      email VARCHAR(255) NOT NULL,
      expires_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_email_verifications_user ON email_verifications(user_id);
  `);
  await query(`
    CREATE TABLE IF NOT EXISTS friendships (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      requester_id UUID REFERENCES users(id) ON DELETE CASCADE,
      addressee_id UUID REFERENCES users(id) ON DELETE CASCADE,
      status VARCHAR(20) DEFAULT 'pending',
      created_at TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE(requester_id, addressee_id)
    );
    CREATE INDEX IF NOT EXISTS idx_friendships_requester ON friendships(requester_id);
    CREATE INDEX IF NOT EXISTS idx_friendships_addressee ON friendships(addressee_id);

    CREATE TABLE IF NOT EXISTS notifications (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id UUID REFERENCES users(id) ON DELETE CASCADE,
      type VARCHAR(50) NOT NULL,
      from_user_id UUID REFERENCES users(id) ON DELETE CASCADE,
      payload JSONB DEFAULT '{}',
      read BOOLEAN DEFAULT false,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, read);
  `);
  console.log("Database schema ready.");
}

// Generate a unique 6-character friend code (e.g. "A1B2C3")
async function generateFriendCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I to avoid confusion
  for (let attempt = 0; attempt < 20; attempt++) {
    let code = "";
    for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
    const existing = await query("SELECT 1 FROM users WHERE friend_code = $1", [code]);
    if (existing.rows.length === 0) return code;
  }
  throw new Error("Failed to generate unique friend code");
}

// Backfill friend codes for users that don't have one yet
export async function backfillFriendCodes() {
  if (!pool) return;
  const res = await query("SELECT id FROM users WHERE friend_code IS NULL AND NOT is_guest");
  for (const row of res.rows) {
    const code = await generateFriendCode();
    await query("UPDATE users SET friend_code = $1 WHERE id = $2", [code, row.id]);
  }
  if (res.rows.length > 0) console.log(`Backfilled friend codes for ${res.rows.length} users.`);
}

export async function getUserById(id) {
  const res = await query(
    "SELECT id, email, display_name, friend_code, avatar_url, google_id, is_guest, email_verified, sessions_valid_after, created_at FROM users WHERE id = $1",
    [id]
  );
  return res.rows[0] || null;
}

export async function getUserByEmail(email) {
  const res = await query("SELECT * FROM users WHERE email = $1", [email]);
  return res.rows[0] || null;
}

export async function getUserByGoogleId(googleId) {
  const res = await query("SELECT * FROM users WHERE google_id = $1", [googleId]);
  return res.rows[0] || null;
}

export async function createUser({ email, passwordHash, displayName, googleId, avatarUrl, emailVerified = false }) {
  const friendCode = await generateFriendCode();
  const res = await query(
    `INSERT INTO users (email, password_hash, display_name, friend_code, google_id, avatar_url, email_verified)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING id, email, display_name, friend_code, avatar_url, google_id, email_verified, created_at`,
    [email || null, passwordHash || null, displayName, friendCode, googleId || null, avatarUrl || null, !!(email && emailVerified)]
  );
  return res.rows[0];
}

// ---- Guest accounts ----
// Guests get no friend code until they claim the account (friends are a real-account feature).
export async function createGuest(displayName) {
  const res = await query(
    `INSERT INTO users (display_name, is_guest)
     VALUES ($1, true)
     RETURNING id, email, display_name, friend_code, avatar_url, google_id, is_guest, email_verified, created_at`,
    [displayName]
  );
  return res.rows[0];
}

// Upgrade a guest in place so id, and anything attached to it, is preserved.
// Returns the updated user, or null if the row is missing or is not a guest.
// Throws a pg unique violation (code 23505) if the email/google id is already taken.
export async function claimGuest(id, { email, passwordHash, googleId, displayName, avatarUrl, emailVerified = false }) {
  const friendCode = await generateFriendCode();
  const res = await query(
    `UPDATE users
        SET email = COALESCE($2, email),
            password_hash = COALESCE($3, password_hash),
            google_id = COALESCE($4, google_id),
            display_name = COALESCE($5, display_name),
            friend_code = COALESCE(friend_code, $6),
            avatar_url = COALESCE($7, avatar_url),
            email_verified = $8,
            is_guest = false,
            updated_at = NOW()
      WHERE id = $1 AND is_guest = true
      RETURNING id, email, display_name, friend_code, avatar_url, google_id, is_guest, email_verified, created_at`,
    [id, email || null, passwordHash || null, googleId || null, displayName || null, friendCode, avatarUrl || null, !!(email && emailVerified)]
  );
  return res.rows[0] || null;
}

// Throttled by the WHERE clause: at most one write per hour per user
export async function touchLastSeen(id) {
  await query(
    "UPDATE users SET last_seen_at = NOW() WHERE id = $1 AND (last_seen_at IS NULL OR last_seen_at < NOW() - interval '1 hour')",
    [id]
  );
}

export async function deleteStaleGuests(days = 60) {
  const res = await query(
    "DELETE FROM users WHERE is_guest AND COALESCE(last_seen_at, created_at) < NOW() - ($1 || ' days')::interval",
    [String(days)]
  );
  return res.rowCount;
}

// ---- Email verification ----
// Replaces any earlier pending token for the user, so only the newest link works.
export async function createEmailVerification(userId, email, tokenHash, ttlHours = 24) {
  await query("DELETE FROM email_verifications WHERE user_id = $1", [userId]);
  await query(
    `INSERT INTO email_verifications (token_hash, user_id, email, expires_at)
     VALUES ($1, $2, $3, NOW() + ($4 || ' hours')::interval)`,
    [tokenHash, userId, email, String(ttlHours)]
  );
}

// Single use: the token is deleted whether or not it still matches the user's email.
// Returns the verified user row, or null if the token is unknown, expired or stale.
export async function consumeEmailVerification(tokenHash) {
  const del = await query(
    "DELETE FROM email_verifications WHERE token_hash = $1 AND expires_at > NOW() RETURNING user_id, email",
    [tokenHash]
  );
  const row = del.rows[0];
  if (!row) return null;
  const res = await query(
    `UPDATE users SET email_verified = true, updated_at = NOW()
      WHERE id = $1 AND email = $2 AND NOT is_guest
      RETURNING id, email, display_name, friend_code, avatar_url, google_id, is_guest, email_verified, created_at`,
    [row.user_id, row.email]
  );
  return res.rows[0] || null;
}

export async function deleteExpiredEmailVerifications() {
  const res = await query("DELETE FROM email_verifications WHERE expires_at < NOW()");
  return res.rowCount;
}

// Google proved ownership of the address, so link it to the existing account for that email.
// With dropPassword (the account's email was never verified) the password is removed and every
// token issued before now is rejected: whoever registered the address first may be a squatter.
// Returns the updated user, or null if the account no longer qualifies.
export async function linkGoogleToEmailAccount(id, { googleId, avatarUrl, dropPassword }) {
  const res = await query(
    `UPDATE users
        SET google_id = $2,
            avatar_url = COALESCE($3, avatar_url),
            email_verified = true,
            password_hash = CASE WHEN $4 THEN NULL ELSE password_hash END,
            sessions_valid_after = CASE WHEN $4 THEN NOW() ELSE sessions_valid_after END,
            updated_at = NOW()
      WHERE id = $1 AND google_id IS NULL AND NOT is_guest AND ($4 = false OR NOT email_verified)
      RETURNING id, email, display_name, friend_code, avatar_url, google_id, is_guest, email_verified, created_at`,
    [id, googleId, avatarUrl || null, !!dropPassword]
  );
  if (res.rows[0]) await query("DELETE FROM email_verifications WHERE user_id = $1", [id]);
  return res.rows[0] || null;
}

export async function updateUser(id, fields) {
  const allowed = ["display_name", "avatar_url", "email", "password_hash", "google_id"];
  const updates = [];
  const values = [];
  let i = 1;
  for (const [key, value] of Object.entries(fields)) {
    const col = key.replace(/([A-Z])/g, "_$1").toLowerCase().replace(/^_/, "");
    if (allowed.includes(col) && value !== undefined) {
      updates.push(`${col} = $${i}`);
      values.push(value);
      i++;
    }
  }
  if (updates.length === 0) return getUserById(id);
  updates.push("updated_at = NOW()");
  values.push(id);
  await query(`UPDATE users SET ${updates.join(", ")} WHERE id = $${i}`, values);
  return getUserById(id);
}

export async function getUserByDisplayName(displayName) {
  const res = await query(
    "SELECT id, email, display_name, friend_code, avatar_url FROM users WHERE LOWER(display_name) = LOWER($1) AND NOT is_guest",
    [displayName]
  );
  return res.rows[0] || null;
}

export async function getUserByFriendCode(friendCode) {
  const res = await query(
    "SELECT id, email, display_name, friend_code, avatar_url, is_guest FROM users WHERE UPPER(friend_code) = UPPER($1)",
    [friendCode]
  );
  return res.rows[0] || null;
}

export async function sendFriendRequest(requesterId, addresseeId) {
  const res = await query(
    `INSERT INTO friendships (requester_id, addressee_id)
     VALUES ($1, $2)
     ON CONFLICT (requester_id, addressee_id) DO NOTHING
     RETURNING *`,
    [requesterId, addresseeId]
  );
  return res.rows[0] || null;
}

export async function respondFriendRequest(id, status, addresseeId) {
  const res = await query(
    `UPDATE friendships SET status = $1
     WHERE id = $2 AND addressee_id = $3
     RETURNING *`,
    [status, id, addresseeId]
  );
  return res.rows[0] || null;
}

export async function getFriends(userId) {
  const res = await query(
    `SELECT
       f.id,
       CASE WHEN f.requester_id = $1 THEN f.addressee_id ELSE f.requester_id END AS friend_id,
       CASE WHEN f.requester_id = $1 THEN u2.display_name ELSE u1.display_name END AS display_name,
       CASE WHEN f.requester_id = $1 THEN u2.avatar_url ELSE u1.avatar_url END AS avatar_url
     FROM friendships f
     JOIN users u1 ON u1.id = f.requester_id
     JOIN users u2 ON u2.id = f.addressee_id
     WHERE (f.requester_id = $1 OR f.addressee_id = $1) AND f.status = 'accepted'`,
    [userId]
  );
  return res.rows;
}

export async function getPendingRequests(userId) {
  const res = await query(
    `SELECT f.id, f.created_at, u.id AS from_id, u.display_name, u.avatar_url
     FROM friendships f
     JOIN users u ON u.id = f.requester_id
     WHERE f.addressee_id = $1 AND f.status = 'pending'
     ORDER BY f.created_at DESC`,
    [userId]
  );
  return res.rows;
}

export async function createNotification(userId, type, fromUserId, payload = {}) {
  const res = await query(
    `INSERT INTO notifications (user_id, type, from_user_id, payload)
     VALUES ($1, $2, $3, $4)
     RETURNING *`,
    [userId, type, fromUserId, JSON.stringify(payload)]
  );
  return res.rows[0];
}

export async function getNotifications(userId) {
  const res = await query(
    `SELECT n.*, u.display_name AS from_display_name
     FROM notifications n
     JOIN users u ON u.id = n.from_user_id
     WHERE n.user_id = $1 AND n.read = false
     ORDER BY n.created_at DESC
     LIMIT 50`,
    [userId]
  );
  return res.rows;
}

export async function markNotificationsRead(userId) {
  await query("UPDATE notifications SET read = true WHERE user_id = $1", [userId]);
}

export { pool };
