import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";

const ctx = {
  gameState: {
    gameStatus: "ended",
    declarer: null,
    players: [
      { id: "p1", name: "Me", hand: [null, null], roundScore: 0, cumulativeScore: 0, isWinner: true },
      { id: "p2", name: "Other", hand: [null, null], roundScore: 0, cumulativeScore: 0, isWinner: false },
    ],
  } as any,
  myPlayer: { id: "p1" },
};
const authState = { user: { id: "g1", isGuest: true } as any };

vi.mock("../../contexts/GameContext", () => ({ useGameContext: () => ctx }));
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => authState }));

import GameEndScreen from "../../components/GameEndScreen";

const TEXT = "Save your account to keep your profile and add friends.";

function mount() {
  return render(
    <MemoryRouter initialEntries={["/game"]}>
      <Routes>
        <Route path="/game" element={<GameEndScreen onPlayAgain={vi.fn()} onReturnToLobby={vi.fn()} />} />
        <Route path="/register" element={<div>REGISTER PAGE</div>} />
      </Routes>
    </MemoryRouter>
  );
}

// Each mount is one finished game (the count is bumped once per mount)
function finishGame() {
  const r = mount();
  const shown = !!screen.queryByText(TEXT);
  return { shown, ...r };
}

beforeEach(() => {
  localStorage.clear();
  authState.user = { id: "g1", isGuest: true };
  ctx.gameState.gameStatus = "ended";
});

describe("GameEndScreen guest save-account banner", () => {
  it("shows on game 1, hidden on 2-3, shown again on 4 (and hidden on 5)", () => {
    const seen: boolean[] = [];
    for (let i = 0; i < 5; i++) {
      const g = finishGame();
      seen.push(g.shown);
      g.unmount();
    }
    expect(seen).toEqual([true, false, false, true, false]);
  });

  it("persists the count in storage", () => {
    finishGame().unmount();
    finishGame().unmount();
    expect(JSON.parse(localStorage.getItem("guestSavePrompt")!)).toEqual({ games: 2 });
  });

  it("dismiss hides the banner", () => {
    mount();
    expect(screen.getByText(TEXT)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByText(TEXT)).not.toBeInTheDocument();
  });

  it("Save navigates to /register", () => {
    mount();
    fireEvent.click(screen.getByRole("button", { name: /^Save/ }));
    expect(screen.getByText("REGISTER PAGE")).toBeInTheDocument();
  });

  it("never shows (or counts) for registered users", () => {
    authState.user = { id: "u1", isGuest: false };
    mount();
    expect(screen.queryByText(TEXT)).not.toBeInTheDocument();
    expect(localStorage.getItem("guestSavePrompt")).toBeNull();
  });

  it("does not count a game that has not ended", () => {
    ctx.gameState.gameStatus = "playing";
    mount();
    expect(localStorage.getItem("guestSavePrompt")).toBeNull();
  });

  it("shows the banner when storage is unavailable", () => {
    const broken = { getItem: () => { throw new Error("denied"); }, setItem: () => {}, removeItem: () => {}, clear: () => {} };
    vi.stubGlobal("localStorage", broken);
    try {
      mount();
      expect(screen.getByText(TEXT)).toBeInTheDocument();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("a re-render of the same mount does not double count", () => {
    const { rerender } = mount();
    rerender(
      <MemoryRouter initialEntries={["/game"]}>
        <Routes>
          <Route path="/game" element={<GameEndScreen onPlayAgain={vi.fn()} onReturnToLobby={vi.fn()} />} />
        </Routes>
      </MemoryRouter>
    );
    expect(JSON.parse(localStorage.getItem("guestSavePrompt")!)).toEqual({ games: 1 });
  });
});
