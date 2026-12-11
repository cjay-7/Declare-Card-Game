import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { act } from "@testing-library/react";
import { socketMock } from "./socketMock";
import { jsonResponse, guestUser, realUser, renderAuth, flush, calls } from "./authTestUtils";

vi.mock("../../socket", async () => ({ default: (await import("./socketMock")).socketMock }));

import { AuthError } from "../../contexts/AuthContext";

const fetchMock = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
  Object.values(socketMock).forEach((m) => m.mockClear());
  localStorage.clear();
  window.history.pushState({}, "", "/");
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("AuthContext startup", () => {
  it("provisions a guest when no token is stored", async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { user: guestUser, token: "tok-g" }));
    const { ref } = renderAuth();
    await flush();
    expect(calls(fetchMock, "/api/auth/guest")).toHaveLength(1);
    expect(fetchMock.mock.calls[0][1].method).toBe("POST");
    expect(ref.current.user).toEqual(guestUser);
    expect(ref.current.user?.isGuest).toBe(true);
    expect(ref.current.loading).toBe(false);
    expect(localStorage.getItem("token")).toBe("tok-g");
    expect(localStorage.getItem("authIsGuest")).toBe("1");
  });

  it("restores via /me: sets user, stores refreshed token, setAuthToken without reconnect", async () => {
    localStorage.setItem("token", "old");
    localStorage.setItem("authIsGuest", "0");
    fetchMock.mockResolvedValue(jsonResponse(200, { ...realUser, token: "fresh" }));
    const { ref } = renderAuth();
    await flush();
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe("Bearer old");
    expect(ref.current.user).toEqual(realUser);
    expect(ref.current.token).toBe("fresh");
    expect(localStorage.getItem("token")).toBe("fresh");
    expect(socketMock.setAuthToken).toHaveBeenCalledWith("fresh");
    expect(socketMock.reconnectWithAuth).not.toHaveBeenCalled();
  });

  it("keeps the token and keeps retrying while /me returns 5xx, never exposing a null user without a token", async () => {
    localStorage.setItem("token", "keep");
    fetchMock
      .mockResolvedValueOnce(jsonResponse(502))
      .mockResolvedValueOnce(jsonResponse(502))
      .mockResolvedValue(jsonResponse(200, { ...realUser }));
    const { ref } = renderAuth();
    await flush();
    expect(ref.current.user).toBeNull();
    expect(ref.current.token).toBe("keep"); // App shows "Waking the server" for token && !user
    expect(localStorage.getItem("token")).toBe("keep");
    await flush(3000);
    expect(ref.current.user).toBeNull();
    expect(ref.current.token).toBe("keep");
    await flush(3000);
    expect(ref.current.user).toEqual(realUser);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(localStorage.getItem("token")).toBe("keep");
    // loader drops after 4s even while retrying
  });

  it("drops the loader after 4s while the server is still down", async () => {
    localStorage.setItem("token", "keep");
    fetchMock.mockResolvedValue(jsonResponse(503));
    const { ref } = renderAuth();
    await flush();
    expect(ref.current.loading).toBe(true);
    await flush(4000);
    expect(ref.current.loading).toBe(false);
    expect(ref.current.token).toBe("keep");
  });

  it("retries on network errors during restore and keeps the token", async () => {
    localStorage.setItem("token", "keep");
    fetchMock.mockRejectedValueOnce(new TypeError("fail")).mockResolvedValue(jsonResponse(200, { ...realUser }));
    const { ref } = renderAuth();
    await flush();
    expect(ref.current.user).toBeNull();
    await flush(3000);
    expect(ref.current.user).toEqual(realUser);
  });

  it("/me 401 with authIsGuest=1 provisions a new guest", async () => {
    localStorage.setItem("token", "expired");
    localStorage.setItem("authIsGuest", "1");
    fetchMock.mockImplementation(async (url: string) =>
      String(url).includes("/api/auth/me")
        ? jsonResponse(401, { error: "expired" })
        : jsonResponse(200, { user: guestUser, token: "new-guest" })
    );
    const { ref } = renderAuth();
    await flush();
    expect(calls(fetchMock, "/api/auth/guest")).toHaveLength(1);
    expect(ref.current.user).toEqual(guestUser);
    expect(localStorage.getItem("token")).toBe("new-guest");
    expect(ref.current.loading).toBe(false);
  });

  it("/me 401 with authIsGuest=0 clears the token and leaves user null", async () => {
    localStorage.setItem("token", "expired");
    localStorage.setItem("authIsGuest", "0");
    fetchMock.mockResolvedValue(jsonResponse(401));
    const { ref } = renderAuth();
    await flush();
    expect(localStorage.getItem("token")).toBeNull();
    expect(ref.current.token).toBeNull();
    expect(ref.current.user).toBeNull();
    expect(ref.current.loading).toBe(false);
    expect(calls(fetchMock, "/api/auth/guest")).toHaveLength(0);
  });

  it("/me 401 with no flag at all behaves like a real login (no guest)", async () => {
    localStorage.setItem("token", "expired");
    fetchMock.mockResolvedValue(jsonResponse(401));
    const { ref } = renderAuth();
    await flush();
    expect(ref.current.user).toBeNull();
    expect(calls(fetchMock, "/api/auth/guest")).toHaveLength(0);
  });

  it.each([400, 403, 404, 429])("any other 4xx (%i) also clears the token", async (status) => {
    localStorage.setItem("token", "t");
    localStorage.setItem("authIsGuest", "0");
    fetchMock.mockResolvedValue(jsonResponse(status));
    const { ref } = renderAuth();
    await flush();
    expect(localStorage.getItem("token")).toBeNull();
    expect(ref.current.user).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("AuthContext guest provisioning failures", () => {
  it("429 sets startError and does not retry", async () => {
    fetchMock.mockResolvedValue(jsonResponse(429, { error: "Too many guests", code: "RATE_LIMITED" }));
    const { ref } = renderAuth();
    await flush();
    expect(ref.current.startError).toBe("Too many guests");
    expect(ref.current.user).toBeNull();
    await flush(30000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(ref.current.loading).toBe(false);
  });

  it("network failure for >15s sets the unreachable startError", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    const { ref } = renderAuth();
    await flush();
    expect(ref.current.startError).toBeNull();
    await flush(3000 * 5);
    expect(fetchMock.mock.calls.length).toBeGreaterThan(1);
    await flush(3000 * 2);
    expect(ref.current.startError).toMatch(/Couldn't reach the server/);
    expect(ref.current.user).toBeNull();
    expect(ref.current.loading).toBe(false);
    const n = fetchMock.mock.calls.length;
    await flush(20000);
    expect(fetchMock.mock.calls.length).toBe(n); // stopped retrying
  });

  it("recovers if the server comes up within the deadline", async () => {
    fetchMock
      .mockRejectedValueOnce(new TypeError("x"))
      .mockResolvedValue(jsonResponse(200, { user: guestUser, token: "t" }));
    const { ref } = renderAuth();
    await flush(3000);
    expect(ref.current.user).toEqual(guestUser);
    expect(ref.current.startError).toBeNull();
  });
});

describe("AuthContext actions", () => {
  async function asGuest() {
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { user: guestUser, token: "tok-g" }));
    const r = renderAuth();
    await flush();
    fetchMock.mockClear();
    Object.values(socketMock).forEach((m) => m.mockClear());
    return r;
  }

  it("claim() upgrades in place: same id, not guest, setAuthToken, NO reconnect", async () => {
    const { ref } = await asGuest();
    fetchMock.mockResolvedValueOnce(
      jsonResponse(200, { user: { ...guestUser, email: "x@y.com", isGuest: false }, token: "tok-real" })
    );
    localStorage.setItem("clientId", "browser-1");
    await act(async () => {
      await ref.current.claim("x@y.com", "secret1", "Name");
    });
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toContain("/api/auth/claim");
    expect(init.headers.Authorization).toBe("Bearer tok-g");
    expect(JSON.parse(init.body)).toEqual({
      email: "x@y.com",
      password: "secret1",
      displayName: "Name",
      clientId: "browser-1", // lets the server upgrade only this browser's live sockets
    });
    expect(ref.current.user?.id).toBe(guestUser.id);
    expect(ref.current.user?.isGuest).toBe(false);
    expect(socketMock.setAuthToken).toHaveBeenCalledWith("tok-real");
    expect(socketMock.reconnectWithAuth).not.toHaveBeenCalled();
    expect(localStorage.getItem("token")).toBe("tok-real");
    expect(localStorage.getItem("authIsGuest")).toBe("0");
  });

  it("claim() 409 EMAIL_TAKEN throws AuthError with the code and keeps the guest", async () => {
    const { ref } = await asGuest();
    fetchMock.mockResolvedValueOnce(jsonResponse(409, { error: "Email taken", code: "EMAIL_TAKEN" }));
    let caught: unknown;
    await act(async () => {
      try {
        await ref.current.claim("x@y.com", "secret1");
      } catch (e) {
        caught = e;
      }
    });
    expect(caught).toBeInstanceOf(AuthError);
    expect((caught as AuthError).code).toBe("EMAIL_TAKEN");
    expect((caught as AuthError).message).toBe("Email taken");
    expect(ref.current.user?.isGuest).toBe(true);
    expect(localStorage.getItem("token")).toBe("tok-g");
    expect(socketMock.setAuthToken).not.toHaveBeenCalled();
  });

  it("claimWithGoogle throws AuthError when claim-start fails", async () => {
    const { ref } = await asGuest();
    fetchMock.mockResolvedValueOnce(jsonResponse(500, { error: "nope" }));
    await act(async () => {
      await expect(ref.current.claimWithGoogle()).rejects.toBeInstanceOf(AuthError);
    });
  });

  it("claimWithGoogle hands the claim state to Google sign-in", async () => {
    const { ref } = await asGuest();
    const assign = vi.fn();
    const original = window.location;
    Object.defineProperty(window, "location", { value: { ...original, assign, pathname: "/" }, configurable: true });
    try {
      fetchMock.mockResolvedValueOnce(jsonResponse(200, { claimState: "signed-claim" }));
      await act(async () => {
        await ref.current.claimWithGoogle();
      });
      expect(assign).toHaveBeenCalledTimes(1);
      const target = new URL(assign.mock.calls[0][0]);
      expect(target.pathname).toBe("/api/auth/google");
      expect(target.searchParams.get("claim")).toBe("signed-claim");
      expect(target.searchParams.get("state")).toBeTruthy();
      expect(sessionStorage.getItem("oauth_state")).toBe(target.searchParams.get("state"));
    } finally {
      Object.defineProperty(window, "location", { value: original, configurable: true });
    }
  });

  it("login() saves the session and reconnects the socket", async () => {
    const { ref } = await asGuest();
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { user: realUser, token: "tok-u" }));
    await act(async () => {
      await ref.current.login("a@b.com", "pw");
    });
    expect(socketMock.reconnectWithAuth).toHaveBeenCalledTimes(1);
    expect(ref.current.user).toEqual(realUser);
    expect(localStorage.getItem("token")).toBe("tok-u");
    expect(localStorage.getItem("authIsGuest")).toBe("0");
  });

  it("login() failure throws and leaves the session alone", async () => {
    const { ref } = await asGuest();
    fetchMock.mockResolvedValueOnce(jsonResponse(401, { error: "Bad creds" }));
    await act(async () => {
      await expect(ref.current.login("a@b.com", "bad")).rejects.toThrow("Bad creds");
    });
    expect(socketMock.reconnectWithAuth).not.toHaveBeenCalled();
    expect(ref.current.user?.isGuest).toBe(true);
  });

  it("logout clears user, token and the guest flag", async () => {
    const { ref } = await asGuest();
    fetchMock.mockResolvedValue(jsonResponse(200));
    act(() => ref.current.logout());
    expect(ref.current.user).toBeNull();
    expect(ref.current.token).toBeNull();
    expect(localStorage.getItem("token")).toBeNull();
    expect(localStorage.getItem("authIsGuest")).toBeNull();
    expect(calls(fetchMock, "/api/auth/logout")).toHaveLength(1);
  });

  it("logout does not throw when the logout request fails", async () => {
    const { ref } = await asGuest();
    fetchMock.mockRejectedValue(new Error("offline"));
    expect(() => act(() => ref.current.logout())).not.toThrow();
    await flush();
    expect(ref.current.user).toBeNull();
  });

  it("auth-user-updated event updates the user", async () => {
    const { ref } = await asGuest();
    act(() => {
      window.dispatchEvent(new CustomEvent("auth-user-updated", { detail: { ...guestUser, displayName: "Renamed" } }));
    });
    expect(ref.current.user?.displayName).toBe("Renamed");
    expect(ref.current.token).toBe("tok-g");
  });

  it("auth-user-updated without an id is ignored", async () => {
    const { ref } = await asGuest();
    act(() => {
      window.dispatchEvent(new CustomEvent("auth-user-updated", { detail: {} }));
    });
    expect(ref.current.user?.displayName).toBe("Guest 1");
  });

  it("stops listening after unmount", async () => {
    const { ref, unmount } = await asGuest();
    unmount();
    expect(() =>
      window.dispatchEvent(new CustomEvent("auth-user-updated", { detail: { ...guestUser, displayName: "X" } }))
    ).not.toThrow();
    expect(ref.current.user?.displayName).toBe("Guest 1");
  });
});

describe("AuthContext on /auth/callback", () => {
  it("makes no guest request when there is no token", async () => {
    window.history.pushState({}, "", "/auth/callback?token=abc&state=s");
    const { ref } = renderAuth();
    await flush();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(ref.current.loading).toBe(false);
    expect(ref.current.user).toBeNull();
  });

  it("still restores a stored token on /auth/callback", async () => {
    localStorage.setItem("token", "t");
    window.history.pushState({}, "", "/auth/callback");
    fetchMock.mockResolvedValue(jsonResponse(200, { ...realUser }));
    const { ref } = renderAuth();
    await flush();
    expect(ref.current.user).toEqual(realUser);
  });
});
