// REST helpers for profile edits. AuthContext is owned elsewhere, so these return the
// fresh {user, token} and let the caller store the token and broadcast `auth-user-updated`.

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:4000";

export interface ProfileUser {
  id: number | string;
  email?: string | null;
  displayName: string;
  friendCode?: string | null;
  avatarUrl?: string | null;
  isGuest?: boolean;
}

export interface RenameResult {
  user: ProfileUser;
  token: string;
}

export async function renameDisplayName(displayName: string, token: string): Promise<RenameResult> {
  const res = await fetch(`${API_URL}/api/profile/display-name`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ displayName }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || (res.status === 429 ? "Too many changes, try again later" : "Could not update name"));
  }
  return data as RenameResult;
}
