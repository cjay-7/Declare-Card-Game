// server/src/authMiddleware.js - JWT verification for REST and Socket.IO
import jwt from "jsonwebtoken";
import { getUserById } from "./db.js";

const secret = process.env.JWT_SECRET || "dev-secret-change-in-production";
if (!process.env.JWT_SECRET && process.env.NODE_ENV === "production") {
  throw new Error("JWT_SECRET must be set in production");
}

// Login tokens carry no `purpose` claim. Single-use tokens (e.g. the Google claim state)
// carry one, so neither kind can stand in for the other.
export function signToken(payload, expiresIn = "7d") {
  const { purpose: _ignored, ...rest } = payload || {};
  return jwt.sign(rest, secret, { expiresIn });
}

// Verifies a login token. Rejects any token that has a `purpose` claim.
export function verifyToken(token) {
  try {
    const decoded = jwt.verify(token, secret);
    if (!decoded || typeof decoded !== "object" || decoded.purpose !== undefined) return null;
    return decoded;
  } catch {
    return null;
  }
}

// Signs a short-lived token that is only valid for one named purpose (never as a login token).
export function signPurposeToken(purpose, payload, expiresIn) {
  if (typeof purpose !== "string" || !purpose) throw new Error("purpose is required");
  return jwt.sign({ ...payload, purpose }, secret, { expiresIn });
}

// Returns the payload only if the token is valid, unexpired and was issued for `purpose`.
export function verifyPurposeToken(token, purpose) {
  if (typeof token !== "string" || !token || typeof purpose !== "string" || !purpose) return null;
  try {
    const decoded = jwt.verify(token, secret);
    if (!decoded || typeof decoded !== "object" || decoded.purpose !== purpose) return null;
    return decoded;
  } catch {
    return null;
  }
}

/**
 * A guest token stops being valid once its row has been claimed. Without this, a guest
 * token that leaked before the claim would keep working as the permanent account.
 * Only guest tokens cost a DB lookup.
 */
export async function isStaleGuestToken(decoded) {
  if (!decoded?.isGuest) return false;
  const user = await getUserById(decoded.userId);
  return !user || !user.is_guest;
}

/**
 * Express middleware: require Authorization Bearer token and set req.user.
 */
export async function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization;
  const token = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : null;
  if (!token) {
    return res.status(401).json({ error: "Not authenticated" });
  }
  const decoded = verifyToken(token);
  if (!decoded?.userId) {
    return res.status(401).json({ error: "Invalid or expired token" });
  }
  try {
    if (await isStaleGuestToken(decoded)) {
      return res.status(401).json({ error: "Invalid or expired token" });
    }
  } catch (err) {
    return next(err);
  }
  req.userId = decoded.userId;
  req.user = { id: decoded.userId, displayName: decoded.displayName };
  next();
}

/**
 * Optional auth: set req.user if valid token present, but don't require it.
 */
export async function optionalAuth(req, res, next) {
  const authHeader = req.headers.authorization;
  const token = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : null;
  if (!token) return next();
  const decoded = verifyToken(token);
  if (decoded?.userId && !(await isStaleGuestToken(decoded).catch(() => true))) {
    req.userId = decoded.userId;
    req.user = { id: decoded.userId, displayName: decoded.displayName };
  }
  next();
}
