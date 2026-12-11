import { describe, it, expect } from "vitest";
import { readIndexCss } from "./css";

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

  it.todo("cards show a non-animated reveal cue under reduced motion");
  it.todo("cards have an ink inner + marigold outer focus ring");
});
