/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const card = (rank: string, suit: string, value: number) => ({ id: rank + suit, rank, suit, value, isRevealed: false });

const ctx: any = { gameState: null, myPlayer: { id: "me" } };
const authState: any = { user: { id: "u", isGuest: false } };
vi.mock("../../contexts/GameContext", () => ({ useGameContext: () => ctx }));
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => authState }));

import GameEndScreen from "../../components/GameEndScreen";
import NamePlate from "../../components/NamePlate";
import PlayerInfo from "../../components/PlayerInfo";

function setGame(winners: string[], declarer: string | null = "me") {
  ctx.gameState = {
    gameStatus: "ended",
    declarer,
    players: [
      { id: "me", name: "Me", hand: [card("2", "hearts", 2), card("A", "spades", 1)], roundScore: 3, roundPoints: 9, cumulativeScore: 24, isWinner: winners.includes("me") },
      { id: "op", name: "Opp", hand: [card("K", "spades", 13), card("9", "hearts", 9)], roundScore: 22, roundPoints: -22, cumulativeScore: 5, isWinner: winners.includes("op") },
      { id: "c3", name: "Cleo", hand: [card("5", "clubs", 5)], roundScore: 5, roundPoints: -5, cumulativeScore: 1, isWinner: false },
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
  authState.user = { id: "u", isGuest: false };
  ctx.myPlayer = { id: "me" };
});

describe("round over: title and totals", () => {
  it("shows the win title as a heading with crown icons", () => {
    setGame(["me"]);
    mount();
    const h = screen.getByRole("heading", { level: 2 });
    expect(h).toHaveTextContent("You won!");
    expect(h.querySelectorAll("svg").length).toBe(2);
  });

  it("shows the loss and no-winner titles", () => {
    setGame(["op"]);
    const a = mount();
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("You lost");
    a.unmount();
    setGame([]);
    mount();
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("No winner this round");
  });

  it("labels the total and this round's points with the right numbers", () => {
    setGame(["me"]);
    mount();
    const label = screen.getByText("Your total points");
    expect(label.nextElementSibling).toHaveTextContent("24");
    expect(screen.getByText("+9 this round")).toBeInTheDocument();
  });
});

describe("round over: ranked list", () => {
  it("has one row per player with rank, name, hand total and cumulative score", () => {
    setGame(["me"]);
    mount();
    const list = screen.getByRole("list", { name: "Ranking" });
    const rows = within(list).getAllByRole("listitem");
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent("Me (you)");
    expect(rows[0]).toHaveTextContent("hand 3");
    expect(rows[0]).toHaveTextContent("24");
    expect(rows[1]).toHaveTextContent("Opp");
    expect(rows[1]).toHaveTextContent("hand 22");
    expect(rows[1].querySelector("[data-rank]")).toHaveTextContent("2");
    expect(rows[2].querySelector("[data-rank]")).toHaveTextContent("3");
  });

  it("marks the winner with a crown and the declarer with a DECLARED tag", () => {
    setGame(["me"], "op");
    mount();
    const rows = within(screen.getByRole("list", { name: "Ranking" })).getAllByRole("listitem");
    expect(within(rows[0]).getByRole("img", { name: "Winner" })).toBeInTheDocument();
    expect(within(rows[1]).queryByRole("img", { name: "Winner" })).toBeNull();
    expect(within(rows[1]).getByText("DECLARED")).toBeInTheDocument();
    expect(within(rows[0]).queryByText("DECLARED")).toBeNull();
    expect(rows[0]).toHaveAttribute("data-winner", "true");
    expect(rows[1]).not.toHaveAttribute("data-winner");
  });

  it("highlights only the player's own row via data-you", () => {
    setGame(["op"]);
    mount();
    const rows = within(screen.getByRole("list", { name: "Ranking" })).getAllByRole("listitem");
    const mine = rows.filter((r) => r.getAttribute("data-you") === "true");
    expect(mine).toHaveLength(1);
    expect(mine[0]).toHaveTextContent("Me");
  });
});

describe("round over: breakdown dialog", () => {
  it("is a labelled modal dialog; Escape closes it and focus returns to the opener", () => {
    setGame(["me"]);
    mount();
    const opener = screen.getByRole("button", { name: "How were points calculated?" });
    opener.focus();
    fireEvent.click(opener);
    const dialog = screen.getByRole("dialog", { name: "How the points were calculated" });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(dialog.contains(document.activeElement)).toBe(true);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it("keeps focus inside the dialog on Tab and Shift+Tab", () => {
    setGame(["me"]);
    mount();
    fireEvent.click(screen.getByRole("button", { name: "How were points calculated?" }));
    const dialog = screen.getByRole("dialog");
    const buttons = within(dialog).getAllByRole("button");
    const last = buttons[buttons.length - 1];
    last.focus();
    fireEvent.keyDown(document, { key: "Tab" });
    expect(document.activeElement).toBe(buttons[0]);
    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(last);
  });

  it("does not steal focus back when the screen re-renders while open", () => {
    setGame(["me"]);
    const { rerender } = mount();
    const opener = screen.getByRole("button", { name: "How were points calculated?" });
    opener.focus();
    fireEvent.click(opener);
    const dialog = screen.getByRole("dialog");
    const close = within(dialog).getAllByRole("button", { name: "Close" })[0];
    close.focus();
    rerender(
      <MemoryRouter>
        <GameEndScreen onPlayAgain={vi.fn()} onReturnToLobby={vi.fn()} />
      </MemoryRouter>
    );
    expect(dialog.contains(document.activeElement)).toBe(true);
  });
});

describe("round over: buttons and guest banner", () => {
  it("Play again is the primary action, Return to lobby is secondary; both call back", () => {
    setGame(["me"]);
    const again = vi.fn();
    const lobby = vi.fn();
    mount(again, lobby);
    const a = screen.getByRole("button", { name: "Play again" });
    const l = screen.getByRole("button", { name: "Return to lobby" });
    expect(a).toHaveAttribute("data-variant", "primary");
    expect(l).toHaveAttribute("data-variant", "secondary");
    fireEvent.click(a);
    fireEvent.click(l);
    expect(again).toHaveBeenCalledOnce();
    expect(lobby).toHaveBeenCalledOnce();
  });

  it("shows the save-account banner for guests only", () => {
    setGame(["me"]);
    authState.user = { id: "g", isGuest: true };
    const g = mount();
    expect(screen.getByText(/Save your account to keep your profile/)).toBeInTheDocument();
    g.unmount();
    localStorage.clear();
    authState.user = { id: "u", isGuest: false };
    mount();
    expect(screen.queryByText(/Save your account to keep your profile/)).toBeNull();
  });
});

describe("seat plate hand total", () => {
  it("NamePlate shows 'Name · total' only when a hand total is given", () => {
    const { rerender } = render(<NamePlate name="Maya" playerId="m" isActive={false} />);
    expect(screen.queryByTestId("name-plate-hand")).toBeNull();
    rerender(<NamePlate name="Maya" playerId="m" isActive={false} handTotal={8} />);
    expect(screen.getByTestId("name-plate-hand")).toHaveTextContent("8");
    expect(document.querySelector(".name-plate")).toHaveTextContent("Maya · 8");
  });

  it("PlayerInfo passes the hand total through", () => {
    render(<PlayerInfo name="Leo" playerId="l" isHost={false} isCurrentTurn={false} isCurrentPlayer={false} handTotal={29} />);
    expect(document.querySelector(".name-plate")).toHaveTextContent("Leo · 29");
  });
});
