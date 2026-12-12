import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("../../contexts/AuthContext", () => ({
  useAuth: () => ({ user: null, login: vi.fn(), playAsGuest: vi.fn(), startError: null }),
}));
vi.mock("../../utils/googleSignIn", () => ({ startGoogleSignIn: vi.fn(), useGoogleEnabled: () => false }));

import Login from "../../pages/Login";

describe("screens", () => {
  it("Login keeps an accessible Declare heading and shows the wordmark", () => {
    const { container } = render(<MemoryRouter><Login /></MemoryRouter>);
    expect(screen.getByRole("heading", { level: 1, name: "Declare" })).toBeTruthy();
    expect(container.textContent).toContain("DECLARE");
  });

  it("every button on Login has an accessible name", () => {
    render(<MemoryRouter><Login /></MemoryRouter>);
    for (const b of screen.getAllByRole("button")) {
      expect((b.getAttribute("aria-label") || b.textContent || "").trim()).not.toBe("");
    }
  });
});
