import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

type TestUser = { id: string; email: string | null; displayName: string; friendCode: string | null; isGuest: boolean; emailVerified?: boolean };

const auth = { user: null as TestUser | null, resendVerification: vi.fn() };

vi.mock("../../contexts/AuthContext", async () => {
  const actual = await vi.importActual<typeof import("../../contexts/AuthContext")>("../../contexts/AuthContext");
  return { ...actual, useAuth: () => auth };
});

import VerifyEmailBanner from "../../components/VerifyEmailBanner";

const unconfirmed = { id: "u1", email: "me@x.com", displayName: "Me", friendCode: "ABC", isGuest: false, emailVerified: false };

// happy-dom has no Web Animations API; Material Tailwind's button ripple calls element.animate
(Element.prototype as unknown as { animate: unknown }).animate = vi.fn(() => ({ finished: Promise.resolve(), cancel: vi.fn(), onfinish: null }));

beforeEach(() => {
  auth.user = unconfirmed;
  auth.resendVerification.mockReset();
});

describe("VerifyEmailBanner (characterization)", () => {
  it("shows the address and a resend button for an unconfirmed account", () => {
    render(<VerifyEmailBanner />);
    expect(screen.getByRole("status")).toHaveTextContent("Confirm me@x.com to protect your account.");
    expect(screen.getByRole("button", { name: "Send confirmation email" })).toBeInTheDocument();
  });

  it("is hidden for a confirmed account", () => {
    auth.user = { ...unconfirmed, emailVerified: true };
    const { container } = render(<VerifyEmailBanner />);
    expect(container).toBeEmptyDOMElement();
  });

  it("is hidden for guests and for signed-out visitors", () => {
    auth.user = { id: "g1", email: null, displayName: "Guest", friendCode: null, isGuest: true };
    const first = render(<VerifyEmailBanner />);
    expect(first.container).toBeEmptyDOMElement();
    first.unmount();
    auth.user = null;
    const second = render(<VerifyEmailBanner />);
    expect(second.container).toBeEmptyDOMElement();
  });

  it("clicking resend calls resendVerification and then confirms the email was sent", async () => {
    auth.resendVerification.mockResolvedValue(undefined);
    render(<VerifyEmailBanner />);
    fireEvent.click(screen.getByRole("button", { name: "Send confirmation email" }));
    await waitFor(() => expect(auth.resendVerification).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(/It expires in 24 hours/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Send confirmation email" })).not.toBeInTheDocument();
  });

  it("shows the error as an alert and keeps the button when resending fails", async () => {
    auth.resendVerification.mockRejectedValue(new Error("Too many requests"));
    render(<VerifyEmailBanner />);
    fireEvent.click(screen.getByRole("button", { name: "Send confirmation email" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Too many requests");
    expect(screen.getByRole("button", { name: "Send confirmation email" })).toBeEnabled();
  });
});
