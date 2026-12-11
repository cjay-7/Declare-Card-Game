// Counter for the guest "save your account" prompt on the game-end screen.
// Shows after a guest's 1st finished game, then again every 3rd game (1, 4, 7, ...).

export const GUEST_PROMPT_STORAGE_KEY = "guestSavePrompt";
export const GUEST_PROMPT_EVERY = 3;

interface GuestPromptState {
  games: number;
}

/**
 * Stored count of finished games.
 * Returns 0 when nothing is stored (or the stored shape is wrong), and null when storage is
 * unavailable or holds unparseable JSON (callers then default to showing the prompt).
 */
export function readGames(): number | null {
  try {
    const raw = localStorage.getItem(GUEST_PROMPT_STORAGE_KEY);
    if (!raw) return 0;
    const parsed = JSON.parse(raw) as Partial<GuestPromptState> | null;
    const games = parsed?.games;
    return typeof games === "number" && Number.isFinite(games) && games >= 0
      ? Math.floor(games)
      : 0;
  } catch {
    return null;
  }
}

/**
 * Increments the stored finished-game count and returns the new value.
 * Returns null when storage is unavailable, so callers can default to showing the prompt.
 */
export function bumpGames(): number | null {
  const current = readGames();
  if (current === null) return null;
  const next = current + 1;
  try {
    const state: GuestPromptState = { games: next };
    localStorage.setItem(GUEST_PROMPT_STORAGE_KEY, JSON.stringify(state));
    return next;
  } catch {
    return null;
  }
}

/**
 * Whether the prompt should show for a given finished-game count (1-based).
 * A null count means storage failed, in which case the prompt is shown.
 */
export function shouldShowPrompt(games: number | null): boolean {
  if (games === null) return true;
  return games >= 1 && (games - 1) % GUEST_PROMPT_EVERY === 0;
}
