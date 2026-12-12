import { describe, it, expect } from "vitest";
import { join } from "node:path";
import { readIndexCss } from "./css";
import { SRC_DIR, readText } from "./scan";

/** Body of the first `@media (prefers-reduced-motion: reduce) { ... }` block. */
function reducedMotionBlock(css: string): string | null {
  const m = /@media\s*\(\s*prefers-reduced-motion\s*:\s*reduce\s*\)\s*\{/.exec(css);
  if (!m) return null;
  let depth = 1;
  for (let i = m.index + m[0].length; i < css.length; i++) {
    if (css[i] === "{") depth++;
    if (css[i] === "}" && --depth === 0) return css.slice(m.index + m[0].length, i);
  }
  return null;
}

describe("reduced motion", () => {
  const block = reducedMotionBlock(readIndexCss());

  it("index.css has a prefers-reduced-motion: reduce block", () => {
    expect(block).not.toBeNull();
  });

  it("cuts animation durations with !important", () => {
    expect(block).toMatch(/animation-duration\s*:[^;]*!important/);
  });

  it("cuts transition durations with !important", () => {
    expect(block).toMatch(/transition-duration\s*:[^;]*!important/);
  });

  const cardCss = readText(join(SRC_DIR, "components", "card.css"));

  it("cards show a non-animated reveal cue under reduced motion", () => {
    const cardBlock = reducedMotionBlock(cardCss);
    expect(cardBlock).not.toBeNull();
    const rule = /\.card-root\[data-reveal="true"\]\s*\{([^}]*)\}/.exec(cardBlock!);
    expect(rule).not.toBeNull();
    expect(rule![1]).toMatch(/outline\s*:\s*\d+px\s+solid\s+var\(--[a-z-]+\)/);
    expect(rule![1]).not.toMatch(/animation|transition/);
  });

  it("cards have an ink inner + marigold outer focus ring", () => {
    const rule = /\.card-root:focus-visible\s*\{([^}]*)\}/.exec(cardCss);
    expect(rule).not.toBeNull();
    const shadow = /box-shadow\s*:\s*([^;]*);/.exec(rule![1])?.[1] ?? "";
    // The focus ring wraps the selection / power-target ring instead of replacing it.
    expect(shadow).toMatch(/var\(--card-ring-inline/);
    expect(shadow).toMatch(/0 0 0 5px var\(--ink\),\s*0 0 0 7px var\(--primary\)/);
  });
});
