import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";

const auth = {
  user: null as any,
  register: vi.fn(),
  claim: vi.fn(),
  claimWithGoogle: vi.fn(),
};

vi.mock("../../contexts/AuthContext", async () => {
  const actual = await vi.importActual<typeof import("../../contexts/AuthContext")>("../../contexts/AuthContext");
  return { ...actual, useAuth: () => auth };
});
vi.mock("../../socket", async () => ({ default: (await import("./socketMock")).socketMock }));
vi.mock("../../utils/googleSignIn", () => ({
  startGoogleSignIn: vi.fn(),
  useGoogleEnabled: () => false,
}));

import Register from "../../pages/Register";
import { AuthError } from "../../contexts/AuthContext";

const guest = { id: "g1", email: null, displayName: "Guest 7", friendCode: null, isGuest: true };

function mount() {
  return render(
    <MemoryRouter initialEntries={["/register"]}>
      <Routes>
        <Route path="/register" element={<Register />} />
        <Route path="/lobby" element={<div>LOBBY</div>} />
        <Route path="/login" element={<div>LOGIN</div>} />
      </Routes>
    </MemoryRouter>
  );
}

function fill(email = "me@x.com", password = "secret1") {
  fireEvent.change(screen.getByLabelText(/email/i), { target: { value: email } });
  fireEvent.change(screen.getByLabelText(/^password/i), { target: { value: password } });
}

beforeEach(() => {
  auth.user = null;
  auth.register.mockReset();
  auth.claim.mockReset();
  auth.claimWithGoogle.mockReset();
});

describe("Register page", () => {
  it("non-guest: shows 'Create Account' and calls register, not claim", async () => {
    auth.register.mockResolvedValue(undefined);
    mount();
    expect(screen.getByRole("button", { name: "Create Account" })).toBeInTheDocument();
    expect(screen.getByText("Create your account")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/display name/i), { target: { value: "Neo" } });
    fill();
    fireEvent.submit(screen.getByRole("button", { name: "Create Account" }).closest("form")!);
    await waitFor(() => expect(auth.register).toHaveBeenCalledWith("me@x.com", "secret1", "Neo"));
    expect(auth.claim).not.toHaveBeenCalled();
    expect(await screen.findByText("LOBBY")).toBeInTheDocument();
  });

  it("guest: claim mode with 'Save Account' button, heading text and guest name prefilled", () => {
    auth.user = guest;
    mount();
    expect(screen.getByRole("button", { name: "Save Account" })).toBeInTheDocument();
    expect(screen.getByText(/Save your account to keep your profile and add friends/)).toBeInTheDocument();
    expect(screen.getByLabelText(/display name/i)).toHaveValue("Guest 7");
    expect(screen.getByText("Not now, keep playing as a guest")).toBeInTheDocument();
  });

  it("guest: submit calls claim (not register) and goes to the lobby", async () => {
    auth.user = guest;
    auth.claim.mockResolvedValue(undefined);
    mount();
    fill();
    fireEvent.submit(screen.getByRole("button", { name: "Save Account" }).closest("form")!);
    await waitFor(() => expect(auth.claim).toHaveBeenCalledWith("me@x.com", "secret1", "Guest 7"));
    expect(auth.register).not.toHaveBeenCalled();
    expect(await screen.findByText("LOBBY")).toBeInTheDocument();
  });

  it("guest: a blank display name is sent as undefined", async () => {
    auth.user = guest;
    auth.claim.mockResolvedValue(undefined);
    mount();
    fireEvent.change(screen.getByLabelText(/display name/i), { target: { value: "   " } });
    fill();
    fireEvent.submit(screen.getByRole("button", { name: "Save Account" }).closest("form")!);
    await waitFor(() => expect(auth.claim).toHaveBeenCalledWith("me@x.com", "secret1", undefined));
  });

  it("guest: EMAIL_TAKEN shows the error and a 'Sign in instead' link, and stays on the page", async () => {
    auth.user = guest;
    auth.claim.mockRejectedValue(new AuthError("Email already registered", "EMAIL_TAKEN"));
    mount();
    expect(screen.queryByText("Sign in instead")).not.toBeInTheDocument();
    fill();
    fireEvent.submit(screen.getByRole("button", { name: "Save Account" }).closest("form")!);
    expect(await screen.findByText("Email already registered")).toBeInTheDocument();
    expect(screen.getByText("Sign in instead")).toHaveAttribute("href", "/login");
    expect(screen.getByText(/That email already has an account/)).toBeInTheDocument();
    expect(screen.queryByText("LOBBY")).not.toBeInTheDocument();
  });

  it("other claim errors show the message but not 'Sign in instead'", async () => {
    auth.user = guest;
    auth.claim.mockRejectedValue(new AuthError("Server exploded", "OTHER"));
    mount();
    fill();
    fireEvent.submit(screen.getByRole("button", { name: "Save Account" }).closest("form")!);
    expect(await screen.findByText("Server exploded")).toBeInTheDocument();
    expect(screen.queryByText("Sign in instead")).not.toBeInTheDocument();
  });

  it("a plain Error (non-AuthError) with message EMAIL_TAKEN code lookalike does not trigger sign-in-instead", async () => {
    auth.register.mockRejectedValue(Object.assign(new Error("Email in use"), { code: "EMAIL_TAKEN" }));
    mount();
    fill();
    fireEvent.submit(screen.getByRole("button", { name: "Create Account" }).closest("form")!);
    expect(await screen.findByText("Email in use")).toBeInTheDocument();
    expect(screen.queryByText("Sign in instead")).not.toBeInTheDocument();
  });
});
