import { describe, it } from "vitest";
import { join } from "node:path";
import {
  CLIENT_DIR,
  SRC_DIR,
  countByFile,
  expectWithinCeilings,
  uiAndContextFiles,
} from "./scan";

const LEGACY: RegExp[] = [
  /--table-edge/g,
  /--table(?![-\w])/g, // not --table-pattern / --table-edge
  /--primary-light/g,
  /text-power/g,
  /border-power-strong/g,
  /bg-power-strong/g,
  /power-strong-hover/g,
  /--power(?![-\w])/g, // bare --power, not --power-peek etc.
];

// Ratchet: legacy token names per file. Counts may only go DOWN.
export const MAX_LEGACY: Record<string, number> = {
  "client/src/index.css": 4,
  "client/src/components/DebugStateDisplay.tsx": 1,
  "client/src/components/GameBoard.tsx": 5,
  "client/src/components/ActionPanel.tsx": 2,
  "client/src/components/HandGrid.tsx": 3,
  "client/src/components/PlayerInfo.tsx": 1,
  "client/src/components/RevealButton.tsx": 3,
  "client/tailwind.config.mjs": 3,
};

describe("no legacy tokens (ratchet)", () => {
  it("no file has more legacy token uses than its recorded ceiling", () => {
    const files = [
      ...uiAndContextFiles(),
      join(SRC_DIR, "index.css"),
      join(CLIENT_DIR, "tailwind.config.mjs"),
      join(CLIENT_DIR, "index.html"),
    ];
    const actual: Record<string, number> = {};
    for (const re of LEGACY) {
      for (const [file, n] of Object.entries(countByFile(files, re))) {
        actual[file] = (actual[file] ?? 0) + n;
      }
    }
    expectWithinCeilings(actual, MAX_LEGACY);
  });
});
