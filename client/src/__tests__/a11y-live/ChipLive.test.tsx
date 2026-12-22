import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { SRC_DIR } from "../design/scan";
const read = (rel: string) => readFileSync(join(SRC_DIR, rel), "utf8");

describe("GameBoard event chip line", () => {
  it("the chip line is a polite status region that is always mounted", () => {
    const src = read("components/GameBoard.tsx");
    const m = /<div\s+className="table-chipline"[^>]*>/.exec(src);
    expect(m).not.toBeNull();
    expect(m![0]).toContain('role="status"');
    expect(m![0]).toContain('aria-live="polite"');
  });
});
