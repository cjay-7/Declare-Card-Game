import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";

type TestUser = { id: string; email: string | null; displayName: string; friendCode: string | null; isGuest: boolean; emailVerified?: boolean };

const auth = { user: null as TestUser | null };

vi.mock("../../contexts/AuthContext", async () => {
  const actual = await vi.importActual<typeof import("../../contexts/AuthContext")>("../../contexts/AuthContext");
  return { ...actual, useAuth: () => auth };
});

import NotFound from "../../pages/NotFound";

function mount() {
  return render(
    <MemoryRouter initialEntries={["/nope"]}>
      <Routes>
        <Route path="/nope" element={<NotFound />} />
        <Route path="/login" element={<div>LOGIN</div>} />
        <Route path="/lobby" element={<div>LOBBY</div>} />
      </Routes>
    </MemoryRouter>
  );
}

// happy-dom has no Web Animations API; Material Tailwind's button ripple calls element.animate
(Element.prototype as unknown as { animate: unknown }).animate = vi.fn(() => ({ finished: Promise.resolve(), cancel: vi.fn(), onfinish: null }));

beforeEach(() => {
  auth.user = null;
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("NotFound page (characterization)", () => {
  it("tells the visitor the page does not exist", () => {
    mount();
    expect(screen.getByRole("heading", { name: "Lost Card" })).toBeInTheDocument();
    expect(screen.getByText(/This page doesn't exist/)).toBeInTheDocument();
  });

  it("for a signed-out visitor offers 'Back to Login' and goes to /login on click", () => {
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Back to Login" }));
    expect(screen.getByText("LOGIN")).toBeInTheDocument();
  });

  it("for a signed-in user offers 'Back to Lobby' and goes to /lobby on click", () => {
    auth.user = { id: "u1", email: "a@b.com", displayName: "Real", friendCode: "ABC", isGuest: false };
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Back to Lobby" }));
    expect(screen.getByText("LOBBY")).toBeInTheDocument();
  });

  it("announces a redirect countdown that ticks down", () => {
    mount();
    expect(screen.getByText("Redirecting in 4s...")).toBeInTheDocument();
    act(() => { vi.advanceTimersByTime(1000); });
    expect(screen.getByText("Redirecting in 3s...")).toBeInTheDocument();
  });

  it("redirects automatically after the countdown finishes", () => {
    mount();
    act(() => { vi.advanceTimersByTime(4500); });
    expect(screen.getByText("LOGIN")).toBeInTheDocument();
  });
});
