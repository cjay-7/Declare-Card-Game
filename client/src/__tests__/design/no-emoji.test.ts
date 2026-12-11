import { describe, it, expect } from "vitest";
import { join } from "node:path";
import {
  SRC_DIR,
  countByFile,
  emojiScanFiles,
  expectWithinCeilings,
  readText,
} from "./scan";

// Emoji / pictograph code points. U+FE0E (text variation selector) is not in
// the ranges, so it is never counted. U+FE0F (emoji selector) is.
// eslint-disable-next-line no-misleading-character-class -- U+FE0F is counted on purpose
const EMOJI =/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B50}\u{FE0F}]/gu;

// Ratchet: current per-file counts (lines containing console. are ignored).
// Numbers may only go DOWN. Files not listed must have 0.
//
// Not user-visible UI (allowlisted at their current counts, still capped):
//   components/DebugStateDisplay.tsx, utils/DualPlayerMockSocket.ts,
//   contexts/*.tsx, socket.ts
// components/CardFace.tsx counts the suit glyphs; they must keep U+FE0E
// (see the second test).
export const MAX_EMOJI: Record<string, number> = {
  "client/src/components/ActionPanel.tsx": 19,
  "client/src/components/CardFace.tsx": 4,
  "client/src/components/DebugStateDisplay.tsx": 1,
  "client/src/components/DeclareModal.tsx": 2,
  "client/src/components/GameBoard.tsx": 6,
  "client/src/components/GameEndScreen.tsx": 5,
  "client/src/components/HandGrid/DeclarationMode.tsx": 8,
  "client/src/components/HandGrid.tsx": 3,
  "client/src/components/InlineCardDeclaration.tsx": 15,
  "client/src/components/KingPowerNotification.tsx": 6,
  "client/src/components/Lobby.tsx": 1,
  "client/src/components/PlayerInfo.tsx": 1,
  "client/src/components/PlayerList.tsx": 1,
  "client/src/components/ScoreBreakdownDialog.tsx": 5,
  "client/src/contexts/GameContext.tsx": 4,
  "client/src/contexts/PlayerContext.tsx": 1,
  "client/src/utils/DualPlayerMockSocket.ts": 39,
  "client/src/utils/roundResults.ts": 5,
  "client/src/socket.ts": 7,
};

describe("no emoji in UI source (ratchet)", () => {
  it("no file has more emoji than its recorded ceiling", () => {
    const actual = countByFile(emojiScanFiles(), EMOJI, (l) => l.includes("console."));
    expectWithinCeilings(actual, MAX_EMOJI);
  });

  it("CardFace suit glyphs keep the text variation selector U+FE0E", () => {
    const text = readText(join(SRC_DIR, "components", "CardFace.tsx"));
    expect(text).toContain("\uFE0E");
  });
});
