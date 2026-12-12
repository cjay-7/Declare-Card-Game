import { describe, it, expect } from "vitest";
import { join } from "node:path";
import { declaredVars, parseRootHexVars, readIndexCss } from "./css";
import { CLIENT_DIR, readText } from "./scan";

// Custom properties referenced by tailwind.config.mjs but not (yet) defined in
// index.css. The actual undefined set must be a SUBSET of this list, so it can
// only shrink as later work packages define or remove them.
const KNOWN_UNDEFINED: string[] = [];

describe("tailwind.config.mjs var() references", () => {
  it("every referenced custom property is defined in index.css", () => {
    const tw = readText(join(CLIENT_DIR, "tailwind.config.mjs"));
    const referenced = new Set([...tw.matchAll(/var\(\s*--([a-z0-9-]+)/gi)].map((m) => m[1]));
    const defined = declaredVars(readIndexCss());
    const undefinedNow = [...referenced].filter((n) => !defined.has(n)).sort();
    const unexpected = undefinedNow.filter((n) => !KNOWN_UNDEFINED.includes(n));
    expect(unexpected).toEqual([]);
  });
});

describe("Declare palette values in index.css :root", () => {
  const EXPECTED: Record<string, string> = {
    ink: "#17112B",
    "surface-container": "#1C1434",
    "surface-container-high": "#261A49",
    "surface-container-highest": "#2F2257",
    "on-surface": "#FFF4E0",
    primary: "#FFC21A",
    "primary-hover": "#E6AC0C",
    "on-primary": "#17112B",
    declare: "#FF5A5F",
    cream: "#FFF4E0",
    "power-plain": "#F2E2C4",
    "power-peek": "#2FD3A6",
    "power-spy": "#4CC3FF",
    "power-skip": "#FF7A59",
    "power-blind": "#B08CFF",
    "power-seen": "#FFC21A",
    "power-zero": "#FF6FB5",
    "suit-red": "#D7263D",
    "suit-black": "#17112B",
    "suit-red-on-field": "#6D131F", // red suit symbol on the power fields (4.5:1 on all seven)
    "card-charcoal": "#2B2B30", // frame of clubs and spades (symbols stay --suit-black)
  };
  const vars = parseRootHexVars(readIndexCss());

  it.each(Object.entries(EXPECTED))("--%s is %s", (name, hex) => {
    expect(vars[name]?.toLowerCase()).toBe(hex.toLowerCase());
  });
});
