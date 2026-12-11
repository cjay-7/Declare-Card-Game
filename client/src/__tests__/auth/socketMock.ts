import { vi } from "vitest";

export const socketMock = {
  reconnectWithAuth: vi.fn(),
  setAuthToken: vi.fn(),
  getMode: vi.fn(() => "real"),
  emit: vi.fn(),
  on: vi.fn(),
  off: vi.fn(),
  getId: vi.fn(() => "sock-1"),
  getCurrentPlayer: vi.fn(() => "player1"),
};
