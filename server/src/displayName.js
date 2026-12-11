// One definition of "an acceptable display name", used by guest creation, register, claim,
// rename, Google sign-in and the socket join-room name, so a rule can't be missed in one place.

// Control chars (C0/C1), zero-width and bidi-override/isolate characters, BOM, line/paragraph separators
const FORBIDDEN = new RegExp(
  "[\\u0000-\\u001f\\u007f-\\u009f\\u061c\\u180e\\u200b-\\u200f\\u2028-\\u202e\\u2060-\\u2064\\u2066-\\u2069\\ufeff]"
);
const FORBIDDEN_GLOBAL = new RegExp(FORBIDDEN.source, "g");

export const DISPLAY_NAME_MAX = 30;

/** Validate a user-typed name. Returns { name } (trimmed) or { error }. */
export function validateDisplayName(value, max = DISPLAY_NAME_MAX) {
  if (typeof value !== "string") return { error: "Display name must be text" };
  const name = value.trim();
  if (name.length < 1) return { error: "Display name is required" };
  if (name.length > max) return { error: `Display name must be ${max} characters or fewer` };
  if (FORBIDDEN.test(name)) return { error: "Display name contains invalid characters" };
  return { name };
}

/** Lenient cleanup for names we don't control (Google profile, socket join-room): strip, don't reject. */
export function sanitizeDisplayName(value, fallback, max = DISPLAY_NAME_MAX) {
  if (typeof value !== "string") return fallback;
  const name = value.replace(FORBIDDEN_GLOBAL, "").trim().slice(0, max);
  return name || fallback;
}
