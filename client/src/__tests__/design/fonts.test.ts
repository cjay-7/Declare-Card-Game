import { describe, it, expect } from "vitest";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { CLIENT_DIR, SRC_DIR, readText } from "./scan";

const HOSTS = /fonts\.googleapis\.com|fonts\.gstatic\.com/g;

// Fonts are self-hosted: no third-party font hosts may be referenced.
const MAX_GOOGLE_FONT_REFS = 0;

describe("fonts", () => {
  it("third-party Google Fonts references only go down", () => {
    const files = [join(CLIENT_DIR, "index.html"), join(SRC_DIR, "index.css")];
    const count = files.reduce((n, f) => n + (readText(f).match(HOSTS) ?? []).length, 0);
    expect(count).toBeLessThanOrEqual(MAX_GOOGLE_FONT_REFS);
  });

  it("fonts are served from /fonts with checksums", () => {
    const css = readText(join(SRC_DIR, "index.css"));
    const urls = [...css.matchAll(/url\(["']?\/fonts\/([^"')]+\.woff2)["']?\)/g)].map((m) => m[1]);
    expect(urls.length).toBeGreaterThan(0);

    const sums = new Map<string, string>();
    for (const line of readText(join(CLIENT_DIR, "public/fonts/CHECKSUMS.txt")).split("\n")) {
      const m = line.trim().match(/^([0-9a-f]{64})\s+\*?(\S+)$/);
      if (m) sums.set(m[2], m[1]);
    }
    for (const name of new Set(urls)) {
      const file = join(CLIENT_DIR, "public/fonts", name);
      expect(existsSync(file), `${name} exists`).toBe(true);
      const actual = createHash("sha256").update(readFileSync(file)).digest("hex");
      expect(sums.get(name), `${name} listed in CHECKSUMS.txt`).toBe(actual);
    }

    const html = readText(join(CLIENT_DIR, "index.html"));
    expect(html).not.toMatch(HOSTS);
  });
});
