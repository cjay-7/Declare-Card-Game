/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const card = (rank: string, suit: string, value: number) => ({ id: rank + suit, rank, suit, value, isRevealed: false });

const ctx: any = {
  gameState: null,
  myPlayer: { id: "me" },
};
vi.mock("../../contexts/GameContext", () => ({ useGameContext: () => ctx }));
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u", isGuest: false } }) }));

import GameEndScreen from "../../components/GameEndScreen";

function setGame(winners: string[], me = { roundScore: 3, roundPoints: 9, cumulativeScore: 14 }) {
  ctx.gameState = {
    gameStatus: "ended",
    declarer: "me",
    players: [
      { id: "me", name: "Me", hand: [card("2", "hearts", 2), card("A", "spades", 1)], ...me, isWinner: winners.includes("me") },
      { id: "op", name: "Opp", hand: [card("K", "spades", 13)], roundScore: 13, roundPoints: -13, cumulativeScore: -4, isWinner: winners.includes("op") },
    ],
  };
}

const mount = (onPlayAgain = vi.fn(), onReturnToLobby = vi.fn()) =>
  render(
    <MemoryRouter>
      <GameEndScreen onPlayAgain={onPlayAgain} onReturnToLobby={onReturnToLobby} />
    </MemoryRouter>
  );

beforeEach(() => {
  localStorage.clear();
  // Material-free buttons need no animate stub, but keep jsdom safe for dialogs
  (Element.prototype as any).animate ??= () => ({ cancel() {}, finished: Promise.resolve() });
});

describe("GameEndScreen result panel", () => {
  it("shows a win with the crown, cumulative points and this round's delta", () => {
    setGame(["me"]);
    mount();
    expect(screen.getByText(/You won!/)).toBeInTheDocument();
    expect(screen.queryByText(/Game Over/)).not.toBeInTheDocument();
    const totalLabel = screen.getByText("Your total points");
    expect(totalLabel.nextElementSibling).toHaveTextContent("14");
    expect(screen.getByText("+9 this round")).toBeInTheDocument();
  });

  it("shows a loss and names the winner", () => {
    setGame(["op"], { roundScore: 20, roundPoints: -20, cumulativeScore: -6 });
    mount();
    expect(screen.getByText(/You lost/)).toBeInTheDocument();
    expect(screen.getByText(/Better luck next round\. Opp won\./)).toBeInTheDocument();
    expect(screen.getByText("−20 this round".replace("−", "-"))).toBeInTheDocument();
  });

  it("handles a round with no winner", () => {
    setGame([]);
    mount();
    expect(screen.getByText("No winner this round")).toBeInTheDocument();
  });

  it("uses the winners from the game-ended event over player flags", () => {
    setGame(["me"]);
    mount();
    act(() => {
      window.dispatchEvent(new CustomEvent("game-ended-winners", { detail: { winners: ["op"] } }));
    });
    expect(screen.getByText(/You lost/)).toBeInTheDocument();
  });

  it("opens and closes the points breakdown (button, Escape)", () => {
    setGame(["me"]);
    mount();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "How were points calculated?" }));
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(screen.getByText("1. Hand values")).toBeInTheDocument();
    expect(screen.getByText(/2♥ = 2 · A♠ = 1/)).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "How were points calculated?" }));
    fireEvent.click(screen.getAllByRole("button", { name: "Close" })[0]);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("Play again and Return to lobby call their handlers", () => {
    setGame(["me"]);
    const again = vi.fn();
    const lobby = vi.fn();
    mount(again, lobby);
    fireEvent.click(screen.getByRole("button", { name: "Play again" }));
    fireEvent.click(screen.getByRole("button", { name: "Return to lobby" }));
    expect(again).toHaveBeenCalledOnce();
    expect(lobby).toHaveBeenCalledOnce();
  });

  it("renders nothing while the game is not over", () => {
    setGame(["me"]);
    ctx.gameState.gameStatus = "playing";
    const { container } = mount();
    expect(container).toBeEmptyDOMElement();
  });
});
