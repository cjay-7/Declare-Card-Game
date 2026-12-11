import { describe, it } from "vitest";
import {
  countByFile,
  expectWithinCeilings,
  uiAndContextFiles,
} from "./scan";

const HEX = /#[0-9a-fA-F]{6}\b/g;
const PALETTE =
  /\b(bg|text|border|ring|from|to|fill|stroke)-(red|green|blue|yellow|amber|purple|gray|slate|zinc|orange|pink|emerald|indigo|sky|teal|neutral|white|black)(-[0-9]{2,3})?\b/g;

// Ratchet: raw #RRGGBB literals plus Tailwind palette classes (hex + palette
// combined) in components, pages and contexts. Counts may only go DOWN.
export const MAX_RAW_COLORS: Record<string, number> = {
  "client/src/components/FriendsPanel.tsx": 5,
  "client/src/contexts/PlayerContext.tsx": 7,
  "client/src/components/ActionPanel.tsx": 13,
  "client/src/components/Card.tsx": 5,
  "client/src/components/DebugStateDisplay.tsx": 3,
  "client/src/components/Deck.tsx": 1,
  "client/src/components/DeclareModal.tsx": 8,
  "client/src/components/ErrorBoundary.tsx": 8,
  "client/src/components/GameBoard.tsx": 3,
  "client/src/components/GameInstructionsModal.tsx": 4,
  "client/src/components/HandGrid/DeclarationMode.tsx": 2,
  "client/src/components/HandGrid.tsx": 13,
  "client/src/components/InlineCardDeclaration.tsx": 7,
  "client/src/components/InviteNotification.tsx": 3,
  "client/src/components/Lobby.tsx": 4,
  "client/src/components/NotificationSystem.tsx": 3,
  "client/src/components/PlayerInfo.tsx": 5,
  "client/src/components/PlayerList.tsx": 1,
  "client/src/components/ScoreBreakdownDialog.tsx": 1,
  "client/src/components/ViewBottomCardsButton.tsx": 2,
  "client/src/pages/AuthCallback.tsx": 1,
  "client/src/pages/Login.tsx": 1,
  "client/src/pages/NotFound.tsx": 1,
  "client/src/pages/Register.tsx": 1,
  "client/src/pages/VerifyEmail.tsx": 1,
};

describe("no raw colours in UI source (ratchet)", () => {
  it("no file has more raw colours than its recorded ceiling", () => {
    const files = uiAndContextFiles();
    const actual: Record<string, number> = {};
    for (const re of [HEX, PALETTE]) {
      for (const [file, n] of Object.entries(countByFile(files, re))) {
        actual[file] = (actual[file] ?? 0) + n;
      }
    }
    expectWithinCeilings(actual, MAX_RAW_COLORS);
  });
});
