/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { SRC_DIR } from "../design/scan";
const read = (rel: string) => readFileSync(join(SRC_DIR, rel), "utf8");

const card = (rank: string, suit: string, value: number) => ({ id: rank + suit, rank, suit, value, isRevealed: false });
const ctx: any = { gameState: null, myPlayer: { id: "me" } };
const authState: any = { user: { id: "u", isGuest: false } };
vi.mock("../../contexts/GameContext", () => ({ useGameContext: () => ctx }));
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => authState }));

import GameEndScreen from "../../components/GameEndScreen";

beforeEach(() => {
  localStorage.clear();
  authState.user = { id: "u", isGuest: false };
  ctx.gameState = {
    gameStatus: "ended",
    declarer: "me",
    players: [
      { id: "me", name: "Me", isHost: false, hand: [card("2", "hearts", 2)], roundScore: 2, roundPoints: 5, cumulativeScore: 5, isWinner: true },
      { id: "op", name: "Hosty", isHost: true, hand: [card("K", "spades", 13)], roundScore: 13, roundPoints: -13, cumulativeScore: -4, isWinner: false },
    ],
  };
});

const mount = (props: any = {}) =>
  render(
    <MemoryRouter>
      <GameEndScreen onPlayAgain={vi.fn()} onReturnToLobby={vi.fn()} {...props} />
    </MemoryRouter>
  );

describe("GameEndScreen live region", () => {
  it("only the title is a live region, not the whole panel", () => {
    const { container } = mount();
    const live = container.querySelectorAll("[aria-live]");
    expect(live.length).toBe(1);
    expect(live[0].classList.contains("end-panel__title")).toBe(true);
    expect(container.querySelector(".end-panel")?.hasAttribute("aria-live")).toBe(false);
  });
});

describe("Play again for non-hosts", () => {
  it("non-host sees a waiting note and no active Play again", () => {
    mount({ isHost: false });
    expect(screen.getByText(/Waiting for Hosty to play again/)).toBeInTheDocument();
    const again = screen.queryByRole("button", { name: "Play again" });
    expect(again === null || (again as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole("button", { name: "Return to lobby" })).toBeEnabled();
  });

  it("host keeps an active Play again and no waiting note", () => {
    mount({ isHost: true });
    expect(screen.getByRole("button", { name: "Play again" })).toBeEnabled();
    expect(screen.queryByText(/Waiting for/)).toBeNull();
  });
});

describe("guest save prompt", () => {
  it("renders for guests with a Save button to /register and visible 'Save your account'", () => {
    authState.user = { id: "g", isGuest: true };
    mount();
    expect(screen.getByRole("status")).toHaveTextContent("Save your account");
    expect(screen.getByRole("button", { name: /^Save/ })).toBeInTheDocument();
  });

  it("no CSS rule hides .end-banner itself at any size", () => {
    const css = read("components/gameEnd.css");
    const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)];
    for (const [, sel, body] of rules) {
      const targetsBanner = sel.split(",").some((s) => /\.end-banner\s*$/.test(s.trim()));
      if (targetsBanner) expect(body).not.toMatch(/display\s*:\s*none/);
    }
  });

  it("dead .end-panel__crown rule is gone", () => {
    const css = read("components/gameEnd.css");
    expect(css).not.toContain("end-panel__crown");
  });
});

describe("disabled buttons dim", () => {
  it("the global button:disabled rule no longer forces opacity:1 !important", () => {
    const css = read("index.css");
    expect(css).not.toMatch(/opacity\s*:\s*1\s*!important/);
  });
});

describe("points link: the accessible name matches the visible label (WCAG 2.5.3)", () => {
  it("does not hide the short phone label from screen readers", () => {
    render(
      <MemoryRouter>
        <GameEndScreen onPlayAgain={() => {}} onReturnToLobby={() => {}} />
      </MemoryRouter>
    );
    const short = screen.getByText("How points work");
    expect(short).not.toHaveAttribute("aria-hidden");
    expect(screen.getByText("How were points calculated?")).not.toHaveAttribute("aria-hidden");
  });

  it("shows exactly one of the two labels at any width, via display:none (removed from the accessibility tree)", () => {
    const css = read("components/gameEnd.css");
    expect(css).toMatch(/\.end-link__short\s*\{\s*display:\s*none;/);
    expect(css).toMatch(/\.end-link__long\s*\{\s*display:\s*none;/);
  });
});
