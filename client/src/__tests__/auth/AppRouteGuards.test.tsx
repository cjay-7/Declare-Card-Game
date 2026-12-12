import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, act } from "@testing-library/react";
import { socketMock } from "./socketMock";
import { jsonResponse, guestUser, realUser } from "./authTestUtils";

vi.mock("../../socket", async () => ({ default: (await import("./socketMock")).socketMock }));
// Heavy game UI is irrelevant to routing; stub it so App mounts with its real routes + AuthProvider
vi.mock("../../components/Lobby", () => ({ default: () => <div>LOBBY PAGE</div> }));
vi.mock("../../components/GameBoard", () => ({ GameBoard: () => <div>GAME PAGE</div> }));
vi.mock("../../TestControlPanel", () => ({ default: () => null }));
vi.mock("../../components/KingPowerNotification", () => ({ default: () => null }));
vi.mock("../../components/GameInstructionsModal", () => ({ default: () => null }));
vi.mock("../../utils/googleSignIn", async () => {
  const actual = await vi.importActual<typeof import("../../utils/googleSignIn")>("../../utils/googleSignIn");
  return { ...actual, useGoogleEnabled: () => false };
});

import App from "../../App";

const fetchMock = vi.fn();

async function mountAt(path: string) {
  window.history.pushState({}, "", path);
  render(<App />);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
  Object.values(socketMock).forEach((m) => m.mockClear());
  socketMock.getMode.mockReturnValue("real");
  localStorage.clear();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("App route guards", () => {
  it("/ redirects to /lobby for a fresh visitor (auto guest)", async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { user: guestUser, token: "g" }));
    await mountAt("/");
    expect(window.location.pathname).toBe("/lobby");
    expect(screen.getByText("LOBBY PAGE")).toBeInTheDocument();
  });

  it("a guest can open /register in claim mode", async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { user: guestUser, token: "g" }));
    await mountAt("/register");
    expect(window.location.pathname).toBe("/register");
    expect(screen.getByRole("button", { name: "Save Account" })).toBeInTheDocument();
    expect(screen.getByText(/your scores and your friends on any device/)).toBeInTheDocument();
  });

  it("a guest can open /login", async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { user: guestUser, token: "g" }));
    await mountAt("/login");
    expect(window.location.pathname).toBe("/login");
    expect(screen.getByRole("button", { name: /sign in/i })).toBeInTheDocument();
  });

  it.each(["/login", "/register"])("a registered user is redirected from %s to /lobby", async (path) => {
    localStorage.setItem("token", "t");
    localStorage.setItem("authIsGuest", "0");
    fetchMock.mockResolvedValue(jsonResponse(200, { ...realUser }));
    await mountAt(path);
    expect(window.location.pathname).toBe("/lobby");
    expect(screen.getByText("LOBBY PAGE")).toBeInTheDocument();
  });

  it("shows 'Waking the server' (not /login) while a stored token can't be verified", async () => {
    localStorage.setItem("token", "t");
    localStorage.setItem("authIsGuest", "0");
    fetchMock.mockResolvedValue(jsonResponse(502));
    await mountAt("/lobby");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4500); // loader timer drops loading
    });
    expect(screen.getByText(/Waking the server/)).toBeInTheDocument();
    expect(window.location.pathname).toBe("/lobby");
    expect(localStorage.getItem("token")).toBe("t");
    // server comes back
    fetchMock.mockResolvedValue(jsonResponse(200, { ...realUser }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(screen.getByText("LOBBY PAGE")).toBeInTheDocument();
  });

  it("an expired real login (401) lands on /login from /lobby", async () => {
    localStorage.setItem("token", "t");
    localStorage.setItem("authIsGuest", "0");
    fetchMock.mockResolvedValue(jsonResponse(401));
    await mountAt("/lobby");
    expect(window.location.pathname).toBe("/login");
  });

  it("/game without a joined room goes back to /lobby", async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { user: guestUser, token: "g" }));
    await mountAt("/game");
    expect(window.location.pathname).toBe("/lobby");
  });

  describe("the table", () => {
    const seat = () => localStorage.setItem("declareSession", JSON.stringify({ roomId: "FULL1", playerName: "Me" }));
    const errorHandler = () => {
      const call = socketMock.on.mock.calls.find((c) => c[0] === "error");
      expect(call).toBeTruthy();
      return call![1] as (data?: { message?: string }) => void;
    };

    it("a 'table is full' rejection sends the player back to /lobby and forgets the saved room", async () => {
      fetchMock.mockResolvedValue(jsonResponse(200, { user: guestUser, token: "g" }));
      seat();
      await mountAt("/game");
      expect(screen.getByText("GAME PAGE")).toBeInTheDocument();
      await act(async () => {
        errorHandler()({ message: "This table is full (6 players max)" });
      });
      expect(window.location.pathname).toBe("/lobby");
      expect(window.history.state?.usr?.joinError).toBe("This table is full (6 players max)");
      expect(localStorage.getItem("declareSession")).toBeNull();
    });

    it("other server errors leave the player at the table", async () => {
      fetchMock.mockResolvedValue(jsonResponse(200, { user: guestUser, token: "g" }));
      seat();
      await mountAt("/game");
      await act(async () => {
        errorHandler()({ message: "Game already in progress" });
      });
      expect(window.location.pathname).toBe("/game");
      expect(localStorage.getItem("declareSession")).not.toBeNull();
    });

    it("the floating help button is shown in the lobby but hidden on the table", async () => {
      fetchMock.mockResolvedValue(jsonResponse(200, { user: guestUser, token: "g" }));
      await mountAt("/lobby");
      expect(screen.getByRole("button", { name: "Game Instructions (Alt+H)" })).toBeInTheDocument();
    });

    it("the floating help button is at least 44px (size lg = 46px min box)", async () => {
      fetchMock.mockResolvedValue(jsonResponse(200, { user: guestUser, token: "g" }));
      await mountAt("/lobby");
      const btn = screen.getByRole("button", { name: "Game Instructions (Alt+H)" });
      const min = /min-w-\[(\d+)px\]/.exec(btn.className);
      expect(min).not.toBeNull();
      expect(Number(min![1])).toBeGreaterThanOrEqual(44);
    });

    it("no floating help button on /game (it lives in the table Menu)", async () => {
      fetchMock.mockResolvedValue(jsonResponse(200, { user: guestUser, token: "g" }));
      seat();
      await mountAt("/game");
      expect(screen.queryByRole("button", { name: "Game Instructions (Alt+H)" })).toBeNull();
    });
  });

  it("/auth/callback does not mint a guest when there is no token", async () => {
    await mountAt("/auth/callback?error=access_denied");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByText("Google sign-in was cancelled.")).toBeInTheDocument();
  });
});
