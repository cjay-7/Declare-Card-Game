import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import AuthCallback from "../../pages/AuthCallback";

const replace = vi.fn();
const originalLocation = window.location;

function renderAt(search: string) {
  return render(
    <MemoryRouter initialEntries={[`/auth/callback${search}`]}>
      <AuthCallback />
    </MemoryRouter>
  );
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  replace.mockClear();
  Object.defineProperty(window, "location", {
    value: { ...originalLocation, replace, pathname: "/auth/callback" },
    configurable: true,
  });
});

afterEach(() => {
  Object.defineProperty(window, "location", { value: originalLocation, configurable: true });
  vi.unstubAllGlobals();
});

describe("AuthCallback", () => {
  it("stores the token and goes to /lobby when state matches", () => {
    sessionStorage.setItem("oauth_state", "abc");
    renderAt("?token=jwt-1&state=abc");
    expect(localStorage.getItem("token")).toBe("jwt-1");
    expect(replace).toHaveBeenCalledWith("/lobby");
  });

  it("rejects a mismatched state: no token stored, error shown", () => {
    sessionStorage.setItem("oauth_state", "abc");
    renderAt("?token=evil&state=other");
    expect(localStorage.getItem("token")).toBeNull();
    expect(replace).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent(/wasn't started from this browser tab/i);
  });

  it("rejects a missing state param", () => {
    sessionStorage.setItem("oauth_state", "abc");
    renderAt("?token=evil");
    expect(localStorage.getItem("token")).toBeNull();
    expect(screen.getByRole("alert")).toBeInTheDocument();
  });

  it("rejects when this browser never started a sign-in (no expected state)", () => {
    renderAt("?token=evil&state=whatever");
    expect(localStorage.getItem("token")).toBeNull();
    expect(replace).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toBeInTheDocument();
  });

  it("does not let an empty state match a missing expected state", () => {
    renderAt("?token=evil&state=");
    expect(localStorage.getItem("token")).toBeNull();
    expect(screen.getByRole("alert")).toBeInTheDocument();
  });

  it("state is single-use: a replay of the same callback is rejected", () => {
    sessionStorage.setItem("oauth_state", "abc");
    const first = renderAt("?token=jwt-1&state=abc");
    first.unmount();
    expect(sessionStorage.getItem("oauth_state")).toBeNull();
    localStorage.clear();
    replace.mockClear();
    renderAt("?token=jwt-2&state=abc");
    expect(localStorage.getItem("token")).toBeNull();
    expect(replace).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toBeInTheDocument();
  });

  it("shows a friendly message for ?error= codes and stores nothing", () => {
    sessionStorage.setItem("oauth_state", "abc");
    renderAt("?error=access_denied&token=x&state=abc");
    expect(localStorage.getItem("token")).toBeNull();
    expect(screen.getByRole("alert")).toHaveTextContent("Google sign-in was cancelled.");
  });

  it("falls back to a generic message for unknown error codes", () => {
    renderAt("?error=weird");
    expect(screen.getByRole("alert")).toHaveTextContent("Sign-in failed. Please try again.");
  });

  it("shows an error when neither token nor link is present", () => {
    sessionStorage.setItem("oauth_state", "abc");
    renderAt("?state=abc");
    expect(screen.getByRole("alert")).toHaveTextContent(/did not complete/i);
  });

  it("known notice: waits for Continue before storing the token", () => {
    sessionStorage.setItem("oauth_state", "abc");
    renderAt("?token=jwt-n&state=abc&notice=google_account_exists");
    expect(localStorage.getItem("token")).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent(/already has a Declare account/i);
    // Material Tailwind's ripple calls Element.animate, which happy-dom lacks
    (Element.prototype as any).animate = () => ({});
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(localStorage.getItem("token")).toBe("jwt-n");
    expect(replace).toHaveBeenCalledWith("/lobby");
  });

  describe("guest claim link flow", () => {
    it("errors when the guest token is gone", () => {
      sessionStorage.setItem("oauth_state", "abc");
      const f = vi.fn();
      vi.stubGlobal("fetch", f);
      renderAt("?link=ticket&state=abc");
      expect(f).not.toHaveBeenCalled();
      expect(screen.getByRole("alert")).toHaveTextContent(/guest session was lost/i);
    });

    it("redeems the link with the guest's token and stores the saved token", async () => {
      sessionStorage.setItem("oauth_state", "abc");
      localStorage.setItem("token", "guest-tok");
      localStorage.setItem("clientId", "browser-1");
      const f = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ token: "saved-tok" }) });
      vi.stubGlobal("fetch", f);
      renderAt("?link=ticket&state=abc");
      await waitFor(() => expect(replace).toHaveBeenCalledWith("/lobby"));
      expect(f.mock.calls[0][0]).toContain("/api/auth/google/claim-complete");
      expect(f.mock.calls[0][1].headers.Authorization).toBe("Bearer guest-tok");
      expect(JSON.parse(f.mock.calls[0][1].body)).toEqual({ link: "ticket", clientId: "browser-1" });
      expect(localStorage.getItem("token")).toBe("saved-tok");
    });

    it("shows the server error and keeps the guest token on failure", async () => {
      sessionStorage.setItem("oauth_state", "abc");
      localStorage.setItem("token", "guest-tok");
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue({ ok: false, status: 409, json: async () => ({ error: "Already saved" }) })
      );
      renderAt("?link=ticket&state=abc");
      expect(await screen.findByRole("alert")).toHaveTextContent("Already saved");
      expect(localStorage.getItem("token")).toBe("guest-tok");
      expect(replace).not.toHaveBeenCalled();
    });

    it("rejects the link when state does not match, without calling the server", () => {
      sessionStorage.setItem("oauth_state", "abc");
      localStorage.setItem("token", "guest-tok");
      const f = vi.fn();
      vi.stubGlobal("fetch", f);
      renderAt("?link=ticket&state=nope");
      expect(f).not.toHaveBeenCalled();
      expect(screen.getByRole("alert")).toBeInTheDocument();
    });
  });
});
