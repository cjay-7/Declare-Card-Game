import { describe, it, expect } from "vitest";
import { join } from "node:path";
import { CLIENT_DIR, SRC_DIR, readText } from "./scan";

const HOSTS = /fonts\.googleapis\.com|fonts\.gstatic\.com/g;

// WP1 self-hosts the fonts and sets this to 0.
const MAX_GOOGLE_FONT_REFS = 3;

describe("fonts", () => {
  it("third-party Google Fonts references only go down", () => {
    const files = [join(CLIENT_DIR, "index.html"), join(SRC_DIR, "index.css")];
    const count = files.reduce((n, f) => n + (readText(f).match(HOSTS) ?? []).length, 0);
    expect(count).toBeLessThanOrEqual(MAX_GOOGLE_FONT_REFS);
  });

  it.todo("fonts are served from /fonts with checksums");
});
