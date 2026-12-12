import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";

type TestUser = { id: string; email: string | null; displayName: string; friendCode: string | null; isGuest: boolean; emailVerified?: boolean };

const auth = { user: null as TestUser | null, token: "tok" as string | null, resendVerification: vi.fn() };
const setPlayerName = vi.fn();

vi.mock("../../contexts/AuthContext", async () => {
  const actual = await vi.importActual<typeof import("../../contexts/AuthContext")>("../../contexts/AuthContext");
  return { ...actual, useAuth: () => auth };
});
vi.mock("../../contexts/GameContext", () => ({ useGameContext: () => ({ setPlayerName }) }));
vi.mock("../../socket", async () => ({ default: (await import("../auth/socketMock")).socketMock }));

import Lobby from "../../components/Lobby";

const realUser = { id: "u1", email: "a@b.com", displayName: "Rae", friendCode: "ABC123", isGuest: false, emailVerified: true };
const guestUser = { id: "g1", email: null, displayName: "Guest 7", friendCode: null, isGuest: true };

// happy-dom has no Web Animations API; Material Tailwind's ripple / collapse call element.animate
(Element.prototype as unknown as { animate: unknown }).animate = vi.fn(() => ({ finished: Promise.resolve(), cancel: vi.fn(), onfinish: null }));

const onJoinRoom = vi.fn();
const onLogout = vi.fn();

function mount() {
  return render(
    <MemoryRouter initialEntries={["/lobby"]}>
      <Routes>
        <Route path="/lobby" element={<Lobby onJoinRoom={onJoinRoom} onLogout={onLogout} />} />
        <Route path="/game" element={<div>GAME</div>} />
        <Route path="/register" element={<div>REGISTER</div>} />
      </Routes>
    </MemoryRouter>
  );
}

beforeEach(() => {
  auth.user = realUser;
  auth.token = "tok";
  onJoinRoom.mockReset();
  onLogout.mockReset();
  setPlayerName.mockReset();
  // the lobby loads the friends list / pending requests for a saved account
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, json: async () => [] }) as Response));
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Lobby (characterization)", () => {
  it("shows the Declare heading, the signed-in player's name and friend code", () => {
    mount();
    expect(screen.getByRole("heading", { name: "Declare" })).toBeInTheDocument();
    expect(screen.getByText("Playing as")).toBeInTheDocument();
    expect(screen.getByText("Rae")).toBeInTheDocument();
    expect(screen.getByText("#ABC123")).toBeInTheDocument();
  });

  it("has a labelled room id field and a disabled join button while it is empty", () => {
    mount();
    expect(screen.getByLabelText("Room ID")).toHaveValue("");
    expect(screen.getByRole("button", { name: "Join Room" })).toBeDisabled();
  });

  it("upper-cases the typed room id, enables Join and puts the code on the button", () => {
    mount();
    fireEvent.change(screen.getByLabelText("Room ID"), { target: { value: "abc9" } });
    expect(screen.getByLabelText("Room ID")).toHaveValue("ABC9");
    expect(screen.getByRole("button", { name: /Join Room/ })).toBeEnabled();
    expect(screen.getByRole("button", { name: /Join Room/ })).toHaveTextContent("ABC9");
  });

  it("Join calls onJoinRoom with the room id and the player's name, then opens the game", () => {
    mount();
    fireEvent.change(screen.getByLabelText("Room ID"), { target: { value: "room1" } });
    fireEvent.click(screen.getByRole("button", { name: /Join Room/ }));
    expect(onJoinRoom).toHaveBeenCalledWith("ROOM1", "Rae");
    expect(setPlayerName).toHaveBeenCalledWith("Rae");
    expect(screen.getByText("GAME")).toBeInTheDocument();
  });

  it("New room makes a six-character code and joins it straight away", () => {
    mount();
    fireEvent.click(screen.getByRole("button", { name: "NEW ROOM" }));
    expect(onJoinRoom).toHaveBeenCalledTimes(1);
    expect(onJoinRoom.mock.calls[0][0]).toMatch(/^[A-Z0-9]{6}$/);
    expect(onJoinRoom.mock.calls[0][1]).toBe("Rae");
    expect(screen.getByText("GAME")).toBeInTheDocument();
  });

  it("offers a copy control only once there is a room code", () => {
    mount();
    expect(screen.queryByRole("button", { name: "Copy room code" })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Room ID"), { target: { value: "X1" } });
    expect(screen.getByRole("button", { name: "Copy room code" })).toBeInTheDocument();
  });

  it("opens the instructions from 'How to Play'", () => {
    mount();
    const before = document.body.textContent;
    fireEvent.click(screen.getByRole("button", { name: "How to Play" }));
    expect(document.body.textContent).not.toBe(before);
  });

  it("Sign out calls onLogout for a saved account", () => {
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(onLogout).toHaveBeenCalledTimes(1);
  });

  it("for a guest: shows a Guest marker and 'Save account', which leads to registration", () => {
    auth.user = guestUser;
    mount();
    expect(screen.getByText("Guest")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save account" }));
    expect(screen.getByText("REGISTER")).toBeInTheDocument();
  });

  it("lets a saved account start renaming via an edit-name control", () => {
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Edit display name" }));
    expect(screen.getByLabelText("Display name")).toHaveValue("Rae");
    expect(screen.getByRole("button", { name: "Save display name" })).toBeInTheDocument();
  });

  it("refuses an empty display name with a message instead of saving", () => {
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Edit display name" }));
    fireEvent.change(screen.getByLabelText("Display name"), { target: { value: "   " } });
    fireEvent.click(screen.getByRole("button", { name: "Save display name" }));
    expect(screen.getByText("Name can't be empty")).toBeInTheDocument();
  });

  it("shows the unconfirmed-email banner for an unverified saved account", () => {
    auth.user = { ...realUser, emailVerified: false };
    mount();
    expect(screen.getByRole("button", { name: "Send confirmation email" })).toBeInTheDocument();
  });
});
