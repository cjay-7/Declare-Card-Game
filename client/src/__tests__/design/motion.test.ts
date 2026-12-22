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

describe("screen-motion.css", () => {
  const css = readText(join(SRC_DIR, "screen-motion.css"));
  const keyframes = [...css.matchAll(/@keyframes\s+(\w+)\s*\{((?:[^{}]*\{[^{}]*\})*)\s*\}/g)];

  it("defines keyframes that animate only transform and opacity", () => {
    expect(keyframes.length).toBeGreaterThan(0);
    for (const [, name, body] of keyframes) {
      const props = [...body.matchAll(/([a-z-]+)\s*:/g)].map((m) => m[1]);
      for (const p of props) expect(["transform", "opacity"], `${name} animates ${p}`).toContain(p);
    }
  });

  it("uses motion tokens for durations and no raw hex colors", () => {
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    for (const m of css.matchAll(/animation\s*:\s*screen\w+\s+([^\s;]+)/g)) {
      expect(m[1]).toMatch(/^var\(--motion-dur-(fast|base|slow)\)$/);
    }
  });

  it("turns every animation off under prefers-reduced-motion", () => {
    const block = reducedMotionBlock(css);
    expect(block).not.toBeNull();
    expect(block).toMatch(/animation\s*:\s*none\s*!important/);
    expect(block).toMatch(/transition\s*:\s*none\s*!important/);
    expect(block).toMatch(/transform\s*:\s*none\s*!important/);
  });

  it("is imported once from main.tsx", () => {
    expect(readText(join(SRC_DIR, "main.tsx"))).toContain('import "./screen-motion.css"');
  });
});

describe("motion/motion.css (card flights)", () => {
  const css = readText(join(SRC_DIR, "motion", "motion.css"));
  const keyframes = [...css.matchAll(/@keyframes\s+(\w+)\s*\{((?:[^{}]*\{[^{}]*\})*)\s*\}/g)];

  it("defines keyframes that animate only transform and opacity", () => {
    expect(keyframes.length).toBeGreaterThan(0);
    for (const [, name, body] of keyframes) {
      const props = [...body.matchAll(/([a-z-]+)\s*:/g)].map((m) => m[1]);
      for (const p of props) expect(["transform", "opacity"], `${name} animates ${p}`).toContain(p);
    }
  });

  it("transitions nothing but transform and opacity", () => {
    for (const m of css.matchAll(/transition(?:-property)?\s*:\s*([^;]+);/g)) {
      const v = m[1].replace(/!important/, "").trim();
      if (v === "none") continue;
      expect(v).toMatch(/^(transform|opacity)\b/);
    }
  });

  it("uses tokens: no raw hex colours, motion tokens for timing", () => {
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    for (const m of css.matchAll(/animation\s*:\s*motion\w+\s+([^;]+);/g)) {
      expect(m[1]).toMatch(/var\(--motion-dur-(fast|base|slow)\)/);
      expect(m[1]).toMatch(/var\(--motion-ease-/);
    }
  });

  it("hides the flight layer and every flip under prefers-reduced-motion", () => {
    const block = reducedMotionBlock(css);
    expect(block).not.toBeNull();
    expect(block).toMatch(/\.flight-layer\s*\{[^}]*display\s*:\s*none\s*!important/);
    expect(block).toMatch(/animation\s*:\s*none\s*!important/);
    expect(block).toMatch(/transform\s*:\s*none\s*!important/);
  });

  it("keeps the hidden destination card in place (opacity only) and the layer click-through", () => {
    expect(css).toMatch(/\[data-flight-hidden\]\s*\{\s*opacity\s*:\s*0\s*!important;\s*\}/);
    expect(css).toMatch(/\.flight-layer\s*\{[^}]*pointer-events\s*:\s*none/);
  });
});

describe("table.css swap glow (Queen/King)", () => {
  const css = readText(join(SRC_DIR, "table.css"));

  it("animates only opacity: swap-glow keyframes hold no box-shadow", () => {
    const m = /@keyframes\s+swap-glow\s*\{((?:[^{}]*\{[^{}]*\})*)\s*\}/.exec(css);
    expect(m).not.toBeNull();
    const props = [...m![1].matchAll(/([a-z-]+)\s*:/g)].map((x) => x[1]);
    expect(props.length).toBeGreaterThan(0);
    for (const p of props) expect(p).toBe("opacity");
  });

  it("the ring is a static shadow on ::after in the power tokens' colours", () => {
    const after = /\.hand-slot\[data-swapped\]::after\s*\{([^}]*)\}/.exec(css);
    expect(after).not.toBeNull();
    expect(after![1]).toMatch(/box-shadow\s*:[^;]*var\(--swap-color\)/);
    expect(after![1]).toMatch(/animation\s*:\s*swap-glow\b/);
    expect(after![1]).toMatch(/pointer-events\s*:\s*none/);
    expect(css).toMatch(/\.hand-slot\[data-swapped="blind"\]\s*\{\s*--swap-color:\s*var\(--power-blind\)/);
    expect(css).toMatch(/\.hand-slot\[data-swapped="seen"\]\s*\{\s*--swap-color:\s*var\(--power-seen\)/);
    // The slot itself never animates (no box-shadow keyframes on the card)
    const slot = /\.hand-slot\[data-swapped\]\s*\{([^}]*)\}/.exec(css);
    expect(slot![1]).not.toMatch(/animation/);
  });

  it("SwapFlight is removed (card swaps fly through the motion engine)", () => {
    expect(() => readText(join(SRC_DIR, "components", "SwapFlight.tsx"))).toThrow();
  });
});
