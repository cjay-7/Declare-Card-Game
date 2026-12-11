import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";

type TestUser = { id: string; email: string | null; displayName: string; friendCode: string | null; isGuest: boolean; emailVerified?: boolean };

const auth = {
  user: null as TestUser | null,
  startError: null as string | null,
  login: vi.fn(),
  playAsGuest: vi.fn(),
};

vi.mock("../../contexts/AuthContext", async () => {
  const actual = await vi.importActual<typeof import("../../contexts/AuthContext")>("../../contexts/AuthContext");
  return { ...actual, useAuth: () => auth };
});
vi.mock("../../socket", async () => ({ default: (await import("../auth/socketMock")).socketMock }));
vi.mock("../../utils/googleSignIn", () => ({
  startGoogleSignIn: vi.fn(),
  useGoogleEnabled: () => false,
}));

import Login from "../../pages/Login";

function mount() {
  return render(
    <MemoryRouter initialEntries={["/login"]}>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/lobby" element={<div>LOBBY</div>} />
        <Route path="/register" element={<div>REGISTER</div>} />
      </Routes>
    </MemoryRouter>
  );
}

// happy-dom has no Web Animations API; Material Tailwind's button ripple calls element.animate
(Element.prototype as unknown as { animate: unknown }).animate = vi.fn(() => ({ finished: Promise.resolve(), cancel: vi.fn(), onfinish: null }));

beforeEach(() => {
  auth.user = null;
  auth.startError = null;
  auth.login.mockReset();
  auth.playAsGuest.mockReset();
});

describe("Login page (characterization)", () => {
  it("shows the Declare heading, email and password fields and a Sign In button", () => {
    mount();
    expect(screen.getByRole("heading", { name: "Declare" })).toBeInTheDocument();
    expect(screen.getByLabelText("Email")).toBeInTheDocument();
    expect(screen.getByLabelText("Password")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sign In" })).toBeInTheDocument();
  });

  it("submits the typed credentials to login and then goes to the lobby", async () => {
    auth.login.mockResolvedValue(undefined);
    mount();
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "me@x.com" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "secret1" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign In" }));
    await waitFor(() => expect(auth.login).toHaveBeenCalledWith("me@x.com", "secret1"));
    expect(await screen.findByText("LOBBY")).toBeInTheDocument();
  });

  it("shows the server message and stays on the page when login is rejected", async () => {
    auth.login.mockRejectedValue(new Error("Invalid email or password"));
    mount();
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "me@x.com" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "wrong" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign In" }));
    expect(await screen.findByText("Invalid email or password")).toBeInTheDocument();
    expect(screen.queryByText("LOBBY")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sign In" })).toBeEnabled();
  });

  it("links to the register page", () => {
    mount();
    expect(screen.getByRole("link", { name: "Register" })).toHaveAttribute("href", "/register");
  });

  it("offers 'Play as guest', which starts a guest session and goes to the lobby", async () => {
    auth.playAsGuest.mockResolvedValue(undefined);
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Play as guest" }));
    await waitFor(() => expect(auth.playAsGuest).toHaveBeenCalledTimes(1));
    expect(await screen.findByText("LOBBY")).toBeInTheDocument();
  });

  it("shows an error when the guest session cannot be started", async () => {
    auth.playAsGuest.mockRejectedValue(new Error("Guests are unavailable"));
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Play as guest" }));
    expect(await screen.findByText("Guests are unavailable")).toBeInTheDocument();
  });

  it("toggles password visibility with the show/hide control", () => {
    mount();
    const pw = screen.getByLabelText("Password") as HTMLInputElement;
    expect(pw.type).toBe("password");
    fireEvent.click(screen.getByRole("button", { name: "Show password" }));
    expect(pw.type).toBe("text");
    expect(screen.getByRole("button", { name: "Hide password" })).toBeInTheDocument();
  });

  it("for a guest user, replaces 'Play as guest' with a link to keep playing as guest", () => {
    auth.user = { id: "g1", email: null, displayName: "Guest 1", friendCode: null, isGuest: true };
    mount();
    expect(screen.queryByRole("button", { name: "Play as guest" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Keep playing as guest" })).toHaveAttribute("href", "/lobby");
  });
});
