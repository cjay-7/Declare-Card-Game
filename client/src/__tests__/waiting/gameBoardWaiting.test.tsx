import { render, screen, fireEvent } from "@testing-library/react";
import "@testing-library/jest-dom";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { ctx, setScenario, socketMock } from "../table/harness";

vi.mock("../../contexts/GameContext", () => ({ useGameContext: () => ctx }));
vi.mock("../../socket", () => ({ default: socketMock }));
vi.mock("../../contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: "u", isGuest: true, friendCode: null, displayName: "Me" }, token: "t" }),
}));

import { GameBoard } from "../../components/GameBoard";

const mount = (onLeave?: () => void) =>
  render(<GameBoard initialRoomId="ROOM42" initialPlayerName="Me" onLeave={onLeave} />);

beforeEach(() => {
  setScenario({ players: 3 });
  ctx.gameState.gameStatus = "waiting";
  socketMock.emit.mockClear();
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 });
  Object.defineProperty(window, "innerHeight", { configurable: true, value: 844 });
});

describe("pre-game GameBoard mounts the waiting room", () => {
  it("shows the room code, seats and the host's Start Game", () => {
    mount(() => {});
    expect(screen.getByText("ROOM42")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copy room code" })).toBeInTheDocument();
    expect(screen.getAllByText("Open seat")).toHaveLength(3);
    expect(screen.queryByText(/Waiting for another player/)).toBeNull();
    expect(screen.getByRole("button", { name: "Menu" })).toBeInTheDocument();
  });

  it("Start Game emits start-game for the room, once", () => {
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Start Game" }));
    expect(socketMock.emit).toHaveBeenCalledWith("start-game", { roomId: "ROOM42" });
    expect(socketMock.emit.mock.calls.filter((c) => c[0] === "start-game")).toHaveLength(1);
  });

  it("a non-host sees the waiting text and no Start button", () => {
    ctx.gameState.players[0].isHost = false;
    ctx.gameState.players[1].isHost = true;
    mount();
    expect(screen.getByText("Waiting for Opp1 to start")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Start Game" })).toBeNull();
  });
});
