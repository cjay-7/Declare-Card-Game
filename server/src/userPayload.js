// Shared user payload helpers for routes outside auth.js.
// Mirrors publicUser/tokenFor in routes/auth.js; keep the two in step.
import { signToken } from "./authMiddleware.js";

const GUEST_TOKEN_TTL = "30d";
const REGISTERED_TOKEN_TTL = "7d";

export function publicUser(u) {
  return {
    id: u.id,
    email: u.email,
    displayName: u.display_name,
    friendCode: u.friend_code,
    avatarUrl: u.avatar_url,
    isGuest: !!u.is_guest,
  };
}

export function tokenFor(u) {
  return signToken(
    { userId: u.id, displayName: u.display_name, isGuest: !!u.is_guest },
    u.is_guest ? GUEST_TOKEN_TTL : REGISTERED_TOKEN_TTL
  );
}
