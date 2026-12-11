import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const refreshUser = vi.fn().mockResolvedValue(undefined);
const resendVerification = vi.fn();
let mockUser: Record<string, unknown> | null = null;

vi.mock("../../contexts/AuthContext", () => {
  class AuthError extends Error {
    code?: string;
  }
  return { AuthError, useAuth: () => ({ user: mockUser, refreshUser, resendVerification }) };
});

import VerifyEmail from "../../pages/VerifyEmail";
import VerifyEmailBanner from "../../components/VerifyEmailBanner";
import { AuthError } from "../../contexts/AuthContext";
import { jsonResponse } from "./authTestUtils";

const fetchMock = vi.fn();

beforeEach(() => {
  // jsdom has no Web Animations API; the Material Tailwind button ripple calls it on click
  (Element.prototype as unknown as { animate: unknown }).animate = vi.fn(() => ({ finished: Promise.resolve(), cancel: vi.fn(), onfinish: null }));
  fetchMock.mockReset();
  refreshUser.mockClear();
  resendVerification.mockReset();
  mockUser = null;
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

function openLink(hash: string) {
  window.history.replaceState(null, "", `/verify-email${hash}`);
  return render(
    <MemoryRouter>
      <VerifyEmail />
    </MemoryRouter>
  );
}

describe("VerifyEmail page", () => {
  it("posts the fragment token, removes it from the address bar, and confirms", async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { ok: true, emailVerified: true }));
    openLink("#token=abc123");

    expect(await screen.findByText("Email confirmed")).toBeInTheDocument();
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toContain("/api/auth/verify-email");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({ token: "abc123" });
    expect(window.location.hash).toBe("");
    expect(window.location.href).not.toContain("abc123");
    expect(refreshUser).toHaveBeenCalledTimes(1);
  });

  it("shows the server's reason when the link is invalid or expired", async () => {
    fetchMock.mockResolvedValue(jsonResponse(400, { error: "This confirmation link is invalid or has expired" }));
    openLink("#token=old");
    expect(await screen.findByText("Couldn't confirm your email")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("invalid or has expired");
    expect(refreshUser).not.toHaveBeenCalled();
  });

  it("does not call the server when the link has no token", async () => {
    openLink("");
    expect(await screen.findByText("Couldn't confirm your email")).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reports an unreachable server", async () => {
    fetchMock.mockRejectedValue(new TypeError("network"));
    openLink("#token=abc123");
    expect(await screen.findByText("Couldn't confirm your email")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Couldn't reach the server");
  });
});

describe("VerifyEmailBanner", () => {
  const unverified = { id: "u1", email: "a@b.com", isGuest: false, emailVerified: false };

  it("is hidden for guests, verified accounts and signed-out visitors", () => {
    for (const u of [null, { ...unverified, isGuest: true, email: null }, { ...unverified, emailVerified: true }, { ...unverified, emailVerified: undefined }]) {
      mockUser = u;
      const { container, unmount } = render(<VerifyEmailBanner />);
      expect(container).toBeEmptyDOMElement();
      unmount();
    }
  });

  it("offers to resend and confirms that the email was sent", async () => {
    mockUser = unverified;
    resendVerification.mockResolvedValue(undefined);
    render(<VerifyEmailBanner />);
    expect(screen.getByText(/to protect your account/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Send confirmation email" }));
    expect(await screen.findByText(/We sent a link to/)).toBeInTheDocument();
    expect(resendVerification).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("shows the error and lets the user try again", async () => {
    mockUser = unverified;
    resendVerification.mockRejectedValueOnce(new AuthError("We could not send the email. Please try again later."));
    render(<VerifyEmailBanner />);
    fireEvent.click(screen.getByRole("button", { name: "Send confirmation email" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("could not send"));
    expect(screen.getByRole("button", { name: "Send confirmation email" })).toBeEnabled();
  });
});
