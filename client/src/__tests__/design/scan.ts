import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { expect } from "vitest";

const here = dirname(fileURLToPath(import.meta.url));
/** <repo>/client */
export const CLIENT_DIR = resolve(here, "..", "..", "..");
/** <repo>/client/src */
export const SRC_DIR = join(CLIENT_DIR, "src");
/** <repo> */
export const REPO_DIR = resolve(CLIENT_DIR, "..");

export function repoRel(abs: string): string {
  return relative(REPO_DIR, abs).split(sep).join("/");
}

export function readText(abs: string): string {
  return readFileSync(abs, "utf8");
}

function isTestPath(p: string): boolean {
  return p.includes("__tests__") || /\.test\.tsx?$/.test(p);
}

function walk(abs: string, exts: string[], out: string[]): void {
  if (!existsSync(abs)) return;
  if (statSync(abs).isFile()) {
    if (!isTestPath(abs) && exts.some((e) => abs.endsWith(e))) out.push(abs);
    return;
  }
  for (const name of readdirSync(abs).sort()) {
    const child = join(abs, name);
    if (isTestPath(child)) continue;
    walk(child, exts, out);
  }
}

const CODE_EXTS = [".ts", ".tsx"];

/** Non-test sources in components and pages. */
export function uiSourceFiles(): string[] {
  const out: string[] = [];
  walk(join(SRC_DIR, "components"), CODE_EXTS, out);
  walk(join(SRC_DIR, "pages"), CODE_EXTS, out);
  return out;
}

/** UI sources plus contexts (used by colour and legacy-token scans). */
export function uiAndContextFiles(): string[] {
  const out = uiSourceFiles();
  walk(join(SRC_DIR, "contexts"), CODE_EXTS, out);
  return out;
}

/** Everything the emoji scan covers. */
export function emojiScanFiles(): string[] {
  const out = uiAndContextFiles();
  walk(join(SRC_DIR, "utils"), CODE_EXTS, out);
  walk(join(SRC_DIR, "socket.ts"), CODE_EXTS, out);
  return out;
}

/** Count regex matches across the whole text, optionally skipping lines. */
export function countMatches(
  text: string,
  re: RegExp,
  skipLine?: (line: string) => boolean,
): number {
  const flags = re.flags.includes("g") ? re.flags : re.flags + "g";
  let n = 0;
  for (const line of text.split("\n")) {
    if (skipLine?.(line)) continue;
    n += (line.match(new RegExp(re.source, flags)) ?? []).length;
  }
  return n;
}

export function countByFile(
  files: string[],
  re: RegExp,
  skipLine?: (line: string) => boolean,
): Record<string, number> {
  const result: Record<string, number> = {};
  for (const f of files) {
    const n = countMatches(readText(f), re, skipLine);
    if (n > 0) result[repoRel(f)] = n;
  }
  return result;
}

/** Fails if any file's count exceeds its ceiling (default 0). Lower is fine. */
export function expectWithinCeilings(
  actual: Record<string, number>,
  max: Record<string, number>,
): void {
  const over = Object.entries(actual)
    .filter(([file, n]) => n > (max[file] ?? 0))
    .map(([file, n]) => `${file}: ${n} > allowed ${max[file] ?? 0}`);
  expect(over).toEqual([]);
}
