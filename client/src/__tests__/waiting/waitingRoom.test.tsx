import { render, screen, fireEvent, within, waitFor, cleanup } from "@testing-library/react";
import "@testing-library/jest-dom";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const auth: { user: unknown; token: string | null } = { user: null, token: null };
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => auth }));
vi.mock("../../socket", () => ({ default: { emit: vi.fn(), on: vi.fn(), off: vi.fn() } }));

import { WaitingRoom, type WaitingPlayer } from "../../components/WaitingRoom";

const NAMES = ["Me", "Maya", "Leo", "Priya", "Ben", "Ana"];
const players = (n: number): WaitingPlayer[] =>
  NAMES.slice(0, n).map((name, i) => ({ id: i === 0 ? "me" : `p${i}`, name, isHost: i === 0 }));

const setViewport = (w: number, h: number) => {
  Object.defineProperty(window, "innerWidth", { configurable: true, value: w });
  Object.defineProperty(window, "innerHeight", { configurable: true, value: h });
};

const mount = (over: Partial<React.ComponentProps<typeof WaitingRoom>> = {}) => {
  const onStart = vi.fn();
  const utils = render(
    <WaitingRoom roomId="K7Q2XM" players={players(3)} myId="me" isHost onStart={onStart} {...over} />
  );
  return { onStart, ...utils };
};

const setClipboard = (writeText: unknown) =>
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });

const seatedText = (n: number) =>
  screen.getByText((_, el) => el?.tagName === "P" && el.textContent === `${n}/6 seated`);

beforeEach(() => {
  setViewport(390, 844);
  auth.user = { id: "u1", isGuest: false, friendCode: "ABC123", displayName: "Me" };
  auth.token = "tok";
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => ({
      ok: true,
      json: async () =>
        String(url).endsWith("/api/friends")
          ? [
              { id: "f1", friend_id: "u2", display_name: "Zed", isOnline: true },
              { id: "f2", friend_id: "u3", display_name: "Yan", isOnline: false },
            ]
          : [],
    }))
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("room code", () => {
  it("shows the code and copies it with visible feedback", async () => {
    const writeText = vi.fn(async () => undefined);
    setClipboard(writeText);
    mount();
    expect(screen.getByText("K7Q2XM")).toBeInTheDocument();
    const btn = screen.getByRole("button", { name: "Copy room code" });
    fireEvent.click(btn);
    expect(writeText).toHaveBeenCalledWith("K7Q2XM");
    await waitFor(() => expect(screen.getByText("Copied")).toBeInTheDocument());
    expect(screen.getByRole("status")).toHaveTextContent("Room code copied");
  });

  it("says so when the clipboard is blocked", async () => {
    setClipboard(vi.fn(async () => { throw new Error("no"); }));
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Copy room code" }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent(/copy/i));
  });
});

describe("seats", () => {
  for (const n of [1, 2, 3, 4, 5, 6]) {
    it(`${n} player(s): ${n}/6 seated, six seats, ${6 - n} open`, () => {
      mount({ players: players(n) });
      expect(seatedText(n)).toBeInTheDocument();
      const seats = within(screen.getByRole("list", { name: "Seats" })).getAllByRole("listitem");
      expect(seats).toHaveLength(6);
      expect(screen.queryAllByText("Open seat")).toHaveLength(6 - n);
      for (const name of NAMES.slice(1, n)) expect(screen.getByText(new RegExp(name))).toBeInTheDocument();
    });
  }

  it("marks you and the host in the name plates", () => {
    mount({ players: players(2) });
    expect(screen.getByText("You · host")).toBeInTheDocument();
  });

  it("updates live when a player joins or leaves", () => {
    const { rerender, onStart } = mount({ players: players(2) });
    expect(seatedText(2)).toBeInTheDocument();
    rerender(<WaitingRoom roomId="K7Q2XM" players={players(4)} myId="me" isHost onStart={onStart} />);
    expect(seatedText(4)).toBeInTheDocument();
    expect(screen.getByText("Priya")).toBeInTheDocument();
    rerender(<WaitingRoom roomId="K7Q2XM" players={players(3)} myId="me" isHost onStart={onStart} />);
    expect(screen.queryByText("Priya")).toBeNull();
  });
});

describe("start", () => {
  it("host with 2+ players can start; the handler fires once", () => {
    const { onStart } = mount({ players: players(2) });
    const start = screen.getByRole("button", { name: "Start Game" });
    expect(start).toBeEnabled();
    fireEvent.click(start);
    expect(onStart).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/needs at least 2 players/)).toBeNull();
  });

  it("host alone: Start is disabled and the note says why", () => {
    const { onStart } = mount({ players: players(1) });
    const start = screen.getByRole("button", { name: "Start Game" });
    expect(start).toBeDisabled();
    expect(screen.getByText(/needs at least 2 players/)).toBeInTheDocument();
    fireEvent.click(start);
    expect(onStart).not.toHaveBeenCalled();
  });

  it("six players: no open seats and Start is enabled", () => {
    mount({ players: players(6) });
    expect(screen.queryByText("Open seat")).toBeNull();
    expect(screen.getByRole("button", { name: "Start Game" })).toBeEnabled();
  });

  it("non-host sees who they are waiting for and no Start button", () => {
    mount({ players: players(3), myId: "p1", isHost: false });
    expect(screen.getByText("Waiting for Me to start")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Start Game" })).toBeNull();
  });

  it("the old placeholder text is gone", () => {
    mount({ players: players(1) });
    expect(screen.queryByText(/Waiting for another player/)).toBeNull();
  });
});

describe("invite friends", () => {
  it("guests are asked to save their account; no friends list", () => {
    auth.user = { id: "g", isGuest: true, friendCode: null, displayName: "Guest" };
    setViewport(1280, 720);
    mount();
    const link = screen.getByText("Save account to invite friends");
    expect(link.closest("a")).toHaveAttribute("href", "/register");
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(screen.queryByText("Zed")).toBeNull();
  });

  it("registered users see invite rows inline on wide screens", async () => {
    setViewport(1280, 720);
    mount();
    expect(await screen.findByText("Zed")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Invite" })).toHaveLength(2);
  });

  it("on a phone the list sits behind an Invite friends toggle", async () => {
    mount();
    expect(screen.queryByText("Zed")).toBeNull();
    const toggle = screen.getByRole("button", { name: /Invite friends/ });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(await screen.findByText("Zed")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Close invite list" }));
    expect(screen.queryByText("Zed")).toBeNull();
  });
});

describe("invite sheet details", () => {
  it("Escape closes the sheet even after focus has left it", async () => {
    mount();
    fireEvent.click(screen.getByRole("button", { name: /Invite friends/ }));
    await screen.findByText("Zed");
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(screen.queryByText("Zed")).toBeNull();
  });

  it("a wide but short window keeps the list behind the toggle", () => {
    setViewport(800, 480);
    mount();
    expect(screen.getByRole("button", { name: /Invite friends/ })).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("Zed")).toBeNull();
  });
});

describe("top bar", () => {
  it("renders the menu passed in by the board", () => {
    mount({ menu: <button aria-label="Menu">m</button> });
    expect(screen.getByRole("button", { name: "Menu" })).toBeInTheDocument();
  });
});
