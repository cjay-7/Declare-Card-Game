import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  readGames,
  bumpGames,
  shouldShowPrompt,
  GUEST_PROMPT_STORAGE_KEY,
} from "../guestPrompt";

describe("guestPrompt helpers", () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  // happy-dom does not let us spy on Storage.prototype, so swap the whole object
  const stubStorage = (over: Partial<Storage>) =>
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {}, removeItem: () => {}, ...over });

  describe("readGames", () => {
    it("returns 0 when nothing is stored", () => {
      expect(readGames()).toBe(0);
    });

    it("reads a stored count", () => {
      localStorage.setItem(GUEST_PROMPT_STORAGE_KEY, JSON.stringify({ games: 5 }));
      expect(readGames()).toBe(5);
    });

    it("floors fractional counts", () => {
      localStorage.setItem(GUEST_PROMPT_STORAGE_KEY, JSON.stringify({ games: 2.9 }));
      expect(readGames()).toBe(2);
    });

    it.each([
      ["negative", JSON.stringify({ games: -3 })],
      ["string", JSON.stringify({ games: "4" })],
      ["null JSON", "null"],
      ["missing field", "{}"],
      ["array", "[]"],
    ])("treats %s data as 0", (_label, raw) => {
      localStorage.setItem(GUEST_PROMPT_STORAGE_KEY, raw);
      expect(readGames()).toBe(0);
    });

    it("returns null (not a throw) for corrupt JSON", () => {
      localStorage.setItem(GUEST_PROMPT_STORAGE_KEY, "{not json");
      // Corrupt JSON is caught by the same try/catch as unavailable storage
      expect(readGames()).toBeNull();
    });

    it("returns null when localStorage throws", () => {
      stubStorage({ getItem: () => { throw new Error("denied"); } });
      expect(readGames()).toBeNull();
    });
  });

  describe("bumpGames", () => {
    it("increments and persists", () => {
      expect(bumpGames()).toBe(1);
      expect(bumpGames()).toBe(2);
      expect(JSON.parse(localStorage.getItem(GUEST_PROMPT_STORAGE_KEY)!)).toEqual({ games: 2 });
    });

    it("returns null when reading throws and writes nothing", () => {
      const set = vi.fn();
      stubStorage({ getItem: () => { throw new Error("denied"); }, setItem: set });
      expect(bumpGames()).toBeNull();
      expect(set).not.toHaveBeenCalled();
    });

    it("returns null when writing throws", () => {
      stubStorage({ setItem: () => { throw new Error("quota"); } });
      expect(bumpGames()).toBeNull();
    });

    it("recovers from corrupt-number data by starting at 1", () => {
      localStorage.setItem(GUEST_PROMPT_STORAGE_KEY, JSON.stringify({ games: "x" }));
      expect(bumpGames()).toBe(1);
    });
  });

  describe("shouldShowPrompt", () => {
    it("follows the 1,4,7,10 cadence", () => {
      const shown = Array.from({ length: 12 }, (_, i) => i + 1).filter((n) => shouldShowPrompt(n));
      expect(shown).toEqual([1, 4, 7, 10]);
    });

    it("does not show for 0 games", () => {
      expect(shouldShowPrompt(0)).toBe(false);
    });

    it("shows when storage failed (null)", () => {
      expect(shouldShowPrompt(null)).toBe(true);
    });
  });
});
