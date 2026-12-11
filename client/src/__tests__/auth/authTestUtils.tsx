import { vi } from "vitest";
import { render, act } from "@testing-library/react";
import { AuthProvider, useAuth } from "../../contexts/AuthContext";

type Auth = ReturnType<typeof useAuth>;

export { socketMock } from "./socketMock";

export function jsonResponse(status: number, body: unknown = {}): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

export const guestUser = { id: "g1", email: null, displayName: "Guest 1", friendCode: null, isGuest: true };
export const realUser = { id: "u1", email: "a@b.com", displayName: "Real", friendCode: "ABC", isGuest: false };

// Renders AuthProvider with a probe exposing the latest context value
export function renderAuth() {
  const ref: { current: Auth } = { current: null as unknown as Auth };
  const Probe = () => {
    ref.current = useAuth();
    return null;
  };
  const utils = render(
    <AuthProvider>
      <Probe />
    </AuthProvider>
  );
  return { ref, ...utils };
}

export const flush = (ms = 0) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

export function calls(fetchMock: ReturnType<typeof vi.fn>, fragment: string) {
  return fetchMock.mock.calls.filter(([url]) => String(url).includes(fragment));
}
