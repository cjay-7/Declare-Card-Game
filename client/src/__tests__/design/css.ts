import { join } from "node:path";
import { SRC_DIR, readText } from "./scan";

export function readIndexCss(): string {
  return readText(join(SRC_DIR, "index.css"));
}

/** Hex-valued custom properties declared in the first `:root { ... }` block. */
export function parseRootHexVars(css: string): Record<string, string> {
  const start = css.indexOf(":root");
  const open = css.indexOf("{", start);
  let depth = 0;
  let end = open;
  for (let i = open; i < css.length; i++) {
    if (css[i] === "{") depth++;
    if (css[i] === "}" && --depth === 0) {
      end = i;
      break;
    }
  }
  const block = css.slice(open + 1, end);
  const vars: Record<string, string> = {};
  for (const m of block.matchAll(/--([a-z0-9-]+)\s*:\s*(#[0-9a-fA-F]{6})\s*;/gi)) {
    vars[m[1]] = m[2];
  }
  return vars;
}

/** Every custom property name declared anywhere in the stylesheet. */
export function declaredVars(css: string): Set<string> {
  return new Set([...css.matchAll(/(?:^|[\s;{])--([a-z0-9-]+)\s*:/gi)].map((m) => m[1]));
}
